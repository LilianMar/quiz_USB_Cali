"use strict";

function createEnrollmentRepo(db) {
  const stmts = {
    insert: db.prepare(`
      INSERT INTO enrollments (course_group_id, student_id, status)
      VALUES (@course_group_id, @student_id, 'active')
      ON CONFLICT (course_group_id, student_id)
      DO UPDATE SET status = 'active', enrolled_at = datetime('now')
    `),
    byId: db.prepare("SELECT * FROM enrollments WHERE id = ?"),
    byGroupAndStudent: db.prepare(
      "SELECT * FROM enrollments WHERE course_group_id = ? AND student_id = ?"
    ),
    setStatus: db.prepare("UPDATE enrollments SET status = ? WHERE id = ?"),
    countActive: db.prepare(
      "SELECT COUNT(*) AS n FROM enrollments WHERE course_group_id = ? AND status = 'active'"
    ),
    remove: db.prepare("DELETE FROM enrollments WHERE id = ?"),

    /**
     * Intentos del estudiante en cualquier evaluacion de la materia a la que
     * pertenece este grupo.
     *
     * Borrar la matricula NO borra los intentos: `attempts` apunta al usuario y
     * a la evaluacion, no a la matricula. Por eso la guarda mira aqui: sin ella
     * quedaria un estudiante con notas en una materia donde ya no figura
     * matriculado, y el libro de calificaciones no cuadraria. Cuando hay
     * registro, lo correcto es RETIRAR (que lo conserva), no eliminar.
     */
    countAttemptsInCourseOfGroup: db.prepare(`
      SELECT COUNT(*) AS n
      FROM attempts a
      JOIN assessments s ON s.id = a.assessment_id
      JOIN course_groups g ON g.course_id = s.course_id
      WHERE g.id = ? AND a.student_id = ?
    `),

    /**
     * Estudiantes activos de una materia, opcionalmente acotados a un grupo.
     *
     * DISTINCT porque alguien puede figurar en dos grupos de la misma materia
     * —un traslado mal cerrado, por ejemplo— y sin el se le crearia dos veces
     * la ficha de calificacion.
     */
    activeStudents: db.prepare(`
      SELECT DISTINCT u.id, u.full_name, u.email
      FROM enrollments e
      JOIN course_groups g ON g.id = e.course_group_id
      JOIN users u ON u.id = e.student_id
      WHERE g.course_id = @course_id
        AND e.status = 'active'
        AND (@group_id IS NULL OR e.course_group_id = @group_id)
      ORDER BY u.full_name
    `),

    /** Materias en las que esta matriculado un estudiante. */
    listForStudent: db.prepare(`
      SELECT e.id AS enrollment_id, e.status AS enrollment_status, e.enrolled_at,
             g.id AS group_id, g.name AS group_name,
             c.id AS course_id, c.name AS course_name, c.code AS course_code,
             c.grade_scale_max, c.passing_grade,
             t.code AS term_code, t.name AS term_name,
             u.full_name AS teacher_name
      FROM enrollments e
      JOIN course_groups g ON g.id = e.course_group_id
      JOIN courses c ON c.id = g.course_id
      JOIN terms t ON t.id = c.term_id
      JOIN users u ON u.id = c.teacher_id
      WHERE e.student_id = ? AND e.status = 'active' AND c.archived_at IS NULL
      ORDER BY t.starts_on DESC, c.name COLLATE NOCASE
    `),

    /**
     * Comprueba si un estudiante pertenece a una materia.
     * Base de la guarda de autorizacion del lado del estudiante.
     */
    isEnrolledInCourse: db.prepare(`
      SELECT 1 AS ok
      FROM enrollments e
      JOIN course_groups g ON g.id = e.course_group_id
      WHERE e.student_id = ? AND g.course_id = ? AND e.status = 'active'
      LIMIT 1
    `),

    isEnrolledInGroup: db.prepare(`
      SELECT 1 AS ok FROM enrollments
      WHERE student_id = ? AND course_group_id = ? AND status = 'active'
      LIMIT 1
    `)
  };

  return {
    enroll(groupId, studentId) {
      stmts.insert.run({ course_group_id: groupId, student_id: studentId });
      return stmts.byGroupAndStudent.get(groupId, studentId);
    },
    findById: (id) => stmts.byId.get(id) || null,
    find: (groupId, studentId) => stmts.byGroupAndStudent.get(groupId, studentId) || null,
    countActive: (groupId) => stmts.countActive.get(groupId).n,
    withdraw(id) {
      stmts.setStatus.run("withdrawn", id);
      return stmts.byId.get(id);
    },
    reactivate(id) {
      stmts.setStatus.run("active", id);
      return stmts.byId.get(id);
    },
    remove: (id) => stmts.remove.run(id).changes > 0,
    countAttemptsInCourseOfGroup: (groupId, studentId) =>
      stmts.countAttemptsInCourseOfGroup.get(groupId, studentId).n,
    listForStudent: (studentId) => stmts.listForStudent.all(studentId),

    /**
     * Estudiantes matriculados y activos en una materia (Fase 3).
     *
     * Con `groupId` se acota a ese grupo; sin el, toma toda la materia. Es lo
     * que decide para quien se crea ficha de calificacion, asi que la
     * diferencia importa: una evaluacion de un grupo no puede generar fichas
     * para los estudiantes de otro.
     */
    listActiveStudents: (courseId, groupId = null) =>
      stmts.activeStudents.all({ course_id: courseId, group_id: groupId }),
    isEnrolledInCourse: (studentId, courseId) =>
      Boolean(stmts.isEnrolledInCourse.get(studentId, courseId)),
    isEnrolledInGroup: (studentId, groupId) =>
      Boolean(stmts.isEnrolledInGroup.get(studentId, groupId))
  };
}

module.exports = { createEnrollmentRepo };
