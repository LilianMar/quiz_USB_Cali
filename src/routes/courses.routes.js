"use strict";

const express = require("express");
const { validate } = require("../middleware/validate");
const { requireStaff } = require("../middleware/auth");
const {
  termSchema,
  courseSchema,
  courseUpdateSchema,
  groupSchema,
  idParam
} = require("../schemas/core.schema");
const { readableCode } = require("../lib/crypto");
const { badRequest, conflict, notFound } = require("../lib/httpError");

/**
 * Periodos, materias y grupos. Todo bajo el rol docente.
 *
 * Cada ruta con :courseId o :groupId pasa por una guarda de rbac.js que verifica
 * la PERTENENCIA del recurso, no solo el rol. Ver el comentario de ese archivo.
 */
function createCourseRoutes({ courseRepo, userRepo, enrollmentRepo, auditRepo, guards }) {
  const router = express.Router();
  const { requireCourseOwner, requireGroupAccess } = guards;

  const ownedGroup = requireGroupAccess({ ownerOnly: true });

  /** Genera un codigo de matricula que no colisione con otro existente. */
  function uniqueEnrollCode() {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const code = readableCode(8);
      if (!courseRepo.findGroupByCode(code)) return code;
    }
    throw new Error("No se pudo generar un codigo de matricula unico.");
  }

  const shapeCourse = (c) => ({
    id: c.id,
    code: c.code,
    name: c.name,
    description: c.description,
    termId: c.term_id,
    termCode: c.term_code,
    termName: c.term_name,
    gradeScaleMin: c.grade_scale_min,
    gradeScaleMax: c.grade_scale_max,
    passingGrade: c.passing_grade,
    archivedAt: c.archived_at,
    groupCount: c.group_count,
    studentCount: c.student_count
  });

  const shapeGroup = (g) => ({
    id: g.id,
    name: g.name,
    enrollCode: g.enroll_code,
    enrollOpen: Boolean(g.enroll_open),
    maxStudents: g.max_students,
    studentCount: g.student_count,
    createdAt: g.created_at
  });

  /* ---------------- Periodos ---------------- */

  router.get("/terms", requireStaff(), (req, res, next) => {
    try {
      res.json(courseRepo.listTerms());
    } catch (error) {
      next(error);
    }
  });

  router.post("/terms", requireStaff(), validate({ body: termSchema }), (req, res, next) => {
    try {
      if (courseRepo.findTermByCode(req.body.code)) {
        throw conflict(`Ya existe un periodo con el codigo "${req.body.code}".`);
      }

      const term = courseRepo.createTerm(req.body);
      auditRepo.recordFromRequest(req, {
        action: "term.created",
        entityType: "term",
        entityId: term.id,
        newValue: { code: term.code, name: term.name }
      });

      res.status(201).json(term);
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- Materias ---------------- */

  router.get("/courses", requireStaff(), (req, res, next) => {
    try {
      const includeArchived = req.query.includeArchived === "true";
      const courses = courseRepo.listCoursesForTeacher(req.session.userId, { includeArchived });
      res.json(courses.map(shapeCourse));
    } catch (error) {
      next(error);
    }
  });

  router.post("/courses", requireStaff(), validate({ body: courseSchema }), (req, res, next) => {
    try {
      const term = courseRepo.findTermById(req.body.termId);
      if (!term) throw badRequest("El periodo indicado no existe.");

      const course = courseRepo.createCourse({ ...req.body, teacherId: req.session.userId });

      auditRepo.recordFromRequest(req, {
        action: "course.created",
        entityType: "course",
        entityId: course.id,
        newValue: { code: course.code, name: course.name, termId: course.term_id }
      });

      res.status(201).json(shapeCourse(course));
    } catch (error) {
      if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
        return next(conflict("Ya tienes una materia con ese codigo en ese periodo."));
      }
      next(error);
    }
  });

  router.get("/courses/:courseId", requireCourseOwner, (req, res, next) => {
    try {
      const groups = courseRepo.listGroups(req.course.id);
      res.json({ ...shapeCourse(req.course), groups: groups.map(shapeGroup) });
    } catch (error) {
      next(error);
    }
  });

  router.put(
    "/courses/:courseId",
    requireCourseOwner,
    validate({ body: courseUpdateSchema }),
    (req, res, next) => {
      try {
        const before = { ...req.course };
        const updated = courseRepo.updateCourse(req.course.id, req.body);

        auditRepo.recordFromRequest(req, {
          action: "course.updated",
          entityType: "course",
          entityId: updated.id,
          oldValue: { name: before.name, code: before.code, passingGrade: before.passing_grade },
          newValue: { name: updated.name, code: updated.code, passingGrade: updated.passing_grade }
        });

        res.json(shapeCourse(updated));
      } catch (error) {
        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
          return next(conflict("Ya tienes una materia con ese codigo en ese periodo."));
        }
        next(error);
      }
    }
  );

  router.post("/courses/:courseId/archive", requireCourseOwner, (req, res, next) => {
    try {
      const course = courseRepo.archiveCourse(req.course.id);
      auditRepo.recordFromRequest(req, {
        action: "course.archived",
        entityType: "course",
        entityId: course.id
      });
      res.json(shapeCourse(course));
    } catch (error) {
      next(error);
    }
  });

  router.post("/courses/:courseId/restore", requireCourseOwner, (req, res, next) => {
    try {
      const course = courseRepo.restoreCourse(req.course.id);
      auditRepo.recordFromRequest(req, {
        action: "course.restored",
        entityType: "course",
        entityId: course.id
      });
      res.json(shapeCourse(course));
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- Grupos ---------------- */

  router.get("/courses/:courseId/groups", requireCourseOwner, (req, res, next) => {
    try {
      res.json(courseRepo.listGroups(req.course.id).map(shapeGroup));
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/courses/:courseId/groups",
    requireCourseOwner,
    validate({ body: groupSchema }),
    (req, res, next) => {
      try {
        const group = courseRepo.createGroup({
          courseId: req.course.id,
          name: req.body.name,
          enrollCode: uniqueEnrollCode(),
          enrollOpen: req.body.enrollOpen,
          maxStudents: req.body.maxStudents ?? null
        });

        auditRepo.recordFromRequest(req, {
          action: "group.created",
          entityType: "course_group",
          entityId: group.id,
          newValue: { name: group.name, courseId: req.course.id }
        });

        res.status(201).json(shapeGroup({ ...group, student_count: 0 }));
      } catch (error) {
        next(error);
      }
    }
  );

  router.put("/groups/:groupId", ownedGroup, validate({ body: groupSchema }), (req, res, next) => {
    try {
      const before = { ...req.group };
      const updated = courseRepo.updateGroup(req.group.id, {
        name: req.body.name,
        enrollOpen: req.body.enrollOpen,
        maxStudents: req.body.maxStudents ?? null
      });

      auditRepo.recordFromRequest(req, {
        action: "group.updated",
        entityType: "course_group",
        entityId: updated.id,
        oldValue: { name: before.name, enrollOpen: Boolean(before.enroll_open) },
        newValue: { name: updated.name, enrollOpen: Boolean(updated.enroll_open) }
      });

      res.json(shapeGroup(updated));
    } catch (error) {
      next(error);
    }
  });

  router.post("/groups/:groupId/regenerate-code", ownedGroup, (req, res, next) => {
    try {
      const updated = courseRepo.regenerateEnrollCode(req.group.id, uniqueEnrollCode());

      auditRepo.recordFromRequest(req, {
        action: "group.code_regenerated",
        entityType: "course_group",
        entityId: updated.id
      });

      res.json(shapeGroup(updated));
    } catch (error) {
      next(error);
    }
  });

  /**
   * Elimina un grupo con sus matriculas.
   *
   * Mismo criterio que el borrado de un banco de preguntas: lo que bloquea no
   * es tener contenido, sino tener REGISTRO ACADEMICO. Antes se rechazaba con
   * solo haber un estudiante matriculado, lo que obligaba a retirarlos uno a
   * uno para deshacer un grupo creado por error.
   *
   * Ahora se cuenta lo unico irrecuperable: los intentos ya presentados. Las
   * evaluaciones del grupo caen en CASCADE, asi que si hubiera intentos se
   * perderian las notas; en ese caso se rechaza y se explica que el camino es
   * archivar la materia, no borrar el grupo.
   */
  router.delete("/groups/:groupId", ownedGroup, (req, res, next) => {
    try {
      const attempts = courseRepo.countGroupAttempts(req.group.id);
      if (attempts > 0) {
        throw conflict(
          `No se puede eliminar: el grupo tiene ${attempts} intento(s) de evaluacion ya ` +
            "presentados. Borrarlo destruiria esas notas. Archiva la materia si quieres " +
            "sacarla de la vista sin perder el registro."
        );
      }

      const students = enrollmentRepo.countActive(req.group.id);
      const assessments = courseRepo.countGroupAssessments(req.group.id);

      courseRepo.deleteGroup(req.group.id);
      auditRepo.recordFromRequest(req, {
        action: "group.deleted",
        entityType: "course_group",
        entityId: req.group.id,
        oldValue: { name: req.group.name, students, assessments }
      });

      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- Estudiantes del grupo ---------------- */

  router.get("/groups/:groupId/students", ownedGroup, (req, res, next) => {
    try {
      const students = userRepo.listByGroup(req.group.id).map((s) => ({
        id: s.id,
        email: s.email,
        fullName: s.full_name,
        documentId: s.document_id,
        status: s.status,
        isLegacy: Boolean(s.is_legacy),
        lastLoginAt: s.last_login_at,
        enrollmentId: s.enrollment_id,
        enrollmentStatus: s.enrollment_status,
        enrolledAt: s.enrolled_at
      }));

      res.json({
        group: {
          id: req.group.id,
          name: req.group.name,
          enrollCode: req.group.enroll_code,
          enrollOpen: Boolean(req.group.enroll_open),
          courseName: req.group.course_name,
          courseId: req.group.course_id
        },
        students
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/enrollments/:id/withdraw",
    requireStaff(),
    validate({ params: idParam() }),
    (req, res, next) => {
      try {
        const enrollment = enrollmentRepo.findById(req.params.id);
        if (!enrollment) throw notFound("Matricula no encontrada.");

        // Guarda de pertenencia: la matricula debe estar en un grupo de este docente.
        const group = courseRepo.findGroupWithCourse(enrollment.course_group_id);
        if (!group || group.teacher_id !== req.session.userId) {
          throw notFound("Matricula no encontrada.");
        }

        const updated = enrollmentRepo.withdraw(enrollment.id);

        auditRepo.recordFromRequest(req, {
          action: "enrollment.withdrawn",
          entityType: "enrollment",
          entityId: updated.id,
          oldValue: { status: enrollment.status },
          newValue: { status: updated.status, studentId: updated.student_id }
        });

        res.json({ ok: true, enrollment: updated });
      } catch (error) {
        next(error);
      }
    }
  );

  /**
   * Elimina la matricula de un estudiante en un grupo.
   *
   * Convive con "retirar" y NO lo sustituye, porque resuelven casos distintos:
   *
   *   - RETIRAR marca la matricula como 'withdrawn' y conserva todo. Es lo
   *     correcto cuando el estudiante presento algo: sus notas siguen siendo
   *     parte del registro de la materia.
   *   - ELIMINAR borra la fila. Solo tiene sentido para deshacer una matricula
   *     equivocada: alguien que entro con el codigo del grupo que no era.
   *
   * De ahi la guarda: si el estudiante tiene intentos en la materia se rechaza
   * y se indica que use "Retirar". El borrado no arrastraria esos intentos
   * —apuntan al usuario, no a la matricula— y quedaria una nota huerfana en el
   * libro de calificaciones, que es peor que no borrar nada.
   *
   * La cuenta del estudiante no se toca: puede estar en otras materias.
   */
  router.delete(
    "/enrollments/:id",
    requireStaff(),
    validate({ params: idParam() }),
    (req, res, next) => {
      try {
        const enrollment = enrollmentRepo.findById(req.params.id);
        if (!enrollment) throw notFound("Matricula no encontrada.");

        const group = courseRepo.findGroupWithCourse(enrollment.course_group_id);
        if (!group || group.teacher_id !== req.session.userId) {
          throw notFound("Matricula no encontrada.");
        }

        const attempts = enrollmentRepo.countAttemptsInCourseOfGroup(
          enrollment.course_group_id,
          enrollment.student_id
        );
        if (attempts > 0) {
          throw conflict(
            `No se puede eliminar: el estudiante tiene ${attempts} intento(s) presentados en ` +
              'esta materia. Usa "Retirar" para sacarlo del grupo conservando sus notas.'
          );
        }

        enrollmentRepo.remove(enrollment.id);

        auditRepo.recordFromRequest(req, {
          action: "enrollment.deleted",
          entityType: "enrollment",
          entityId: enrollment.id,
          oldValue: {
            studentId: enrollment.student_id,
            groupId: enrollment.course_group_id,
            status: enrollment.status
          }
        });

        res.json({ ok: true });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/enrollments/:id/reactivate",
    requireStaff(),
    validate({ params: idParam() }),
    (req, res, next) => {
      try {
        const enrollment = enrollmentRepo.findById(req.params.id);
        if (!enrollment) throw notFound("Matricula no encontrada.");

        const group = courseRepo.findGroupWithCourse(enrollment.course_group_id);
        if (!group || group.teacher_id !== req.session.userId) {
          throw notFound("Matricula no encontrada.");
        }

        const updated = enrollmentRepo.reactivate(enrollment.id);

        auditRepo.recordFromRequest(req, {
          action: "enrollment.reactivated",
          entityType: "enrollment",
          entityId: updated.id,
          newValue: { status: updated.status, studentId: updated.student_id }
        });

        res.json({ ok: true, enrollment: updated });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

module.exports = { createCourseRoutes };
