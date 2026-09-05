"use strict";

/**
 * Consultas para la analitica de deteccion.
 *
 * Aisladas del resto porque leen datos de varios intentos a la vez y solo las
 * usa el panel docente. Ninguna de estas consultas debe ser accesible desde el
 * lado del estudiante: exponen `correct_key` indirectamente al revelar quien
 * acerto que.
 */
function createAnalyticsRepo(db) {
  const stmts = {
    /** Respuestas de toda una evaluacion, con lo necesario para la analitica. */
    answersForAssessment: db.prepare(`
      SELECT
        t.id            AS attempt_id,
        t.student_id    AS student_id,
        u.full_name     AS student_name,
        aa.question_id  AS question_id,
        aa.answer_key   AS answer_key,
        aa.is_correct   AS is_correct,
        aa.latency_ms   AS latency_ms,
        aa.answered_at  AS answered_at,
        ai.position     AS position,
        LENGTH(ai.stem) AS stem_length,
        ai.options_json AS options_json
      FROM attempts t
      JOIN users u ON u.id = t.student_id
      JOIN attempt_answers aa ON aa.attempt_id = t.id
      JOIN attempt_items ai ON ai.attempt_id = t.id AND ai.question_id = aa.question_id
      WHERE t.assessment_id = ? AND t.status <> 'voided'
      ORDER BY t.id, ai.position
    `),

    /** Intentos de la evaluacion con su telemetria agregada. */
    attemptsForAssessment: db.prepare(`
      SELECT t.id, t.student_id, t.status, t.violations, t.focus_seconds,
             t.flagged, t.flag_reasons, t.answer_grade, t.raw_score, t.max_score,
             t.started_at, t.submitted_at, t.device_hash, t.ip_hash,
             u.full_name, u.email
      FROM attempts t
      JOIN users u ON u.id = t.student_id
      WHERE t.assessment_id = ? AND t.status <> 'voided'
      ORDER BY t.started_at
    `),

    /** Eventos de proctoring de todos los intentos de una evaluacion. */
    eventsForAssessment: db.prepare(`
      SELECT e.attempt_id, e.type, e.occurred_at, e.duration_ms
      FROM proctor_events e
      JOIN attempts t ON t.id = e.attempt_id
      WHERE t.assessment_id = ?
      ORDER BY e.attempt_id, e.occurred_at
    `),

    /** Notas de dos evaluaciones, emparejadas por estudiante. */
    gradesForContrast: db.prepare(`
      SELECT
        u.id        AS student_id,
        u.full_name AS student_name,
        (SELECT ta.answer_grade FROM attempts ta
          WHERE ta.assessment_id = @a AND ta.student_id = u.id
            AND ta.status IN ('submitted','auto_submitted','provisional')
          ORDER BY ta.id DESC LIMIT 1) AS grade_a,
        (SELECT tb.answer_grade FROM attempts tb
          WHERE tb.assessment_id = @b AND tb.student_id = u.id
            AND tb.status IN ('submitted','auto_submitted','provisional')
          ORDER BY tb.id DESC LIMIT 1) AS grade_b
      FROM users u
      WHERE u.role = 'student'
        AND EXISTS (
          SELECT 1 FROM attempts t
          WHERE t.student_id = u.id AND t.assessment_id IN (@a, @b)
        )
      ORDER BY u.full_name COLLATE NOCASE
    `),

    /** Rendimiento por item: sirve para el reporte por tema. */
    itemStats: db.prepare(`
      SELECT
        ai.question_id,
        q.topic,
        q.difficulty,
        COUNT(*)                                        AS answered,
        SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) AS correct,
        MIN(ai.stem)                                    AS sample_stem
      FROM attempts t
      JOIN attempt_items ai ON ai.attempt_id = t.id
      JOIN questions q ON q.id = ai.question_id
      LEFT JOIN attempt_answers aa
             ON aa.attempt_id = t.id AND aa.question_id = ai.question_id
      WHERE t.assessment_id = ? AND t.status <> 'voided'
      GROUP BY ai.question_id
      ORDER BY (CAST(SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) AS REAL)
                / NULLIF(COUNT(*), 0))
    `)
  };

  /** Convierte una fila de respuesta al formato que espera la analitica. */
  function shapeAnswer(row) {
    let optionCount = null;
    if (row.options_json) {
      try {
        optionCount = JSON.parse(row.options_json).length;
      } catch {
        optionCount = null;
      }
    }

    return {
      attemptId: row.attempt_id,
      studentId: row.student_id,
      studentName: row.student_name,
      questionId: row.question_id,
      answerKey: row.answer_key,
      isCorrect: Boolean(row.is_correct),
      latencyMs: row.latency_ms,
      answeredAt: row.answered_at,
      position: row.position,
      stemLength: row.stem_length,
      optionCount
    };
  }

  return {
    listAnswers: (assessmentId) => stmts.answersForAssessment.all(assessmentId).map(shapeAnswer),

    /** Respuestas agrupadas por intento. */
    answersByAttempt(assessmentId) {
      const grouped = new Map();
      for (const answer of this.listAnswers(assessmentId)) {
        if (!grouped.has(answer.attemptId)) grouped.set(answer.attemptId, []);
        grouped.get(answer.attemptId).push(answer);
      }
      return grouped;
    },

    listAttempts: (assessmentId) =>
      stmts.attemptsForAssessment.all(assessmentId).map((a) => ({
        id: a.id,
        studentId: a.student_id,
        studentName: a.full_name,
        email: a.email,
        status: a.status,
        violations: a.violations,
        focusSeconds: a.focus_seconds,
        flagged: Boolean(a.flagged),
        flagReasons: a.flag_reasons ? JSON.parse(a.flag_reasons) : [],
        answerGrade: a.answer_grade,
        rawScore: a.raw_score,
        maxScore: a.max_score,
        startedAt: a.started_at,
        submittedAt: a.submitted_at,
        deviceHash: a.device_hash,
        ipHash: a.ip_hash
      })),

    /** Eventos agrupados por intento. */
    eventsByAttempt(assessmentId) {
      const grouped = new Map();
      for (const row of stmts.eventsForAssessment.all(assessmentId)) {
        if (!grouped.has(row.attempt_id)) grouped.set(row.attempt_id, []);
        grouped.get(row.attempt_id).push({
          type: row.type,
          occurredAt: row.occurred_at,
          durationMs: row.duration_ms
        });
      }
      return grouped;
    },

    gradesForContrast: (assessmentA, assessmentB) =>
      stmts.gradesForContrast.all({ a: assessmentA, b: assessmentB }).map((r) => ({
        studentId: r.student_id,
        studentName: r.student_name,
        gradeA: r.grade_a,
        gradeB: r.grade_b
      })),

    itemStats: (assessmentId) =>
      stmts.itemStats.all(assessmentId).map((r) => ({
        questionId: r.question_id,
        topic: r.topic,
        difficulty: r.difficulty,
        answered: r.answered,
        correct: r.correct || 0,
        accuracy: r.answered > 0 ? (r.correct || 0) / r.answered : null,
        sampleStem: r.sample_stem
      }))
  };
}

module.exports = { createAnalyticsRepo };
