"use strict";

const express = require("express");
const { z } = require("zod");
const { validate } = require("../middleware/validate");
const { requireStaff } = require("../middleware/auth");
const { notFound, badRequest } = require("../lib/httpError");
const { TYPES, MAX_ITEMS } = require("../services/diagnostic/generate");
const { listDomains } = require("../services/diagnostic/domains");

/**
 * Evaluacion diagnostica (Fase 4, Modulo 2).
 *
 * Flujo completo: generar -> revisar -> publicar -> reporte.
 *
 * La generacion ocurre EN EL SERVIDOR. En la herramienta original ocurria en el
 * navegador, con las respuestas correctas del lado del estudiante desde el
 * primer instante; traerla aqui es lo que evita reintroducir el hallazgo C1 en
 * un modulo nuevo.
 */

const generateSchema = z.object({
  objetivo: z.string().trim().min(5, "Escribe el objetivo de aprendizaje.").max(500),
  tema: z.string().trim().min(2, "Escribe la temática.").max(200),
  type: z.enum(TYPES).default("mc"),
  count: z.coerce.number().int().min(1).max(MAX_ITEMS).default(10)
});

const reviewSchema = z.object({
  stem: z.string().trim().min(5).max(2000).optional(),
  topic: z.string().trim().max(120).optional().or(z.literal("")),
  explanation: z.string().trim().max(2000).optional().or(z.literal("")),
  options: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(500),
        isCorrect: z.boolean().default(false)
      })
    )
    .min(2)
    .max(10)
    .optional()
});

const publishSchema = z.object({
  title: z.string().trim().min(3, "El título es obligatorio.").max(200),
  courseGroupId: z.coerce.number().int().positive().nullable().optional()
});

function createDiagnosticRoutes({
  diagnosticService,
  diagnosticRepo,
  questionRepo,
  assessmentRepo,
  guards
}) {
  const router = express.Router();
  const { requireCourseOwner } = guards;

  /** Comprueba que el banco sea de una materia de esta docente. */
  function ownedBank(req, _res, next) {
    const bank = questionRepo.findBankWithCourse(Number(req.params.bankId));
    if (!bank || bank.teacher_id !== req.session.userId) {
      return next(notFound("Banco no encontrado."));
    }
    req.bank = bank;
    next();
  }

  function ownedAssessment(req, _res, next) {
    const assessment = assessmentRepo.findWithCourse(Number(req.params.assessmentId));
    if (!assessment || assessment.teacher_id !== req.session.userId) {
      return next(notFound("Evaluacion no encontrada."));
    }
    req.assessment = assessment;
    next();
  }

  /* ================= Generar ================= */

  /** Dominios reconocidos, para que la interfaz explique que se detecta. */
  router.get("/diagnosticos/dominios", requireStaff(), (_req, res) => {
    res.json({ domains: listDomains(), types: TYPES, maxItems: MAX_ITEMS });
  });

  router.post(
    "/courses/:courseId/diagnosticos",
    requireCourseOwner,
    validate({ body: generateSchema }),
    (req, res, next) => {
      try {
        res.status(201).json(
          diagnosticService.generate({
            course: req.course,
            ...req.body,
            actorId: req.session.userId
          })
        );
      } catch (error) {
        next(error);
      }
    }
  );

  /* ================= Revisar ================= */

  /**
   * Borrador completo, incluidas las preguntas inactivas.
   *
   * `includeInactive` es lo que distingue esta ruta de la del banco normal: un
   * diagnostico recien generado esta ENTERO inactivo, y sin esto la pantalla de
   * revision saldria vacia.
   */
  router.get("/diagnosticos/:bankId", requireStaff(), ownedBank, (req, res, next) => {
    try {
      const questions = questionRepo.listQuestions(req.bank.id, { includeInactive: true });

      res.json({
        bank: {
          id: req.bank.id,
          name: req.bank.name,
          description: req.bank.description,
          courseId: req.bank.course_id
        },
        summary: {
          total: questions.length,
          reviewed: questions.filter((q) => q.reviewed_at).length
        },
        questions: questions.map((q) => ({
          id: q.id,
          type: q.type,
          stem: q.stem,
          topic: q.topic,
          learningGoal: q.learning_goal,
          explanation: q.explanation,
          reviewed: Boolean(q.reviewed_at),
          isActive: Boolean(q.is_active),
          options: q.options.map((o) => ({
            id: o.id,
            label: o.label,
            isCorrect: Boolean(o.is_correct)
          }))
        }))
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/diagnosticos/preguntas/:questionId/revisar",
    requireStaff(),
    validate({ body: reviewSchema }),
    (req, res, next) => {
      try {
        const owner = questionRepo.findQuestionOwner(Number(req.params.questionId));
        if (!owner || owner.teacher_id !== req.session.userId) {
          throw notFound("Pregunta no encontrada.");
        }

        const question = questionRepo.findQuestionById(Number(req.params.questionId));

        // Una edicion sin opcion correcta dejaria una pregunta que nadie puede
        // acertar. Se comprueba aqui porque el esquema no puede saber cuantas
        // correctas debe haber sin conocer el tipo.
        if (req.body.options) {
          const correct = req.body.options.filter((o) => o.isCorrect).length;
          if (correct !== 1) {
            throw badRequest(
              correct === 0
                ? "Marca cuál es la opción correcta."
                : "Solo puede haber una opción correcta."
            );
          }
        }

        const changes = Object.keys(req.body).length > 0 ? { ...question, ...req.body } : null;

        res.json(
          shapeQuestion(
            diagnosticService.review({
              questionId: question.id,
              actorId: req.session.userId,
              changes: changes
                ? {
                    type: changes.type,
                    difficulty: changes.difficulty,
                    topic: changes.topic || null,
                    learningGoal: changes.learning_goal || null,
                    stem: changes.stem,
                    explanation: changes.explanation || null,
                    points: changes.points,
                    options: req.body.options || null
                  }
                : null
            })
          )
        );
      } catch (error) {
        next(error);
      }
    }
  );

  router.delete("/diagnosticos/preguntas/:questionId", requireStaff(), (req, res, next) => {
    try {
      const owner = questionRepo.findQuestionOwner(Number(req.params.questionId));
      if (!owner || owner.teacher_id !== req.session.userId) {
        throw notFound("Pregunta no encontrada.");
      }

      // Se desactiva, no se borra: si el diagnostico ya se aplico, borrarla se
      // llevaria por delante las respuestas que la referencian.
      questionRepo.deactivateQuestion(Number(req.params.questionId));
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  /* ================= Publicar ================= */

  router.post(
    "/diagnosticos/:bankId/publicar",
    requireStaff(),
    ownedBank,
    validate({ body: publishSchema }),
    (req, res, next) => {
      try {
        const result = diagnosticService.publish({
          course: { id: req.bank.course_id },
          bankId: req.bank.id,
          title: req.body.title,
          courseGroupId: req.body.courseGroupId ?? null,
          actorId: req.session.userId
        });

        res.status(201).json({
          assessmentId: result.assessment.id,
          published: result.published,
          skipped: result.skipped,
          note:
            result.skipped > 0
              ? `${result.skipped} pregunta(s) quedaron fuera por no estar revisadas.`
              : null
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ================= Reporte ================= */

  /**
   * Reporte de saberes previos.
   *
   * Lo importante es el AGREGADO. Que Ana sacara 3,2 no sirve para planear
   * nada; que el 70 % del grupo falle "fracciones" decide como empieza la
   * primera semana. Por eso los temas vienen ordenados de PEOR a mejor: lo
   * primero que se lee es lo que hay que reforzar.
   */
  router.get(
    "/assessments/:assessmentId/diagnostico",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        if (req.assessment.kind !== "diagnostic") {
          throw badRequest("Esta evaluación no es un diagnóstico.");
        }

        const id = req.assessment.id;
        const pct = (correct, answered) =>
          answered > 0 ? Math.round((correct / answered) * 100) : null;

        const topics = diagnosticRepo.byTopic(id);
        const heat = diagnosticRepo.heatmap(id);

        // Se reorganiza el mapa de calor por estudiante: la consulta devuelve
        // una fila por (estudiante, tema) y la interfaz necesita una fila por
        // estudiante con todos sus temas.
        const byStudent = new Map();
        for (const row of heat) {
          if (!byStudent.has(row.student_id)) {
            byStudent.set(row.student_id, { studentName: row.student_name, topics: {} });
          }
          byStudent.get(row.student_id).topics[row.topic] = pct(row.correct, row.answered);
        }

        const participation = diagnosticRepo.participation(id);

        res.json({
          assessment: { id, title: req.assessment.title, status: req.assessment.status },
          participation: {
            submitted: participation.submitted,
            enrolled: participation.enrolled,
            // Sin esto, un 80 % de acierto calculado sobre 6 de 30 estudiantes
            // se lee como si el grupo estuviera bien.
            coverage: pct(participation.submitted, participation.enrolled)
          },
          byTopic: topics.map((t) => ({
            topic: t.topic,
            accuracy: pct(t.correct, t.answered),
            answered: t.answered,
            students: t.students
          })),
          byGoal: diagnosticRepo.byGoal(id).map((g) => ({
            goal: g.goal,
            accuracy: pct(g.correct, g.answered)
          })),
          hardest: diagnosticRepo.hardestItems(id).map((q) => ({
            id: q.id,
            stem: q.stem,
            topic: q.topic,
            accuracy: pct(q.correct, q.answered)
          })),
          heatmap: {
            topics: topics.map((t) => t.topic),
            students: [...byStudent.values()]
          },
          siblings: diagnosticRepo.siblings(req.assessment.course_id, id),
          note:
            "Un diagnóstico mide de dónde parte el grupo. No lleva nota: informa " +
            "para planear, no califica por no saber todavía."
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

function shapeQuestion(q) {
  return {
    id: q.id,
    type: q.type,
    stem: q.stem,
    topic: q.topic,
    explanation: q.explanation,
    reviewed: Boolean(q.reviewed_at),
    isActive: Boolean(q.is_active),
    options: (q.options || []).map((o) => ({
      id: o.id,
      label: o.label,
      isCorrect: Boolean(o.is_correct)
    }))
  };
}

module.exports = { createDiagnosticRoutes };
