"use strict";

/**
 * Libro de calificaciones (Fase 5, Modulo 4).
 *
 * EL PROBLEMA QUE RESUELVE ESTE ARCHIVO. A estas alturas una nota puede venir de
 * tres sitios distintos, y cual manda depende del tipo de evaluacion:
 *
 *   manual_gradings.final_grade   evaluaciones manuales e hibridas (Fase 3)
 *   defenses.final_grade          quices sustentados en clase (Fase 2E)
 *   attempts.answer_grade         quices en linea sin sustentacion (Fase 2A)
 *
 * El orden de precedencia importa y no es arbitrario: cada uno de esos valores
 * es MAS DEFINITIVO que el anterior. Una sustentacion sustituye a la nota del
 * quiz; una calificacion manual sustituye a las dos. Se resuelve con COALESCE
 * en ese orden.
 *
 * QUE CUENTA COMO PUBLICADO, que es lo que decide si la nota entra en la
 * definitiva:
 *
 *   manual/hibrida  publicada explicitamente por la docente
 *   sustentada      resuelta (la ficha tiene resultado)
 *   quiz            la evaluacion esta cerrada
 */
function createGradebookRepo(db) {
  const stmts = {
    /** Evaluaciones del curso que llevan peso. Son las columnas del libro. */
    assessments: db.prepare(`
      SELECT a.id, a.title, a.kind, a.status, a.weight_in_course AS weight,
             a.requires_defense, a.created_at
      FROM assessments a
      WHERE a.course_id = @course_id
        AND a.kind <> 'diagnostic'
        AND a.status <> 'archived'
        AND (@group_id IS NULL OR a.course_group_id IS NULL OR a.course_group_id = @group_id)
      ORDER BY a.created_at
    `),

    students: db.prepare(`
      SELECT DISTINCT u.id, u.full_name AS name, u.email
      FROM enrollments e
      JOIN course_groups g ON g.id = e.course_group_id
      JOIN users u ON u.id = e.student_id
      WHERE g.course_id = @course_id
        AND e.status = 'active'
        AND (@group_id IS NULL OR e.course_group_id = @group_id)
      ORDER BY u.full_name
    `),

    /**
     * Una fila por (estudiante, evaluacion) con la nota que manda.
     *
     * El LEFT JOIN triple no es elegante, pero es lo que evita tres consultas y
     * un merge en JavaScript —y con un merge, la regla de precedencia quedaria
     * escrita en dos sitios—.
     */
    grades: db.prepare(`
      SELECT
        a.id   AS assessment_id,
        u.id   AS student_id,
        COALESCE(mg.final_grade, d.final_grade, t.answer_grade) AS grade,
        CASE
          WHEN mg.id IS NOT NULL THEN (mg.published_at IS NOT NULL)
          WHEN d.id  IS NOT NULL THEN (d.outcome IS NOT NULL AND d.final_grade IS NOT NULL)
          WHEN t.id  IS NOT NULL THEN (a.status = 'closed')
          ELSE 0
        END AS published,
        CASE
          WHEN mg.id IS NOT NULL THEN 'manual'
          WHEN d.id  IS NOT NULL THEN 'defense'
          WHEN t.id  IS NOT NULL THEN 'quiz'
          ELSE NULL
        END AS source
      FROM assessments a
      JOIN course_groups g ON g.course_id = a.course_id
      JOIN enrollments e ON e.course_group_id = g.id AND e.status = 'active'
      JOIN users u ON u.id = e.student_id
      LEFT JOIN manual_gradings mg ON mg.assessment_id = a.id AND mg.student_id = u.id
      LEFT JOIN attempts t ON t.assessment_id = a.id AND t.student_id = u.id
                          AND t.status IN ('submitted','auto_submitted','provisional')
      LEFT JOIN defenses d ON d.attempt_id = t.id
      WHERE a.course_id = @course_id
        AND a.kind <> 'diagnostic'
        AND a.status <> 'archived'
        AND (@group_id IS NULL OR e.course_group_id = @group_id)
        AND (@group_id IS NULL OR a.course_group_id IS NULL OR a.course_group_id = @group_id)
      GROUP BY a.id, u.id
    `),

    course: db.prepare(`
      SELECT c.*, t.name AS term_name
      FROM courses c
      LEFT JOIN terms t ON t.id = c.term_id
      WHERE c.id = ?
    `),

    groups: db.prepare(
      "SELECT id, name FROM course_groups WHERE course_id = ? ORDER BY name"
    ),

    /**
     * Historial de cambios de una nota, desde `audit_log`.
     *
     * Es lo que sostiene una reclamacion: quien cambio que, cuando y desde
     * donde. No se guarda aparte porque duplicar el registro es duplicar el
     * riesgo de que las dos copias no coincidan.
     */
    history: db.prepare(`
      SELECT l.id, l.action, l.old_value, l.new_value, l.occurred_at,
             u.full_name AS actor_name
      FROM audit_log l
      LEFT JOIN users u ON u.id = l.actor_id
      WHERE (l.entity_type = 'manual_grading' AND l.entity_id IN (
               SELECT id FROM manual_gradings WHERE assessment_id = @assessment_id
                 AND (@student_id IS NULL OR student_id = @student_id)))
         OR (l.entity_type = 'attempt' AND l.entity_id IN (
               SELECT id FROM attempts WHERE assessment_id = @assessment_id
                 AND (@student_id IS NULL OR student_id = @student_id)))
      ORDER BY l.occurred_at DESC, l.id DESC
      LIMIT 200
    `),

    /**
     * Peso TOTAL configurado en cada curso del estudiante.
     *
     * Hace falta aparte porque la consulta de abajo trae solo lo publicado, y
     * con eso el "porcentaje cursado" saldria siempre 100 %: el estudiante
     * creeria haber terminado el curso a mitad de semestre. Ver PLAN.md §15,
     * H-048.
     */
    totalWeightByCourse: db.prepare(`
      SELECT c.id AS course_id, COALESCE(SUM(a.weight_in_course), 0) AS total_weight
      FROM courses c
      JOIN course_groups g ON g.course_id = c.id
      JOIN enrollments e ON e.course_group_id = g.id AND e.student_id = @student_id
                        AND e.status = 'active'
      LEFT JOIN assessments a ON a.course_id = c.id
                             AND a.kind <> 'diagnostic'
                             AND a.status <> 'archived'
                             AND (a.course_group_id IS NULL OR a.course_group_id = e.course_group_id)
      GROUP BY c.id
    `),

    /** Notas publicadas de un estudiante, para su propia vista. */
    forStudent: db.prepare(`
      SELECT a.id AS assessment_id, a.title, a.kind, a.weight_in_course AS weight,
             c.id AS course_id, c.name AS course_name, c.grade_scale_max, c.passing_grade,
             COALESCE(mg.final_grade, d.final_grade, t.answer_grade) AS grade,
             mg.feedback, mg.formula_snapshot,
             CASE
               WHEN mg.id IS NOT NULL THEN (mg.published_at IS NOT NULL)
               WHEN d.id  IS NOT NULL THEN (d.outcome IS NOT NULL AND d.final_grade IS NOT NULL)
               WHEN t.id  IS NOT NULL THEN (a.status = 'closed')
               ELSE 0
             END AS published
      FROM assessments a
      JOIN courses c ON c.id = a.course_id
      JOIN course_groups g ON g.course_id = c.id
      JOIN enrollments e ON e.course_group_id = g.id AND e.student_id = @student_id
                        AND e.status = 'active'
      LEFT JOIN manual_gradings mg ON mg.assessment_id = a.id AND mg.student_id = @student_id
      LEFT JOIN attempts t ON t.assessment_id = a.id AND t.student_id = @student_id
                          AND t.status IN ('submitted','auto_submitted','provisional')
      LEFT JOIN defenses d ON d.attempt_id = t.id
      WHERE a.kind <> 'diagnostic'
        AND a.status <> 'archived'
        AND (a.course_group_id IS NULL OR a.course_group_id = e.course_group_id)
      GROUP BY a.id
      ORDER BY c.name, a.created_at
    `)
  };

  return {
    findCourse: (id) => stmts.course.get(id) || null,
    listGroups: (courseId) => stmts.groups.all(courseId),

    listAssessments: (courseId, groupId = null) =>
      stmts.assessments.all({ course_id: courseId, group_id: groupId }),

    listStudents: (courseId, groupId = null) =>
      stmts.students.all({ course_id: courseId, group_id: groupId }),

    /** studentId -> Map(assessmentId -> {grade, published, source}) */
    gradesByStudent(courseId, groupId = null) {
      const map = new Map();

      for (const row of stmts.grades.all({ course_id: courseId, group_id: groupId })) {
        /**
         * Sin `source` no hay entrega: el LEFT JOIN devuelve fila igual.
         *
         * Si se dejara pasar, la celda existiria con `published = false` y el
         * libro mostraria "calificada, sin publicar" a quien sencillamente no
         * presento. Son dos cosas distintas: la primera es de la docente, la
         * segunda del estudiante, y confundirlas hace buscar a la persona
         * equivocada. Ver PLAN.md §15, H-049.
         */
        if (!row.source) continue;

        if (!map.has(row.student_id)) map.set(row.student_id, new Map());
        map.get(row.student_id).set(row.assessment_id, {
          grade: row.grade,
          published: Boolean(row.published),
          source: row.source
        });
      }

      return map;
    },

    history: (assessmentId, studentId = null) =>
      stmts.history.all({ assessment_id: assessmentId, student_id: studentId }),

    listForStudent: (studentId) => stmts.forStudent.all({ student_id: studentId }),

    /** courseId -> peso total configurado. Ver la nota de `totalWeightByCourse`. */
    totalWeightByCourse(studentId) {
      const map = new Map();
      for (const row of stmts.totalWeightByCourse.all({ student_id: studentId })) {
        map.set(row.course_id, row.total_weight);
      }
      return map;
    }
  };
}

module.exports = { createGradebookRepo };
