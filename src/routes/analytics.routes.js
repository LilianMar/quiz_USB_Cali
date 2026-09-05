"use strict";

const express = require("express");
const { requireStaff } = require("../middleware/auth");
const { notFound, badRequest } = require("../lib/httpError");
const {
  analyzeAttempt,
  buildGroupStats,
  suppressGroupWideSignals,
  summarize
} = require("../services/analytics/anomalies");
const { findSuspiciousPairs } = require("../services/analytics/similarity");
const { compareAssessments } = require("../services/analytics/contrast");

/**
 * Analitica de deteccion (Fase 2C).
 *
 * Todo lo que devuelven estas rutas es material de REVISION, no un veredicto.
 * La interfaz debe presentarlo como "a quien conviene sustentar", nunca como
 * "quien hizo trampa". Ver EVALUACION_ANTITRAMPAS.md §7.4 y §9.3.2.
 */
function createAnalyticsRoutes({ analyticsRepo, assessmentRepo, auditRepo }) {
  const router = express.Router();

  /** Guarda de pertenencia: la evaluacion tiene que ser de esta docente. */
  function ownedAssessment(req, _res, next) {
    const assessment = assessmentRepo.findWithCourse(Number(req.params.assessmentId));
    if (!assessment || assessment.teacher_id !== req.session.userId) {
      return next(notFound("Evaluacion no encontrada."));
    }
    req.assessment = assessment;
    next();
  }

  /* ---------------- Panel de anomalías ---------------- */

  router.get(
    "/assessments/:assessmentId/analytics",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const answers = analyticsRepo.listAnswers(req.assessment.id);
        const attempts = analyticsRepo.listAttempts(req.assessment.id);
        const eventsByAttempt = analyticsRepo.eventsByAttempt(req.assessment.id);
        const answersByAttempt = analyticsRepo.answersByAttempt(req.assessment.id);

        const groupStats = buildGroupStats(answers);

        const analyzed = attempts
          .filter((a) => ["submitted", "auto_submitted", "provisional"].includes(a.status))
          .map((attempt) => {
            const analysis = analyzeAttempt({
              attempt: { ...attempt, maxViolations: req.assessment.max_violations },
              answers: answersByAttempt.get(attempt.id) || [],
              events: eventsByAttempt.get(attempt.id) || [],
              groupStats
            });

            return {
              attemptId: attempt.id,
              studentId: attempt.studentId,
              studentName: attempt.studentName,
              grade: attempt.answerGrade,
              violations: attempt.violations,
              ...analysis
            };
          });

        // Si una señal afecta a casi todo el grupo deja de ser individual: es
        // un problema de calibración del umbral para este examen. Marcar a los
        // 40 estudiantes en rojo es igual de útil que no marcar a ninguno.
        const { analyses: reviewed, groupWide } = suppressGroupWideSignals(analyzed);
        reviewed.sort((a, b) => b.score - a.score);

        // Pares con errores idénticos: con ítems parametrizados casi nunca hay,
        // y eso es exactamente lo que se espera.
        const meta = Object.fromEntries(
          attempts.map((a) => [
            a.id,
            {
              attemptId: a.id,
              studentName: a.studentName,
              deviceHash: a.deviceHash,
              ipHash: a.ipHash
            }
          ])
        );

        const pairs = findSuspiciousPairs(answersByAttempt, meta);

        auditRepo.recordFromRequest(req, {
          action: "analytics.viewed",
          entityType: "assessment",
          entityId: req.assessment.id,
          newValue: { attempts: reviewed.length, flagged: reviewed.filter((r) => r.score > 0).length }
        });

        res.json({
          assessment: {
            id: req.assessment.id,
            title: req.assessment.title,
            status: req.assessment.status,
            maxViolations: req.assessment.max_violations
          },
          // Señales que afectan a casi todo el grupo: contexto, no acusación.
          groupWide,
          summary: {
            attempts: reviewed.length,
            withSignals: reviewed.filter((r) => r.score > 0).length,
            high: reviewed.filter((r) => r.level === "alta").length,
            latency: summarize(answers.map((a) => a.latencyMs))
          },
          attempts: reviewed,
          pairs,
          // Recordatorio explícito en la propia respuesta de la API: quien
          // consuma este endpoint no debe tratarlo como una acusación.
          disclaimer:
            "Estos indicadores señalan a quién conviene sustentar. No son prueba " +
            "de fraude y no deben usarse para sancionar sin verificación."
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Reporte por ítem ---------------- */

  router.get(
    "/assessments/:assessmentId/item-stats",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const items = analyticsRepo.itemStats(req.assessment.id);
        const answers = analyticsRepo.listAnswers(req.assessment.id);

        const latencyByQuestion = new Map();
        for (const answer of answers) {
          if (!latencyByQuestion.has(answer.questionId)) {
            latencyByQuestion.set(answer.questionId, []);
          }
          latencyByQuestion.get(answer.questionId).push(answer.latencyMs);
        }

        // Agregado por tema: es lo que sirve para replanear la clase.
        const byTopic = new Map();
        for (const item of items) {
          const topic = item.topic || "Sin tema";
          if (!byTopic.has(topic)) byTopic.set(topic, { topic, answered: 0, correct: 0 });
          const entry = byTopic.get(topic);
          entry.answered += item.answered;
          entry.correct += item.correct;
        }

        res.json({
          items: items.map((item) => ({
            ...item,
            accuracy: item.accuracy === null ? null : Math.round(item.accuracy * 100),
            latency: summarize(latencyByQuestion.get(item.questionId) || [])
          })),
          byTopic: [...byTopic.values()]
            .map((t) => ({
              ...t,
              accuracy: t.answered > 0 ? Math.round((t.correct / t.answered) * 100) : null
            }))
            .sort((a, b) => (a.accuracy ?? 100) - (b.accuracy ?? 100))
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Contraste entre evaluaciones ---------------- */

  router.get(
    "/assessments/:assessmentId/contrast/:otherId",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const other = assessmentRepo.findWithCourse(Number(req.params.otherId));
        if (!other || other.teacher_id !== req.session.userId) {
          throw notFound("Evaluacion de comparacion no encontrada.");
        }
        if (other.course_id !== req.assessment.course_id) {
          throw badRequest("Solo se pueden comparar evaluaciones de la misma materia.");
        }
        if (other.id === req.assessment.id) {
          throw badRequest("Elige dos evaluaciones distintas.");
        }

        const rows = analyticsRepo.gradesForContrast(req.assessment.id, other.id);
        const result = compareAssessments(rows);

        res.json({
          a: { id: req.assessment.id, title: req.assessment.title },
          b: { id: other.id, title: other.title },
          ...result,
          disclaimer:
            "Una brecha grande indica a quién conviene sustentar en clase, no que " +
            "haya copiado."
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

module.exports = { createAnalyticsRoutes };
