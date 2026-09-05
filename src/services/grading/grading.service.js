"use strict";

const { computeFinalGrade, scoreRubric } = require("./formula");
const { badRequest, notFound, conflict } = require("../../lib/httpError");

/**
 * Calificacion manual e hibrida (Fase 3, Modulo 3).
 *
 * Aqui viven las reglas; la formula pura esta en formula.js y el SQL en el
 * repositorio. La separacion importa porque este modulo decide notas: cada
 * pieza tiene que poder leerse y probarse sin arrastrar a las otras.
 */
function createGradingService({ gradingRepo, enrollmentRepo, attemptRepo, auditRepo, db }) {
  /**
   * Crea la lista de trabajo: una ficha por estudiante matriculado.
   *
   * Se ejecuta por lote a proposito. La alternativa —crear la ficha cuando la
   * docente abre a cada estudiante— haria que quien no entrego simplemente no
   * apareciera, y quien no entrego es exactamente a quien hay que ver.
   *
   * Es idempotente: volver a ejecutarlo incorpora a los que se matricularon
   * despues sin tocar lo ya calificado.
   */
  function createBatch({ assessment, actorId }) {
    const students = enrollmentRepo.listActiveStudents(
      assessment.course_id,
      assessment.course_group_id || null
    );

    if (students.length === 0) {
      throw conflict("No hay estudiantes matriculados en este grupo.");
    }

    const run = db.transaction(() => {
      let created = 0;

      for (const student of students) {
        // En una evaluacion hibrida se engancha el intento en linea, que es de
        // donde sale el 20 %. Si no presento, la ficha existe igual con la nota
        // de respuesta en null: la formula sabe distinguir eso de un cero.
        const attempt =
          assessment.kind === "hybrid"
            ? attemptRepo.findGradedForStudent(assessment.id, student.id)
            : null;

        gradingRepo.upsertGrading({
          assessmentId: assessment.id,
          studentId: student.id,
          attemptId: attempt ? attempt.id : null,
          answerGrade: attempt ? attempt.answer_grade : null
        });
        created += 1;
      }

      return created;
    });

    const count = run();

    auditRepo.record({
      actorId,
      actorRole: "teacher",
      action: "grading.batch_created",
      entityType: "assessment",
      entityId: assessment.id,
      newValue: { students: count, kind: assessment.kind }
    });

    return { students: count };
  }

  /**
   * Calcula y guarda la nota de una ficha.
   *
   * Recibe los puntajes por criterio —o una nota directa si no hay rubrica— y
   * SIEMPRE recalcula desde la rubrica guardada. El cliente no puede enviar la
   * nota final: es el mismo principio del hallazgo C2 aplicado al Modulo 3.
   */
  function grade({ gradingId, criterionScores = [], directGrade = null, feedback, actorId }) {
    const grading = gradingRepo.findGradingWithContext(gradingId);
    if (!grading) throw notFound("Ficha de calificacion no encontrada.");

    if (grading.published_at) {
      throw conflict(
        "Esta nota ya fue publicada. Retirala de publicacion antes de cambiarla."
      );
    }

    const scaleMax = grading.grade_scale_max || 5;
    const criteria = grading.rubric_id ? gradingRepo.listCriteria(grading.rubric_id) : [];

    let procedureRaw = null;
    let procedureMax = null;

    if (criteria.length > 0) {
      const scored = scoreRubric(criterionScores, criteria, scaleMax);
      if (scored) {
        procedureRaw = scored.raw;
        procedureMax = scored.max;
      }
    } else if (directGrade !== null && directGrade !== undefined && directGrade !== "") {
      /**
       * Modo sin rubrica: nota directa 0–escala.
       *
       * Existe porque el uso mas comun es transcribir lo que ya se califico en
       * papel, y obligar a montar una rubrica para eso convertiria una tarea de
       * dos minutos en una de veinte. Se representa como una rubrica de un solo
       * criterio para que la formula sea la misma en ambos caminos.
       */
      const value = Number(directGrade);
      if (!Number.isFinite(value) || value < 0 || value > scaleMax) {
        throw badRequest(`La nota debe estar entre 0 y ${scaleMax}.`);
      }
      procedureRaw = value;
      procedureMax = scaleMax;
    }

    const result = computeFinalGrade({
      kind: grading.kind === "manual" ? "manual" : "hybrid",
      answerGrade: grading.answer_grade,
      procedureRaw,
      procedureMax,
      answerWeight: grading.answer_weight,
      procedureWeight: grading.procedure_weight,
      missingProcedurePolicy: grading.missing_procedure_policy,
      scaleMax
    });

    /**
     * Se congela con que numeros se calculo.
     *
     * Es lo que permite responder una reclamacion tres meses despues sin
     * depender de que la evaluacion siga configurada igual. Ver PLAN.md §14.
     */
    const snapshot = {
      kind: grading.kind,
      answerGrade: grading.answer_grade,
      procedureRaw,
      procedureMax,
      answerWeight: grading.answer_weight,
      procedureWeight: grading.procedure_weight,
      missingProcedurePolicy: grading.missing_procedure_policy,
      scaleMax,
      explanation: result.explanation,
      computedAt: new Date().toISOString()
    };

    const saved = db.transaction(() => {
      if (criteria.length > 0) {
        const valid = new Set(criteria.map((c) => c.id));
        gradingRepo.saveScores(
          gradingId,
          criterionScores
            .filter((s) => valid.has(Number(s.criterionId)))
            .map((s) => ({
              criterionId: Number(s.criterionId),
              points: Number(s.points),
              comment: s.comment || null
            }))
        );
      }

      return gradingRepo.saveGrade(gradingId, {
        status: result.status,
        procedureRaw,
        procedureMax,
        procedureGrade: result.procedureGrade,
        answerGrade: grading.answer_grade,
        finalGrade: result.finalGrade,
        formulaSnapshot: snapshot,
        feedback,
        gradedBy: actorId
      });
    })();

    auditRepo.record({
      actorId,
      actorRole: "teacher",
      action: "grading.graded",
      entityType: "manual_grading",
      entityId: gradingId,
      oldValue: { finalGrade: grading.final_grade },
      newValue: { finalGrade: result.finalGrade, status: result.status }
    });

    return { grading: saved, result };
  }

  /**
   * Publica una nota.
   *
   * Solo lo ya calificado. Publicar una ficha pendiente mostraria "sin nota" al
   * estudiante como si fuera un resultado.
   */
  function publish({ gradingId, actorId }) {
    const grading = gradingRepo.findGradingWithContext(gradingId);
    if (!grading) throw notFound("Ficha de calificacion no encontrada.");

    if (grading.status !== "graded") {
      throw conflict("Solo se pueden publicar notas ya calificadas.");
    }

    gradingRepo.publish(gradingId);

    auditRepo.record({
      actorId,
      actorRole: "teacher",
      action: "grading.published",
      entityType: "manual_grading",
      entityId: gradingId,
      newValue: { finalGrade: grading.final_grade, studentId: grading.student_id }
    });

    return gradingRepo.findGrading(gradingId);
  }

  function publishAll({ assessment, actorId }) {
    const count = gradingRepo.publishAll(assessment.id);

    auditRepo.record({
      actorId,
      actorRole: "teacher",
      action: "grading.published_batch",
      entityType: "assessment",
      entityId: assessment.id,
      newValue: { published: count }
    });

    return { published: count };
  }

  /**
   * Retira una nota de publicacion.
   *
   * Queda en auditoria con mas detalle que la publicacion: retirar una nota que
   * el estudiante ya vio es lo que genera reclamaciones, y hace falta poder
   * reconstruir quien lo hizo y cuando.
   */
  function unpublish({ gradingId, actorId }) {
    const grading = gradingRepo.findGradingWithContext(gradingId);
    if (!grading) throw notFound("Ficha de calificacion no encontrada.");

    gradingRepo.unpublish(gradingId);

    auditRepo.record({
      actorId,
      actorRole: "teacher",
      action: "grading.unpublished",
      entityType: "manual_grading",
      entityId: gradingId,
      oldValue: { finalGrade: grading.final_grade, publishedAt: grading.published_at },
      newValue: { studentId: grading.student_id }
    });

    return gradingRepo.findGrading(gradingId);
  }

  /**
   * Respuestas en linea del estudiante, para la pantalla dividida.
   *
   * Es la mitad derecha de la verificacion: se ve QUE respondio junto a la foto
   * de COMO lo hizo. Esa comparacion es todo el proposito del modulo hibrido.
   *
   * Aqui SI se muestra la respuesta correcta y el acierto: quien mira es la
   * docente, no el estudiante. El hallazgo C1 protege el examen en curso, no la
   * calificacion posterior.
   */
  function describeOnlineAnswers(attemptId) {
    const items = attemptRepo.listItemsWithAnswers(attemptId).filter((i) => !i.is_canary);
    const answers = new Map(attemptRepo.listAnswers(attemptId).map((a) => [a.question_id, a]));

    return items.map((item) => {
      const answer = answers.get(item.question_id);
      const options = item.options_json ? JSON.parse(item.options_json) : null;
      const label = (key) =>
        options ? (options.find((o) => o.key === String(key)) || {}).label ?? null : null;

      return {
        position: item.position,
        stem: item.stem,
        isCorrect: answer ? Boolean(answer.is_correct) : false,
        answered: Boolean(answer),
        studentAnswer: answer
          ? options
            ? label(answer.answer_key)
            : answer.numeric_answer
          : null,
        correctAnswer: options
          ? label(item.correct_key)
          : String(item.correct_key).split("|")[0]
      };
    });
  }

  return { createBatch, grade, publish, publishAll, unpublish, describeOnlineAnswers };
}

module.exports = { createGradingService };
