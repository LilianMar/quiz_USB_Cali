"use strict";

const express = require("express");
const { validate } = require("../middleware/validate");
const { requireStaff } = require("../middleware/auth");
const { idSchema } = require("../schemas/legacy.schema");
const { toCsv } = require("../lib/csvSafe");
const { badRequest, notFound } = require("../lib/httpError");

/**
 * Consulta de los resultados del quiz anterior.
 *
 * Lo que queda aqui es SOLO LECTURA y exige sesion docente. Los 26 resultados
 * historicos siguen consultables y exportables; lo que ya no existe es la forma
 * de crear nuevos.
 *
 * ESCRITURA RETIRADA (ver PLAN.md §15, H-029). Estos tres endpoints existian
 * sin autenticacion y se dieron de baja junto con el cliente que los usaba:
 *
 *   POST /api/submit           aceptaba la nota calculada por el navegador (C2)
 *   POST /api/register-arrival creaba una identidad con solo escribir un nombre
 *   POST /api/check-approval   consultaba ese registro sin credencial alguna
 *
 * No se corrigieron: se reemplazaron. El motor de intentos de la Fase 2 califica
 * en el servidor y verifica matricula, asi que mantener viva una segunda via de
 * entrada —mas debil y sin identidad— solo servia para saltarse la primera.
 *
 * Las tablas legacy_results y legacy_approvals NO se tocan: son el historico de
 * 2026-05 a 2026-06 y alimentan la reconciliacion de /docente/historico.
 */
function createLegacyRoutes({ legacyRepo, auditRepo }) {
  const router = express.Router();

  /* ---------------- Consulta docente ---------------- */

  router.get("/results", requireStaff(), (req, res, next) => {
    try {
      res.json(
        legacyRepo.listResults().map((r) => ({
          id: r.id,
          submittedAt: r.submitted_at,
          name: r.student_name,
          totalQuestions: r.total_questions,
          correctAnswers: r.correct_answers,
          grade: r.grade,
          violations: r.violations,
          events: r.events.map((e) => ({
            type: e.type,
            timestamp: e.occurred_at,
            elapsedSeconds: e.elapsed_seconds
          }))
        }))
      );
    } catch (error) {
      next(error);
    }
  });

  router.get("/results.csv", requireStaff(), (req, res, next) => {
    try {
      const header = ["fecha", "nombre", "correctas", "total", "nota_sobre_5", "cambios_de_foco"];
      const rows = legacyRepo
        .listResults()
        .map((r) => [
          r.submitted_at,
          r.student_name,
          r.correct_answers,
          r.total_questions,
          r.grade,
          r.violations
        ]);

      auditRepo.recordFromRequest(req, {
        action: "legacy.results_exported",
        entityType: "legacy_result",
        newValue: { rows: rows.length }
      });

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="resultados_quiz.csv"');
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(toCsv(header, rows));
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- Lista de llegada (historico) ---------------- */

  router.get("/pending-students", requireStaff(), (req, res, next) => {
    try {
      res.json(
        legacyRepo.listApprovals().map((a) => ({
          id: a.id,
          name: a.student_name,
          status: a.status,
          registeredAt: a.registered_at,
          approvedAt: a.approved_at,
          declinedAt: a.declined_at
        }))
      );
    } catch (error) {
      next(error);
    }
  });

  function decide(status) {
    return (req, res, next) => {
      try {
        const before = legacyRepo.findApprovalById(req.body.id);
        if (!before) throw notFound("Estudiante no encontrado.");
        if (before.status === status) {
          throw badRequest(`El estudiante ya estaba en estado "${status}".`);
        }

        const after = legacyRepo.setApprovalStatus(req.body.id, status);

        auditRepo.recordFromRequest(req, {
          action: `legacy.student_${status}`,
          entityType: "legacy_approval",
          entityId: after.id,
          oldValue: { status: before.status },
          newValue: { status: after.status, name: after.student_name }
        });

        res.json({ ok: true, student: { id: after.id, name: after.student_name, status: after.status } });
      } catch (error) {
        next(error);
      }
    };
  }

  router.post("/approve-student", requireStaff(), validate({ body: idSchema }), decide("approved"));
  router.post("/decline-student", requireStaff(), validate({ body: idSchema }), decide("declined"));

  return router;
}

module.exports = { createLegacyRoutes };
