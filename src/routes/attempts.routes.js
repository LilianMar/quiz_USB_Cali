"use strict";

const express = require("express");
const { validate } = require("../middleware/validate");
const { requireAuth } = require("../middleware/auth");
const { answerSchema, heartbeatSchema } = require("../schemas/assessment.schema");
const { notFound, forbidden, conflict } = require("../lib/httpError");
const { ROLES } = require("../config/constants");
const declaration = require("../services/assessment/declaration");
const seb = require("../services/assessment/seb");

/**
 * Presentacion de evaluaciones por parte del estudiante.
 *
 * CONTRATO DE SEGURIDAD DE ESTE ARCHIVO
 *
 *   - Ninguna respuesta incluye `correct_key`, `is_correct` ni `explanation`
 *     antes de que la evaluacion lo permita (hallazgo C1).
 *   - El cuerpo del envio NO participa en el calculo de la nota: el servicio
 *     relee items y respuestas de la base (hallazgo C2). De hecho, /submit no
 *     acepta ningun campo.
 *   - El reloj, el orden y el limite de intentos los decide el servidor.
 */
function createAttemptRoutes({ attemptService, attemptRepo, assessmentRepo, userRepo, config }) {
  const router = express.Router();

  function studentOnly(req, _res, next) {
    if (!req.session || !req.session.userId) return next(forbidden("Debes iniciar sesion."));
    if (req.session.role !== ROLES.STUDENT) {
      return next(forbidden("Solo los estudiantes presentan evaluaciones."));
    }
    next();
  }

  /** Resuelve :attemptId y comprueba que sea del estudiante autenticado. */
  function ownAttempt(req, _res, next) {
    const attempt = attemptRepo.findById(Number(req.params.attemptId));
    if (!attempt || attempt.student_id !== req.session.userId) {
      // 404 y no 403: confirmar que el intento existe ya seria filtrar informacion.
      return next(notFound("Intento no encontrado."));
    }

    const assessment = assessmentRepo.findWithCourse(attempt.assessment_id);
    if (!assessment) return next(notFound("Intento no encontrado."));

    req.attempt = attempt;
    req.assessment = assessment;
    next();
  }

  /* ---------------- Listado ---------------- */

  router.get("/my/assessments", requireAuth, studentOnly, (req, res, next) => {
    try {
      const rows = assessmentRepo.listForStudent(req.session.userId).map((a) => ({
        id: a.id,
        title: a.title,
        courseName: a.course_name,
        courseCode: a.course_code,
        groupName: a.group_name,
        status: a.status,
        kind: a.kind,
        durationMinutes: a.duration_minutes,
        opensAt: a.opens_at,
        closesAt: a.closes_at,
        maxAttempts: a.max_attempts,
        attemptCount: a.attempt_count,
        openAttemptId: a.open_attempt_id,
        showFeedback: a.show_feedback,
        gradeScaleMax: a.grade_scale_max,
        // La nota solo viaja si la evaluacion ya permite verla.
        lastGrade:
          a.show_feedback === "never" ||
          (a.show_feedback === "after_close" && a.status !== "closed")
            ? null
            : a.last_grade,
        // ID del último intento terminado; null si no hay ninguno o si el
        // feedback está desactivado (no tiene sentido abrir la vista).
        lastAttemptId:
          a.show_feedback !== "never" && a.last_attempt_id
            ? a.last_attempt_id
            : null,
        available: attemptService.assessmentIsOpen(a)
      }));

      res.json(rows);
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- Puerta de entrada (Fase 2D) ---------------- */

  /**
   * Que hace falta antes de poder empezar.
   *
   * El cliente pregunta primero, muestra lo que corresponda —la declaracion, o
   * el aviso de que hace falta Safe Exam Browser— y solo entonces intenta
   * iniciar. Sin esto, el estudiante descubriria el requisito con un error en
   * la cara justo cuando empieza el examen.
   */
  router.get(
    "/assessments/:assessmentId/requisitos",
    requireAuth,
    studentOnly,
    (req, res, next) => {
      try {
        const assessment = assessmentRepo.findWithCourse(Number(req.params.assessmentId));
        if (!assessment) throw notFound("Evaluacion no encontrada.");

        const sebStatus = assessment.require_seb
          ? seb.verifyRequest({
              headers: req.headers,
              absoluteUrl: seb.absoluteUrlFor(req, config.appOrigin),
              configKey: assessment.seb_config_key
            })
          : null;

        res.json({
          declaration: assessment.require_declaration
            ? {
                intro: declaration.DECLARATION_INTRO,
                points: declaration.DECLARATION_POINTS,
                hash: declaration.DECLARATION_HASH
              }
            : null,
          seb: assessment.require_seb ? { required: true, status: sebStatus } : { required: false },
          watermarkMode: assessment.watermark_mode
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Inicio y reanudacion ---------------- */

  router.post("/assessments/:assessmentId/attempts", requireAuth, studentOnly, (req, res, next) => {
    try {
      const student = userRepo.findById(req.session.userId);
      const assessmentId = Number(req.params.assessmentId);

      // La verificacion de SEB se hace en la RUTA porque necesita la peticion
      // entera: la URL absoluta forma parte del hash que envia el navegador.
      const target = assessmentRepo.findWithCourse(assessmentId);
      const sebStatus =
        target && target.require_seb
          ? seb.verifyRequest({
              headers: req.headers,
              absoluteUrl: seb.absoluteUrlFor(req, config.appOrigin),
              configKey: target.seb_config_key
            })
          : null;

      const { attempt, resumed } = attemptService.startOrResume({
        assessmentId,
        student,
        ipHash: req.ipHash,
        userAgent: req.get("user-agent"),
        deviceHash: req.get("x-device-hash") || null,
        sessionId: req.sessionID,
        declarationHash: req.body ? req.body.declarationHash : null,
        sebStatus
      });

      const assessment = assessmentRepo.findWithCourse(attempt.assessment_id);

      if (attempt.status !== "in_progress") {
        return res.json({
          finished: true,
          result: attemptService.buildResult(attempt, assessment)
        });
      }

      res.status(resumed ? 200 : 201).json({
        resumed,
        attempt: attemptService.describeAttempt(attempt, assessment)
      });
    } catch (error) {
      next(error);
    }
  });

  /** Estado actual del intento y la pregunta que toca. */
  router.get("/attempts/:attemptId", requireAuth, studentOnly, ownAttempt, (req, res, next) => {
    try {
      if (req.attempt.status !== "in_progress") {
        return res.json({
          finished: true,
          result: attemptService.buildResult(req.attempt, req.assessment)
        });
      }

      if (attemptService.isExpired(req.attempt)) {
        const closed = attemptService.finalizeAttempt(req.attempt.id, "auto_submitted", "timeout");
        return res.json({
          finished: true,
          result: attemptService.buildResult(closed, req.assessment)
        });
      }

      res.json({ attempt: attemptService.describeAttempt(req.attempt, req.assessment) });
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- Respuesta ---------------- */

  router.post(
    "/attempts/:attemptId/answers",
    requireAuth,
    studentOnly,
    ownAttempt,
    validate({ body: answerSchema }),
    (req, res, next) => {
      try {
        attemptService.saveAnswer({
          attempt: req.attempt,
          assessment: req.assessment,
          questionId: req.body.questionId,
          answerKey: req.body.answerKey ?? null,
          numericAnswer: req.body.numericAnswer ?? null
        });

        const feedback = attemptService.buildImmediateFeedback({
          attempt: req.attempt,
          assessment: req.assessment,
          questionId: req.body.questionId
        });

        const updated = attemptRepo.findById(req.attempt.id);
        res.json({
          ok: true,
          feedback,
          attempt: attemptService.describeAttempt(updated, req.assessment)
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Envio ---------------- */

  /**
   * Cierra y califica.
   *
   * Fijate en que NO hay `validate({ body })`: este endpoint ignora por completo
   * el cuerpo de la peticion. Enviar `{ correctAnswers: 15 }` no tiene ningun
   * efecto, que es exactamente el ataque que antes daba 5.0.
   */
  router.post(
    "/attempts/:attemptId/submit",
    requireAuth,
    studentOnly,
    ownAttempt,
    (req, res, next) => {
      try {
        if (req.attempt.status !== "in_progress") {
          return res.json({
            finished: true,
            result: attemptService.buildResult(req.attempt, req.assessment)
          });
        }

        const finalized = attemptService.finalizeAttempt(req.attempt.id, "submitted", "normal");

        res.json({
          finished: true,
          result: attemptService.buildResult(finalized, req.assessment)
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Telemetria ---------------- */

  router.post(
    "/attempts/:attemptId/heartbeat",
    requireAuth,
    studentOnly,
    ownAttempt,
    validate({ body: heartbeatSchema }),
    (req, res, next) => {
      try {
        const outcome = attemptService.processHeartbeat({
          attempt: req.attempt,
          assessment: req.assessment,
          seq: req.body.seq,
          clientTime: req.body.clientTime,
          events: req.body.events,
          sessionId: req.sessionID
        });

        res.json(outcome);
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Resultado ---------------- */

  router.get(
    "/attempts/:attemptId/result",
    requireAuth,
    studentOnly,
    ownAttempt,
    (req, res, next) => {
      try {
        if (req.attempt.status === "in_progress") {
          throw conflict("El intento todavia esta en curso.");
        }
        res.json(attemptService.buildResult(req.attempt, req.assessment));
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

module.exports = { createAttemptRoutes };
