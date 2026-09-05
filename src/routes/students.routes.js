"use strict";

const express = require("express");
const { validate } = require("../middleware/validate");
const { requireStaff, requireAuth } = require("../middleware/auth");
const {
  addStudentSchema,
  importCsvSchema,
  joinSchema,
  idParam
} = require("../schemas/core.schema");
const { notFound, forbidden } = require("../lib/httpError");
const { ROLES } = require("../config/constants");

function createStudentRoutes({
  userRepo,
  courseRepo,
  enrollmentRepo,
  rosterService,
  accountService,
  auditRepo,
  guards,
  attemptRepo
}) {
  const router = express.Router();
  const ownedGroup = guards.requireGroupAccess({ ownerOnly: true });

  /* ================= Lado del estudiante ================= */

  /** Materias en las que esta matriculado quien consulta. */
  router.get("/my/courses", requireAuth, (req, res, next) => {
    try {
      if (req.session.role !== ROLES.STUDENT) return res.json([]);

      const rows = enrollmentRepo.listForStudent(req.session.userId).map((r) => ({
        enrollmentId: r.enrollment_id,
        courseId: r.course_id,
        courseName: r.course_name,
        courseCode: r.course_code,
        groupId: r.group_id,
        groupName: r.group_name,
        termCode: r.term_code,
        termName: r.term_name,
        teacherName: r.teacher_name,
        gradeScaleMax: r.grade_scale_max,
        passingGrade: r.passing_grade,
        enrolledAt: r.enrolled_at
      }));

      res.json(rows);
    } catch (error) {
      next(error);
    }
  });

  /** XP y nivel acumulado del estudiante (calculado sobre respuestas correctas). */
  router.get("/my/stats", requireAuth, (req, res, next) => {
    try {
      if (req.session.role !== ROLES.STUDENT) return res.json({ xp: 0, level: 1, levelProgress: 0, streak: 0 });
      const stats = attemptRepo.getStudentStats(req.session.userId);
      res.json(stats);
    } catch (error) {
      next(error);
    }
  });

  /** Matricula en un grupo adicional con codigo. */
  router.post("/my/enrollments", requireAuth, validate({ body: joinSchema }), (req, res, next) => {
    try {
      if (req.session.role !== ROLES.STUDENT) {
        throw forbidden("Solo los estudiantes pueden matricularse.");
      }

      const { group } = accountService.joinWithCode({
        studentId: req.session.userId,
        enrollCode: req.body.enrollCode,
        ipHash: req.ipHash
      });

      res.status(201).json({
        ok: true,
        course: { id: group.course_id, name: group.course_name, group: group.name }
      });
    } catch (error) {
      next(error);
    }
  });

  /* ================= Lado docente ================= */

  router.post(
    "/groups/:groupId/students",
    ownedGroup,
    validate({ body: addStudentSchema }),
    async (req, res, next) => {
      try {
        const result = await rosterService.addStudent({
          groupId: req.group.id,
          email: req.body.email,
          fullName: req.body.fullName,
          documentId: req.body.documentId,
          actorId: req.session.userId,
          actorRole: req.session.role,
          ipHash: req.ipHash
        });

        res.status(201).json({
          ok: true,
          created: result.created,
          student: {
            id: result.user.id,
            email: result.user.email,
            fullName: result.user.full_name
          },
          // Solo se devuelve al crear: despues ya no es recuperable.
          temporaryPassword: result.temporaryPassword
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/groups/:groupId/students/import",
    ownedGroup,
    validate({ body: importCsvSchema }),
    async (req, res, next) => {
      try {
        const report = await rosterService.importFromCsv({
          csvText: req.body.csv,
          groupId: req.group.id,
          actorId: req.session.userId,
          actorRole: req.session.role,
          ipHash: req.ipHash
        });

        res.json({ ok: true, report });
      } catch (error) {
        next(error);
      }
    }
  );

  /** Genera un codigo de restablecimiento para entregar en clase. */
  router.post(
    "/students/:id/password-reset",
    requireStaff(),
    validate({ params: idParam() }),
    (req, res, next) => {
      try {
        const student = userRepo.findById(req.params.id);
        if (!student) throw notFound("Estudiante no encontrado.");

        // Guarda de pertenencia: debe estar en algun grupo de este docente.
        const shared = enrollmentRepo
          .listForStudent(student.id)
          .some((row) => {
            const group = courseRepo.findGroupWithCourse(row.group_id);
            return group && group.teacher_id === req.session.userId;
          });

        if (!shared) throw notFound("Estudiante no encontrado.");

        const { token } = accountService.issuePasswordReset({
          studentId: student.id,
          actorId: req.session.userId,
          actorRole: req.session.role,
          ipHash: req.ipHash
        });

        res.json({
          ok: true,
          student: { id: student.id, fullName: student.full_name, email: student.email },
          token,
          expiresInHours: 24,
          instructions:
            "Entrega este codigo al estudiante en persona. Sirve una sola vez y caduca en 24 horas."
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

module.exports = { createStudentRoutes };
