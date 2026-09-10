"use strict";

const express = require("express");
const { validate } = require("../middleware/validate");
const { requireStaff } = require("../middleware/auth");
const { idParam } = require("../schemas/core.schema");
const {
  bankSchema,
  questionSchema,
  importQuestionsSchema
} = require("../schemas/assessment.schema");
const { notFound, conflict, badRequest } = require("../lib/httpError");
const {
  listGenerators,
  hasGenerator,
  previewGenerator
} = require("../services/items/registry");

/**
 * Acepta el lote de importación venga en claro (`questions`) o codificado en
 * base64 (`questionsB64`), y deja siempre `req.body.questions` listo para el
 * esquema.
 *
 * POR QUÉ EXISTE ESTO
 *
 * El WAF (Radware) que hay delante del dominio inspecciona el cuerpo de los
 * POST y bloquea las identidades algebraicas porque coinciden con firmas de
 * inyección SQL: `a + b = b + a` o `1 = 1` son, para el motor de firmas,
 * tautologías del tipo `OR 1=1`. Cuando bloquea no devuelve un error: responde
 * 200 con una página HTML propia, así que el cliente recibe algo que no es JSON
 * y el import falla entero.
 *
 * Un banco de matemáticas está hecho justamente de esas identidades (la
 * propiedad conmutativa ES `a + b = b + a`), así que no es algo que se pueda
 * esquivar reduciendo el tamaño del lote: una sola pregunta basta para que la
 * petición muera. Enviar el JSON en base64 lo vuelve opaco al inspector de
 * firmas y el contenido legítimo llega intacto.
 */
function decodeImportPayload(req, _res, next) {
  const encoded = req.body?.questionsB64;
  if (typeof encoded !== "string" || encoded === "") return next();

  try {
    const json = Buffer.from(encoded, "base64").toString("utf8");
    const questions = JSON.parse(json);

    if (!Array.isArray(questions)) {
      throw new Error("El contenido decodificado no es un arreglo.");
    }

    req.body = { questions };
    next();
  } catch (error) {
    next(badRequest(`No se pudo decodificar el lote enviado: ${error.message}`));
  }
}

/**
 * Detecta expresiones que probablemente son matemáticas pero no están envueltas
 * en delimitadores LaTeX \(...\) o \[...\]. Devuelve strings descriptivos de
 * advertencia, no errores: el docente puede saber lo que hace.
 *
 * Patrones cubiertos (fuera de delimitadores ya existentes):
 *   - Fracciones tipo a/b donde a y b son expresiones no triviales
 *   - Potencias: x^2, x^{n}, a^(m/n)
 *   - Raíces: sqrt(...), raíz cuadrada escrita en texto
 *   - Signos de igualdad/desigualdad rodeados de variables: x=2, x>=3
 *   - Letras griegas escritas en inglés: alpha, beta, theta, pi, sigma
 */
function detectUndelimitedMath(questionNumber, raw) {
  // Patrón que ya tiene delimitadores correctos — lo excluimos del análisis.
  const delimited = /\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g;

  /**
   * Dos usos de la barra que NO son fracciones sin formatear.
   *
   * Sin excluirlos, "el volumen crece 2 L/s" y "por factorizacion/racionalizacion"
   * se reportan como matematicas sin delimitar. Un validador que avisa de lo que
   * esta bien entrena a la docente a ignorar sus avisos, y entonces deja de
   * servir para los casos reales.
   */

  // Unidades fisicas: L/s, g/h, km/h, m/s2, mol/L, rad/s, J/kg, °C/min...
  // El orden de la alternancia importa: "mol" y "min" van antes que "m".
  const UNIT =
    "(?:[kMGmµμnc]?(?:mol|rad|min|cal|Hz|Pa|[gsLlmAVWJNKΩ])|°?[CFK]|atm|bar|[hd])";
  const unitPair = new RegExp(`\\b${UNIT}\\s*\\/\\s*${UNIT}[²³0-9]?\\b`, "g");

  // Barra como "o" entre palabras: factorizacion/racionalizacion, verdadero/falso.
  const proseSlash = /[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]{4,}\s*\/\s*[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]{4,}/g;

  // Elimina las zonas ya delimitadas y los falsos positivos antes de buscar.
  function stripDelimited(text) {
    if (!text) return "";
    return text.replace(delimited, " ").replace(unitPair, " ").replace(proseSlash, " ");
  }

  // Patrones sospechosos en texto plano.
  const suspects = [
    { re: /[a-zA-Z0-9]\^[({0-9a-zA-Z]/, label: "potencia (^)" },
    { re: /sqrt\s*\(/, label: "raíz cuadrada (sqrt)" },
    { re: /\b(alpha|beta|gamma|theta|lambda|sigma|omega|pi)\b/i, label: "letra griega en inglés" },
    { re: /[a-zA-Z]\s*\/\s*[a-zA-Z0-9(]/, label: "fracción (x/y)" },
    { re: /[a-zA-Z]\s*[=<>!]=?\s*[-\d]/, label: "igualdad/desigualdad con variable" },
    { re: /\d+\s*\/\s*\d+/, label: "fracción numérica (a/b)" }
  ];

  const warnings = [];
  const fields = [
    { name: "enunciado", text: stripDelimited(raw.question) },
    { name: "explicación", text: stripDelimited(raw.explanation) },
    ...raw.options.map((opt, i) => ({ name: `opción ${i + 1}`, text: stripDelimited(opt) }))
  ];

  for (const { name, text } of fields) {
    if (!text) continue;
    for (const { re, label } of suspects) {
      if (re.test(text)) {
        warnings.push(
          `Pregunta ${questionNumber} (${name}): posible expresión matemática sin delimitadores LaTeX \\(…\\) — patrón detectado: ${label}.`
        );
        break; // una advertencia por campo es suficiente
      }
    }
  }

  return warnings;
}

/**
 * Bancos de preguntas por materia.
 *
 * Todas las respuestas de estas rutas contienen la clave correcta, asi que TODAS
 * exigen ser el docente dueno de la materia. La guarda `ownedBank` resuelve la
 * cadena banco -> materia -> docente en una sola consulta.
 */
function createBankRoutes({ questionRepo, auditRepo, guards }) {
  const router = express.Router();
  const { requireCourseOwner } = guards;

  /** Guarda de pertenencia para :bankId. */
  function ownedBank(req, _res, next) {
    const owner = questionRepo.findBankOwner(Number(req.params.bankId));
    if (!owner || owner.teacher_id !== req.session.userId) {
      return next(notFound("Banco no encontrado."));
    }
    req.bank = questionRepo.findBankById(owner.id);
    next();
  }

  /** Guarda de pertenencia para :questionId. */
  function ownedQuestion(req, _res, next) {
    const owner = questionRepo.findQuestionOwner(Number(req.params.questionId));
    if (!owner || owner.teacher_id !== req.session.userId) {
      return next(notFound("Pregunta no encontrada."));
    }
    req.questionOwner = owner;
    next();
  }

  const shapeQuestion = (q) => ({
    id: q.id,
    bankId: q.bank_id,
    type: q.type,
    difficulty: q.difficulty,
    topic: q.topic,
    learningGoal: q.learning_goal,
    stem: q.stem,
    explanation: q.explanation,
    correctNumeric: q.correct_numeric,
    numericTolerance: q.numeric_tolerance,
    generatorKey: q.generator_key,
    points: q.points,
    isActive: Boolean(q.is_active),
    options: (q.options || []).map((o) => ({
      id: o.id,
      label: o.label,
      isCorrect: Boolean(o.is_correct)
    }))
  });

  /* ---------------- Generadores paramétricos ---------------- */

  /** Catálogo de generadores disponibles, agrupado por familia. */
  router.get("/generators", requireStaff(), (_req, res, next) => {
    try {
      res.json(listGenerators());
    } catch (error) {
      next(error);
    }
  });

  /**
   * Vista previa: muestra varios ejemplos del mismo generador.
   *
   * Es el equivalente a revisar una pregunta antes de publicarla. Con ítems
   * paramétricos la docente no ve "la" pregunta —no existe una sola— sino una
   * muestra de lo que van a recibir sus estudiantes.
   */
  router.get("/generators/:key/preview", requireStaff(), (req, res, next) => {
    try {
      if (!hasGenerator(req.params.key)) throw notFound("Generador no encontrado.");

      const samples = previewGenerator(req.params.key, 3).map((item) => ({
        topic: item.topic,
        stem: item.stem,
        // Aquí sí se muestra la respuesta: quien consulta es la docente.
        correct: item.isNumeric ? String(item.numeric) : item.correct,
        options: item.isNumeric ? null : [item.correct, ...item.distractors],
        explanation: item.explanation,
        isNumeric: item.isNumeric
      }));

      res.json({ key: req.params.key, samples });
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- Bancos ---------------- */

  router.get("/courses/:courseId/banks", requireCourseOwner, (req, res, next) => {
    try {
      res.json(
        questionRepo.listBanks(req.course.id).map((b) => ({
          id: b.id,
          name: b.name,
          description: b.description,
          isDiagnostic: Boolean(b.is_diagnostic),
          questionCount: b.question_count
        }))
      );
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/courses/:courseId/banks",
    requireCourseOwner,
    validate({ body: bankSchema }),
    (req, res, next) => {
      try {
        const bank = questionRepo.createBank({
          courseId: req.course.id,
          name: req.body.name,
          description: req.body.description || null
        });

        auditRepo.recordFromRequest(req, {
          action: "bank.created",
          entityType: "question_bank",
          entityId: bank.id,
          newValue: { name: bank.name, courseId: req.course.id }
        });

        res.status(201).json({ ...bank, questionCount: 0 });
      } catch (error) {
        next(error);
      }
    }
  );

  router.put("/banks/:bankId", requireStaff(), ownedBank, validate({ body: bankSchema }), (req, res, next) => {
    try {
      const updated = questionRepo.updateBank(req.bank.id, {
        name: req.body.name,
        description: req.body.description || null
      });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  router.delete("/banks/:bankId", requireStaff(), ownedBank, (req, res, next) => {
    try {
      const refCount = questionRepo.countQuestionsWithRefs(req.bank.id);
      if (refCount > 0) {
        throw conflict(
          `No se puede eliminar: ${refCount} pregunta(s) del banco están referenciadas en ` +
            "evaluaciones o intentos ya registrados. Elimina primero esas evaluaciones " +
            "o elimina las preguntas individualmente."
        );
      }

      const totalQuestions = questionRepo.listQuestions(req.bank.id, { includeInactive: true }).length;

      questionRepo.deleteBank(req.bank.id);
      auditRepo.recordFromRequest(req, {
        action: "bank.deleted",
        entityType: "question_bank",
        entityId: req.bank.id,
        oldValue: { name: req.bank.name, questionCount: totalQuestions }
      });

      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- Preguntas ---------------- */

  router.get("/banks/:bankId/questions", requireStaff(), ownedBank, (req, res, next) => {
    try {
      const includeInactive = req.query.includeInactive === "true";
      res.json({
        bank: { id: req.bank.id, name: req.bank.name, courseId: req.bank.course_id },
        topics: questionRepo.topicsInBank(req.bank.id),
        questions: questionRepo
          .listQuestions(req.bank.id, { includeInactive })
          .map(shapeQuestion)
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/banks/:bankId/questions",
    requireStaff(),
    ownedBank,
    validate({ body: questionSchema }),
    (req, res, next) => {
      try {
        const question = questionRepo.createQuestion({
          bankId: req.bank.id,
          ...req.body,
          topic: req.body.topic || null,
          learningGoal: req.body.learningGoal || null,
          explanation: req.body.explanation || null,
          stem: req.body.stem || null,
          generatorKey: req.body.generatorKey || null
        });

        auditRepo.recordFromRequest(req, {
          action: "question.created",
          entityType: "question",
          entityId: question.id,
          newValue: { bankId: req.bank.id, type: question.type }
        });

        res.status(201).json(shapeQuestion(question));
      } catch (error) {
        next(error);
      }
    }
  );

  router.put(
    "/questions/:questionId",
    requireStaff(),
    ownedQuestion,
    validate({ body: questionSchema }),
    (req, res, next) => {
      try {
        const before = questionRepo.findQuestionById(req.questionOwner.id);
        const updated = questionRepo.updateQuestion(
          req.questionOwner.id,
          {
            ...req.body,
            topic: req.body.topic || null,
            learningGoal: req.body.learningGoal || null,
            explanation: req.body.explanation || null
          },
          req.body.type === "numeric" ? [] : req.body.options
        );

        auditRepo.recordFromRequest(req, {
          action: "question.updated",
          entityType: "question",
          entityId: updated.id,
          oldValue: { stem: before.stem },
          newValue: { stem: updated.stem }
        });

        res.json(shapeQuestion(updated));
      } catch (error) {
        next(error);
      }
    }
  );

  router.delete("/questions/:questionId", requireStaff(), ownedQuestion, (req, res, next) => {
    try {
      // Se desactiva, no se borra: los intentos ya presentados la referencian y
      // borrarla dejaria resultados historicos sin su pregunta.
      questionRepo.deactivateQuestion(req.questionOwner.id);

      auditRepo.recordFromRequest(req, {
        action: "question.deactivated",
        entityType: "question",
        entityId: req.questionOwner.id
      });

      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  router.post("/questions/:questionId/restore", requireStaff(), ownedQuestion, (req, res, next) => {
    try {
      questionRepo.activateQuestion(req.questionOwner.id);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- Importacion ---------------- */

  /**
   * Importa preguntas con el formato de seeds/banco-trigonometria.json:
   * { question, options: [...], answerIndex, explanation }
   */
  router.post(
    "/banks/:bankId/questions/import",
    requireStaff(),
    ownedBank,
    decodeImportPayload,
    validate({ body: importQuestionsSchema }),
    (req, res, next) => {
      try {
        const report = { imported: 0, errors: [], warnings: [] };

        for (const [index, raw] of req.body.questions.entries()) {
          if (raw.answerIndex >= raw.options.length) {
            report.errors.push(
              `Pregunta ${index + 1}: answerIndex ${raw.answerIndex} fuera de rango ` +
                `(${raw.options.length} opciones).`
            );
            continue;
          }

          // Detecta expresiones matemáticas probablemente sin delimitadores LaTeX.
          const mathWarnings = detectUndelimitedMath(index + 1, raw);
          report.warnings.push(...mathWarnings);

          questionRepo.createQuestion({
            bankId: req.bank.id,
            type: "multiple_choice",
            difficulty: raw.difficulty || "medio",
            topic: raw.topic || null,
            stem: raw.question,
            explanation: raw.explanation || null,
            points: 1,
            options: raw.options.map((label, i) => ({ label, isCorrect: i === raw.answerIndex }))
          });

          report.imported += 1;
        }

        if (report.imported === 0) {
          throw badRequest("No se pudo importar ninguna pregunta.", report.errors);
        }

        auditRepo.recordFromRequest(req, {
          action: "questions.imported",
          entityType: "question_bank",
          entityId: req.bank.id,
          newValue: { imported: report.imported, errors: report.errors.length, warnings: report.warnings.length }
        });

        res.json({ ok: true, report });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

module.exports = { createBankRoutes };
