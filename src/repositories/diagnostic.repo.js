"use strict";

/**
 * Reporte diagnostico (Fase 4, Modulo 2).
 *
 * El valor de un diagnostico NO esta en la nota individual: esta en el
 * agregado. Saber que Ana saco 3,2 no sirve para planear nada; saber que el
 * 70 % del grupo falla "fracciones" decide como empieza la primera semana.
 *
 * Por eso todas las consultas de aqui agregan por TEMA y por OBJETIVO, y la
 * unica que baja al estudiante es el mapa de calor —que existe para encontrar
 * a quien necesita refuerzo, no para calificarlo—.
 */
function createDiagnosticRepo(db) {
  const stmts = {
    /** Acierto por tema en todo el grupo. Es la consulta que planea la clase. */
    byTopic: db.prepare(`
      SELECT COALESCE(q.topic, 'Sin tema') AS topic,
             COUNT(aa.id) AS answered,
             SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) AS correct,
             COUNT(DISTINCT t.student_id) AS students
      FROM attempts t
      JOIN attempt_answers aa ON aa.attempt_id = t.id
      JOIN questions q ON q.id = aa.question_id
      WHERE t.assessment_id = ?
        AND t.status IN ('submitted','auto_submitted','provisional')
      GROUP BY COALESCE(q.topic, 'Sin tema')
      ORDER BY (CAST(SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) AS REAL) /
                NULLIF(COUNT(aa.id), 0)) ASC
    `),

    byGoal: db.prepare(`
      SELECT COALESCE(q.learning_goal, 'Sin objetivo') AS goal,
             COUNT(aa.id) AS answered,
             SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) AS correct
      FROM attempts t
      JOIN attempt_answers aa ON aa.attempt_id = t.id
      JOIN questions q ON q.id = aa.question_id
      WHERE t.assessment_id = ?
        AND t.status IN ('submitted','auto_submitted','provisional')
      GROUP BY COALESCE(q.learning_goal, 'Sin objetivo')
    `),

    /** Mapa de calor tema x estudiante: para ver a quien acompañar. */
    heatmap: db.prepare(`
      SELECT u.id AS student_id, u.full_name AS student_name,
             COALESCE(q.topic, 'Sin tema') AS topic,
             COUNT(aa.id) AS answered,
             SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) AS correct
      FROM attempts t
      JOIN users u ON u.id = t.student_id
      JOIN attempt_answers aa ON aa.attempt_id = t.id
      JOIN questions q ON q.id = aa.question_id
      WHERE t.assessment_id = ?
        AND t.status IN ('submitted','auto_submitted','provisional')
      GROUP BY u.id, COALESCE(q.topic, 'Sin tema')
      ORDER BY u.full_name
    `),

    /** Las preguntas que mas se fallan, en crudo. */
    hardestItems: db.prepare(`
      SELECT q.id, q.stem, COALESCE(q.topic, 'Sin tema') AS topic,
             COUNT(aa.id) AS answered,
             SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) AS correct
      FROM attempts t
      JOIN attempt_answers aa ON aa.attempt_id = t.id
      JOIN questions q ON q.id = aa.question_id
      WHERE t.assessment_id = ?
        AND t.status IN ('submitted','auto_submitted','provisional')
      GROUP BY q.id
      HAVING COUNT(aa.id) > 0
      ORDER BY (CAST(SUM(CASE WHEN aa.is_correct = 1 THEN 1 ELSE 0 END) AS REAL) /
                COUNT(aa.id)) ASC
      LIMIT 10
    `),

    participation: db.prepare(`
      SELECT COUNT(*) AS submitted,
             (SELECT COUNT(DISTINCT e.student_id)
                FROM enrollments e
                JOIN course_groups g ON g.id = e.course_group_id
                JOIN assessments a ON a.course_id = g.course_id
               WHERE a.id = ? AND e.status = 'active'
                 AND (a.course_group_id IS NULL OR a.course_group_id = e.course_group_id)
             ) AS enrolled
      FROM attempts
      WHERE assessment_id = ? AND status IN ('submitted','auto_submitted','provisional')
    `),

    /** Diagnosticos de la misma materia, para comparar inicio contra final. */
    siblings: db.prepare(`
      SELECT a.id, a.title, a.created_at,
             (SELECT COUNT(*) FROM attempts t
               WHERE t.assessment_id = a.id
                 AND t.status IN ('submitted','auto_submitted','provisional')) AS submitted
      FROM assessments a
      WHERE a.course_id = ? AND a.kind = 'diagnostic' AND a.id <> ?
      ORDER BY a.created_at
    `)
  };

  return {
    byTopic: (assessmentId) => stmts.byTopic.all(assessmentId),
    byGoal: (assessmentId) => stmts.byGoal.all(assessmentId),
    heatmap: (assessmentId) => stmts.heatmap.all(assessmentId),
    hardestItems: (assessmentId) => stmts.hardestItems.all(assessmentId),
    participation: (assessmentId) => stmts.participation.get(assessmentId, assessmentId),
    siblings: (courseId, assessmentId) => stmts.siblings.all(courseId, assessmentId)
  };
}

module.exports = { createDiagnosticRepo };
