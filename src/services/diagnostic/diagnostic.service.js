"use strict";

const crypto = require("crypto");
const { generateDiagnostic } = require("./generate");
const { badRequest, notFound } = require("../../lib/httpError");

/**
 * Modulo de diagnostico (Fase 4, Modulo 2).
 *
 * EL PASO NUEVO respecto a la herramienta original es la REVISION. Antes se
 * generaba y se entregaba; ahora se genera un borrador, se revisa item por item
 * y solo lo revisado se puede publicar.
 *
 * No es burocracia: la generacion por plantillas produce items aceptables pero
 * no infalibles, y publicar sin mirar delante de un grupo es como entregar un
 * examen sin leerlo. Ver PLAN.md §5.3 y §15, H-044.
 *
 * Los items generados se guardan como preguntas normales en un banco marcado
 * `is_diagnostic`. Con eso, aplicar el diagnostico reutiliza el motor de
 * intentos de M1 entero: ni una linea de codigo duplicada.
 */
function createDiagnosticService({ questionRepo, assessmentRepo, auditRepo, db }) {
  /**
   * Genera un diagnostico y lo guarda como borrador.
   *
   * Las preguntas nacen con `reviewed_at = NULL` y `is_active = 0`: existen,
   * se pueden editar, pero no entran en ninguna evaluacion hasta que alguien
   * las mire.
   */
  function generate({ course, objetivo, tema, type, count, actorId }) {
    const seed = crypto.randomUUID();
    const draft = generateDiagnostic({ objetivo, tema, type, count, seed });

    const bank = questionRepo.createBank({
      courseId: course.id,
      name: `Diagnóstico · ${draft.tema || "sin tema"}`,
      description: draft.objetivo || null,
      isDiagnostic: true
    });

    const save = db.transaction(() => {
      for (const item of draft.items) {
        questionRepo.createQuestion({
          bankId: bank.id,
          type: item.type,
          difficulty: "medio",
          topic: item.topic,
          learningGoal: draft.objetivo || null,
          stem: item.stem,
          explanation: item.explanation,
          points: 1,
          // Nacen inactivas: un borrador sin revisar no puede colarse en una
          // evaluacion por descuido.
          isActive: false,
          options: item.options.map((label, index) => ({
            label,
            isCorrect: index === item.correctIndex
          }))
        });
      }
    });

    save();

    auditRepo.record({
      actorId,
      actorRole: "teacher",
      action: "diagnostic.generated",
      entityType: "question_bank",
      entityId: bank.id,
      newValue: {
        courseId: course.id,
        items: draft.items.length,
        domain: draft.domain,
        quality: draft.quality,
        type: draft.type
      }
    });

    return {
      bankId: bank.id,
      seed,
      domain: draft.domain,
      quality: draft.quality,
      intro: draft.intro,
      objetivo: draft.objetivo,
      tema: draft.tema,
      type: draft.type,
      items: draft.items.length,
      // Se devuelve para pintarlo en la interfaz. La docente tiene que saber
      // que camino se uso ANTES de empezar a revisar.
      warning:
        draft.quality === "templated"
          ? "Estos ítems se generaron con plantillas: evalúan familiaridad con el " +
            "tema, no dominio del contenido. Revísalos y edítalos antes de publicar."
          : null
    };
  }

  /**
   * Marca una pregunta como revisada y la activa.
   *
   * Activar y marcar como revisado son la MISMA operacion a proposito. Si
   * fueran dos, existiria el estado "activa pero sin revisar", que es
   * exactamente el que este modulo quiere hacer imposible.
   */
  function review({ questionId, actorId, changes = null }) {
    const question = questionRepo.findQuestionById(questionId);
    if (!question) throw notFound("Pregunta no encontrada.");

    if (changes) {
      /**
       * Las opciones van como TERCER argumento, no dentro de los campos.
       *
       * `updateQuestion(id, fields, options)` reemplaza las opciones solo si se
       * le pasan aparte; metidas en `fields` se ignoran sin decir nada. Con eso,
       * corregir cual es la respuesta correcta durante la revision parecia
       * funcionar —la interfaz confirmaba— y la pregunta conservaba la clave
       * vieja. Ver PLAN.md §15, H-046.
       */
      const { options, ...fields } = changes;
      questionRepo.updateQuestion(questionId, fields, options || null);
    }

    questionRepo.markReviewed(questionId, actorId);

    auditRepo.record({
      actorId,
      actorRole: "teacher",
      action: "diagnostic.reviewed",
      entityType: "question",
      entityId: questionId,
      newValue: { edited: Boolean(changes) }
    });

    return questionRepo.findQuestionById(questionId);
  }

  /**
   * Publica el diagnostico: crea la evaluacion con las preguntas revisadas.
   *
   * `weight_in_course = 0` siempre. Un diagnostico mide de donde parte el
   * grupo; ponerle nota castiga por no saber todavia lo que el curso viene a
   * enseñar.
   */
  function publish({ course, bankId, title, courseGroupId, actorId }) {
    /**
     * `includeInactive` NO es opcional aqui.
     *
     * Sin el, `listQuestions` devuelve solo las activas —es decir, solo las ya
     * revisadas— y el recuento de descartadas siempre daria cero: las que se
     * quedan fuera desaparecerian en silencio. Publicar 6 de 8 preguntas sin
     * decirlo es peor que no publicar. Ver PLAN.md §15, H-045.
     */
    const questions = questionRepo.listQuestions(bankId, { includeInactive: true });
    const revisadas = questions.filter((q) => q.reviewed_at && q.is_active);

    if (revisadas.length === 0) {
      throw badRequest(
        "No hay preguntas revisadas. Revisa al menos una antes de publicar el diagnóstico."
      );
    }

    const assessment = assessmentRepo.create({
      courseId: course.id,
      courseGroupId: courseGroupId ?? null,
      kind: "diagnostic",
      title,
      status: "draft",
      durationMinutes: Math.max(10, revisadas.length * 2),
      maxAttempts: 1,
      // Un diagnostico es formativo: conviene que el estudiante vea en que
      // fallo apenas termine, mientras recuerda por que respondio eso.
      showFeedback: "after_submit",
      requireDeclaration: false,
      watermarkMode: "none",
      weightInCourse: 0,
      createdBy: actorId
    });

    assessmentRepo.setQuestions(
      assessment.id,
      revisadas.map((q) => ({ questionId: q.id, points: null }))
    );

    auditRepo.record({
      actorId,
      actorRole: "teacher",
      action: "diagnostic.published",
      entityType: "assessment",
      entityId: assessment.id,
      newValue: {
        bankId,
        questions: revisadas.length,
        skipped: questions.length - revisadas.length
      }
    });

    return {
      assessment,
      published: revisadas.length,
      skipped: questions.length - revisadas.length
    };
  }

  return { generate, review, publish };
}

module.exports = { createDiagnosticService };
