"use strict";

const express = require("express");
const { validate } = require("../middleware/validate");
const { requireStaff } = require("../middleware/auth");
const { reconcileSchema } = require("../schemas/core.schema");
const { notFound, badRequest } = require("../lib/httpError");
const { ROLES } = require("../config/constants");

/**
 * Reconciliacion de los resultados heredados (PLAN.md §15, H-007).
 *
 * La Fase 0 importo los 26 registros del quiz anterior tal cual, sin inventar
 * identidades: 13 de ellos nombran a un grupo de estudiantes, no a una persona.
 * Aqui la docente los asocia a cuentas reales, una por una, o los marca como
 * no asignables.
 *
 * Se hace ahora y no antes porque hasta la Fase 1 no existian cuentas a las que
 * asociarlos.
 *
 * El SQL vive en `legacy.repo.js` y no aqui. Era el unico archivo de rutas del
 * proyecto que preparaba sus propias consultas —una excepcion heredada de la
 * Fase 1— y romper la regla en un sitio la vuelve una sugerencia en todos.
 */
function createReconciliationRoutes({ legacyRepo, userRepo, courseRepo, auditRepo }) {
  const router = express.Router();

  /** Misma heuristica que el script de migracion, para senalar los dudosos. */
  function looksLikeGroup(name) {
    const normalized = name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase();
    return /,/.test(name) || /\sy\s/.test(normalized) || normalized.trim().split(/\s+/).length > 5;
  }

  router.get("/legacy/results", requireStaff(), (req, res, next) => {
    try {
      const rows = legacyRepo.listForReconciliation().map((r) => ({
        id: r.id,
        submittedAt: r.submitted_at,
        studentName: r.student_name,
        looksLikeGroup: looksLikeGroup(r.student_name),
        totalQuestions: r.total_questions,
        correctAnswers: r.correct_answers,
        grade: r.grade,
        violations: r.violations,
        reconciledUserId: r.reconciled_user_id,
        reconciledName: r.reconciled_name,
        reconciledEmail: r.reconciled_email,
        courseGroupId: r.course_group_id,
        groupName: r.group_name,
        courseName: r.course_name,
        reconciledAt: r.reconciled_at
      }));

      res.json({ stats: legacyRepo.reconciliationStats(), results: rows });
    } catch (error) {
      next(error);
    }
  });

  /** Busca candidatos para asociar, por nombre o correo. */
  router.get("/legacy/candidates", requireStaff(), (req, res, next) => {
    try {
      const query = String(req.query.q || "").trim();
      if (query.length < 2) return res.json([]);

      res.json(
        userRepo.searchStudents(query, 15).map((u) => ({
          id: u.id,
          fullName: u.full_name,
          email: u.email
        }))
      );
    } catch (error) {
      next(error);
    }
  });

  /**
   * Asocia un resultado a un estudiante, o lo marca como no asignable
   * (studentId = null), que es el caso de los registros de grupo.
   */
  router.post(
    "/legacy/reconcile",
    requireStaff(),
    validate({ body: reconcileSchema }),
    (req, res, next) => {
      try {
        const result = legacyRepo.findResultById(req.body.resultId);
        if (!result) throw notFound("Resultado no encontrado.");

        if (req.body.studentId !== null) {
          const student = userRepo.findById(req.body.studentId);
          if (!student || student.role !== ROLES.STUDENT) {
            throw badRequest("El estudiante indicado no existe.");
          }
        }

        if (req.body.groupId) {
          const group = courseRepo.findGroupWithCourse(req.body.groupId);
          if (!group) throw badRequest("El grupo indicado no existe.");
          if (group.teacher_id !== req.session.userId) {
            throw notFound("Grupo no encontrado.");
          }
        }

        legacyRepo.assignResult({
          id: result.id,
          user_id: req.body.studentId,
          group_id: req.body.groupId ?? null,
          actor_id: req.session.userId
        });

        auditRepo.recordFromRequest(req, {
          action: req.body.studentId ? "legacy.reconciled" : "legacy.marked_unassignable",
          entityType: "legacy_result",
          entityId: result.id,
          oldValue: { studentName: result.student_name, userId: result.reconciled_user_id },
          newValue: { userId: req.body.studentId, groupId: req.body.groupId ?? null }
        });

        res.json({ ok: true, result: legacyRepo.findResultById(result.id) });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/legacy/reconcile/:id/clear", requireStaff(), (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const result = legacyRepo.findResultById(id);
      if (!result) throw notFound("Resultado no encontrado.");

      legacyRepo.clearResult(id);

      auditRepo.recordFromRequest(req, {
        action: "legacy.reconciliation_cleared",
        entityType: "legacy_result",
        entityId: id,
        oldValue: { userId: result.reconciled_user_id }
      });

      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = { createReconciliationRoutes };
