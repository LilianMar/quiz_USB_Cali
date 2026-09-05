"use strict";

/**
 * Periodos, materias y grupos.
 *
 * Nota de autorizacion: las consultas de lectura reciben teacherId y filtran
 * POR SQL, no en el cliente. Es lo que impide que cambiar un id en la URL
 * devuelva la materia de otro docente (IDOR).
 */
function createCourseRepo(db) {
  const stmts = {
    /* --- Periodos --- */
    insertTerm: db.prepare(`
      INSERT INTO terms (code, name, starts_on, ends_on, is_active)
      VALUES (@code, @name, @starts_on, @ends_on, @is_active)
    `),
    termById: db.prepare("SELECT * FROM terms WHERE id = ?"),
    termByCode: db.prepare("SELECT * FROM terms WHERE code = ?"),
    listTerms: db.prepare("SELECT * FROM terms ORDER BY starts_on DESC"),
    updateTerm: db.prepare(`
      UPDATE terms SET name = @name, starts_on = @starts_on, ends_on = @ends_on,
                       is_active = @is_active
      WHERE id = @id
    `),

    /* --- Materias --- */
    insertCourse: db.prepare(`
      INSERT INTO courses (term_id, teacher_id, code, name, description,
                           grade_scale_min, grade_scale_max, passing_grade)
      VALUES (@term_id, @teacher_id, @code, @name, @description,
              @grade_scale_min, @grade_scale_max, @passing_grade)
    `),
    courseById: db.prepare("SELECT * FROM courses WHERE id = ?"),
    courseByIdForTeacher: db.prepare(
      "SELECT * FROM courses WHERE id = ? AND teacher_id = ?"
    ),
    listCoursesForTeacher: db.prepare(`
      SELECT c.*, t.code AS term_code, t.name AS term_name,
             (SELECT COUNT(*) FROM course_groups g WHERE g.course_id = c.id) AS group_count,
             (SELECT COUNT(*) FROM enrollments e
                JOIN course_groups g ON g.id = e.course_group_id
               WHERE g.course_id = c.id AND e.status = 'active') AS student_count
      FROM courses c
      JOIN terms t ON t.id = c.term_id
      WHERE c.teacher_id = @teacher_id
        AND (@include_archived = 1 OR c.archived_at IS NULL)
      ORDER BY t.starts_on DESC, c.name COLLATE NOCASE
    `),
    updateCourse: db.prepare(`
      UPDATE courses SET name = @name, code = @code, description = @description,
                         grade_scale_min = @grade_scale_min,
                         grade_scale_max = @grade_scale_max,
                         passing_grade = @passing_grade
      WHERE id = @id
    `),
    archiveCourse: db.prepare(
      "UPDATE courses SET archived_at = datetime('now') WHERE id = ?"
    ),
    restoreCourse: db.prepare("UPDATE courses SET archived_at = NULL WHERE id = ?"),

    /* --- Grupos --- */
    insertGroup: db.prepare(`
      INSERT INTO course_groups (course_id, name, enroll_code, enroll_open, max_students)
      VALUES (@course_id, @name, @enroll_code, @enroll_open, @max_students)
    `),
    groupById: db.prepare("SELECT * FROM course_groups WHERE id = ?"),
    groupByCode: db.prepare("SELECT * FROM course_groups WHERE enroll_code = ?"),
    listGroups: db.prepare(`
      SELECT g.*,
             (SELECT COUNT(*) FROM enrollments e
               WHERE e.course_group_id = g.id AND e.status = 'active') AS student_count
      FROM course_groups g
      WHERE g.course_id = ?
      ORDER BY g.name COLLATE NOCASE
    `),
    updateGroup: db.prepare(`
      UPDATE course_groups SET name = @name, enroll_open = @enroll_open,
                               max_students = @max_students
      WHERE id = @id
    `),
    regenerateCode: db.prepare("UPDATE course_groups SET enroll_code = ? WHERE id = ?"),
    deleteGroup: db.prepare("DELETE FROM course_groups WHERE id = ?"),

    /**
     * Intentos ya presentados en las evaluaciones propias de este grupo.
     *
     * Es la guarda del borrado. `assessments.course_group_id` cae en CASCADE,
     * asi que borrar el grupo se lleva por delante sus evaluaciones y, con
     * ellas, los intentos y las notas. Contarlos antes es lo que evita que un
     * clic destruya el registro academico del semestre.
     */
    countGroupAttempts: db.prepare(`
      SELECT COUNT(*) AS n
      FROM attempts a
      JOIN assessments s ON s.id = a.assessment_id
      WHERE s.course_group_id = ?
    `),

    /** Evaluaciones propias del grupo (las que desapareceran con el). */
    countGroupAssessments: db.prepare(
      "SELECT COUNT(*) AS n FROM assessments WHERE course_group_id = ?"
    ),

    /**
     * Grupo con su materia y docente. Es la consulta que usa la guarda de
     * autorizacion: resuelve el grupo y su dueno en un solo paso.
     */
    groupWithCourse: db.prepare(`
      SELECT g.*, c.id AS course_id, c.name AS course_name, c.code AS course_code,
             c.teacher_id, c.archived_at AS course_archived_at,
             c.grade_scale_max, c.passing_grade,
             t.code AS term_code
      FROM course_groups g
      JOIN courses c ON c.id = g.course_id
      JOIN terms t ON t.id = c.term_id
      WHERE g.id = ?
    `),

    groupWithCourseByCode: db.prepare(`
      SELECT g.*, c.id AS course_id, c.name AS course_name, c.code AS course_code,
             c.archived_at AS course_archived_at, t.code AS term_code, t.is_active AS term_active
      FROM course_groups g
      JOIN courses c ON c.id = g.course_id
      JOIN terms t ON t.id = c.term_id
      WHERE g.enroll_code = ?
    `)
  };

  return {
    /* --- Periodos --- */
    createTerm({ code, name, startsOn, endsOn, isActive = true }) {
      const info = stmts.insertTerm.run({
        code,
        name,
        starts_on: startsOn,
        ends_on: endsOn,
        is_active: isActive ? 1 : 0
      });
      return stmts.termById.get(info.lastInsertRowid);
    },
    findTermById: (id) => stmts.termById.get(id) || null,
    findTermByCode: (code) => stmts.termByCode.get(code) || null,
    listTerms: () => stmts.listTerms.all(),
    updateTerm(id, { name, startsOn, endsOn, isActive }) {
      stmts.updateTerm.run({
        id,
        name,
        starts_on: startsOn,
        ends_on: endsOn,
        is_active: isActive ? 1 : 0
      });
      return stmts.termById.get(id);
    },

    /* --- Materias --- */
    createCourse({
      termId,
      teacherId,
      code,
      name,
      description = null,
      gradeScaleMin = 0,
      gradeScaleMax = 5,
      passingGrade = 3
    }) {
      const info = stmts.insertCourse.run({
        term_id: termId,
        teacher_id: teacherId,
        code,
        name,
        description,
        grade_scale_min: gradeScaleMin,
        grade_scale_max: gradeScaleMax,
        passing_grade: passingGrade
      });
      return stmts.courseById.get(info.lastInsertRowid);
    },
    findCourseById: (id) => stmts.courseById.get(id) || null,
    findCourseForTeacher: (id, teacherId) => stmts.courseByIdForTeacher.get(id, teacherId) || null,
    listCoursesForTeacher: (teacherId, { includeArchived = false } = {}) =>
      stmts.listCoursesForTeacher.all({
        teacher_id: teacherId,
        include_archived: includeArchived ? 1 : 0
      }),
    updateCourse(id, { name, code, description, gradeScaleMin, gradeScaleMax, passingGrade }) {
      stmts.updateCourse.run({
        id,
        name,
        code,
        description,
        grade_scale_min: gradeScaleMin,
        grade_scale_max: gradeScaleMax,
        passing_grade: passingGrade
      });
      return stmts.courseById.get(id);
    },
    archiveCourse(id) {
      stmts.archiveCourse.run(id);
      return stmts.courseById.get(id);
    },
    restoreCourse(id) {
      stmts.restoreCourse.run(id);
      return stmts.courseById.get(id);
    },

    /* --- Grupos --- */
    createGroup({ courseId, name, enrollCode, enrollOpen = true, maxStudents = null }) {
      const info = stmts.insertGroup.run({
        course_id: courseId,
        name,
        enroll_code: enrollCode,
        enroll_open: enrollOpen ? 1 : 0,
        max_students: maxStudents
      });
      return stmts.groupById.get(info.lastInsertRowid);
    },
    findGroupById: (id) => stmts.groupById.get(id) || null,
    findGroupByCode: (code) => stmts.groupByCode.get(code) || null,
    findGroupWithCourse: (id) => stmts.groupWithCourse.get(id) || null,
    findGroupWithCourseByCode: (code) => stmts.groupWithCourseByCode.get(code) || null,
    listGroups: (courseId) => stmts.listGroups.all(courseId),
    updateGroup(id, { name, enrollOpen, maxStudents }) {
      stmts.updateGroup.run({
        id,
        name,
        enroll_open: enrollOpen ? 1 : 0,
        max_students: maxStudents
      });
      return stmts.groupById.get(id);
    },
    regenerateEnrollCode(id, code) {
      stmts.regenerateCode.run(code, id);
      return stmts.groupById.get(id);
    },
    deleteGroup: (id) => stmts.deleteGroup.run(id).changes > 0,
    countGroupAttempts: (groupId) => stmts.countGroupAttempts.get(groupId).n,
    countGroupAssessments: (groupId) => stmts.countGroupAssessments.get(groupId).n
  };
}

module.exports = { createCourseRepo };
