"use strict";

const express = require("express");
const { validate } = require("../middleware/validate");
const { requireStaff } = require("../middleware/auth");
const {
  assessmentSchema,
  assessmentContentSchema,
  statusSchema
} = require("../schemas/assessment.schema");
const { notFound, badRequest, conflict } = require("../lib/httpError");
const seb = require("../services/assessment/seb");
const watermark = require("../services/assessment/watermark");
const { toCsv } = require("../lib/csvSafe");
const { interpretEvents, summarize } = require("../lib/proctorEvents");

/**
 * Evaluaciones: creacion, contenido, publicacion y monitoreo en vivo.
 */
function createAssessmentRoutes({
  assessmentRepo,
  questionRepo,
  attemptRepo,
  courseRepo,
  auditRepo,
  attemptService,
  guards,
  config
}) {
  const router = express.Router();
  const { requireCourseOwner } = guards;

  /** Guarda de pertenencia para :assessmentId. */
  function ownedAssessment(req, _res, next) {
    const assessment = assessmentRepo.findWithCourse(Number(req.params.assessmentId));
    if (!assessment || assessment.teacher_id !== req.session.userId) {
      return next(notFound("Evaluacion no encontrada."));
    }
    req.assessment = assessment;
    next();
  }

  const shape = (a) => ({
    id: a.id,
    courseId: a.course_id,
    courseGroupId: a.course_group_id,
    groupName: a.group_name,
    kind: a.kind,
    title: a.title,
    instructions: a.instructions,
    status: a.status,
    durationMinutes: a.duration_minutes,
    opensAt: a.opens_at,
    closesAt: a.closes_at,
    maxAttempts: a.max_attempts,
    shuffleQuestions: a.shuffle_questions,
    shuffleOptions: a.shuffle_options,
    oneItemAtATime: a.one_item_at_a_time,
    allowBack: a.allow_back,
    showFeedback: a.show_feedback,
    maxViolations: a.max_violations,
    rubricId: a.rubric_id,
    answerWeight: a.answer_weight,
    procedureWeight: a.procedure_weight,
    missingProcedurePolicy: a.missing_procedure_policy,
    requireSeb: a.require_seb,
    // La Config Key NUNCA sale por la API: quien la tenga puede fabricar la
    // cabecera y presentarse con un navegador normal. Solo se informa si hay.
    hasSebConfigKey: Boolean(a.seb_config_key),
    requireDeclaration: a.require_declaration,
    watermarkMode: a.watermark_mode,
    canaryCount: a.canary_count,
    requiresDefense: a.requires_defense,
    defensePolicy: a.defense_policy,
    defenseSamplePct: a.defense_sample_pct,
    weightInCourse: a.weight_in_course,
    submittedCount: a.submitted_count
  });

  /* ---------------- CRUD ---------------- */

  router.get("/courses/:courseId/assessments", requireCourseOwner, (req, res, next) => {
    try {
      res.json(assessmentRepo.listForCourse(req.course.id).map(shape));
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/courses/:courseId/assessments",
    requireCourseOwner,
    validate({ body: assessmentSchema }),
    (req, res, next) => {
      try {
        if (req.body.courseGroupId) {
          const group = courseRepo.findGroupWithCourse(req.body.courseGroupId);
          if (!group || group.course_id !== req.course.id) {
            throw badRequest("El grupo indicado no pertenece a esta materia.");
          }
        }

        const assessment = assessmentRepo.create({
          ...req.body,
          courseId: req.course.id,
          createdBy: req.session.userId,
          instructions: req.body.instructions || null,
          opensAt: req.body.opensAt || null,
          closesAt: req.body.closesAt || null,
          // Si se exige SEB, la Config Key se genera aqui. Pedirsela a la
          // docente terminaria en claves cortas y adivinables, y una Config Key
          // adivinable convierte la verificacion en decoracion.
          sebConfigKey: req.body.requireSeb ? seb.generateConfigKey() : null
        });

        auditRepo.recordFromRequest(req, {
          action: "assessment.created",
          entityType: "assessment",
          entityId: assessment.id,
          newValue: { title: assessment.title, courseId: req.course.id }
        });

        res.status(201).json(shape(assessment));
      } catch (error) {
        next(error);
      }
    }
  );

  router.get("/assessments/:assessmentId", requireStaff(), ownedAssessment, (req, res, next) => {
    try {
      res.json({
        ...shape(req.assessment),
        questions: assessmentRepo.listQuestions(req.assessment.id).map((q) => ({
          questionId: q.question_id,
          position: q.position,
          points: q.points,
          defaultPoints: q.default_points,
          type: q.type,
          stem: q.stem,
          difficulty: q.difficulty,
          topic: q.topic
        })),
        rules: assessmentRepo.listRules(req.assessment.id).map((r) => ({
          id: r.id,
          bankId: r.bank_id,
          bankName: r.bank_name,
          difficulty: r.difficulty,
          topic: r.topic,
          count: r.count,
          available: questionRepo.countByRule({
            bankId: r.bank_id,
            difficulty: r.difficulty,
            topic: r.topic
          })
        }))
      });
    } catch (error) {
      next(error);
    }
  });

  router.put(
    "/assessments/:assessmentId",
    requireStaff(),
    ownedAssessment,
    validate({ body: assessmentSchema }),
    (req, res, next) => {
      try {
        if (req.assessment.status === "open") {
          throw conflict(
            "No se puede modificar una evaluacion abierta. Cierrala primero: hay intentos en curso " +
              "que dependen de esta configuracion."
          );
        }

        const updated = assessmentRepo.update(req.assessment.id, {
          ...req.body,
          instructions: req.body.instructions || null,
          opensAt: req.body.opensAt || null,
          closesAt: req.body.closesAt || null
        });

        // Activar SEB en una evaluacion que ya existia la dejaria sin Config
        // Key, y sin clave la verificacion falla SIEMPRE: el grupo entero se
        // quedaria fuera del examen sin manera de entrar.
        if (updated.require_seb && !updated.seb_config_key) {
          assessmentRepo.setSebConfigKey(updated.id, seb.generateConfigKey());
        }

        auditRepo.recordFromRequest(req, {
          action: "assessment.updated",
          entityType: "assessment",
          entityId: updated.id,
          oldValue: { title: req.assessment.title, showFeedback: req.assessment.show_feedback },
          newValue: { title: updated.title, showFeedback: updated.show_feedback }
        });

        res.json(shape(updated));
      } catch (error) {
        next(error);
      }
    }
  );

  router.delete("/assessments/:assessmentId", requireStaff(), ownedAssessment, (req, res, next) => {
    try {
      if (req.assessment.status === "open") {
        throw conflict("Cierra la evaluación antes de eliminarla: hay intentos en curso.");
      }
      if (req.assessment.submitted_count > 0) {
        throw conflict(
          `No se puede eliminar: hay ${req.assessment.submitted_count} intento(s) registrado(s). ` +
            "Archívala en su lugar para conservar el historial."
        );
      }
      assessmentRepo.remove(req.assessment.id);
      auditRepo.recordFromRequest(req, {
        action: "assessment.deleted",
        entityType: "assessment",
        entityId: req.assessment.id,
        oldValue: { title: req.assessment.title }
      });
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- Entorno y disuasion (Fase 2D) ---------------- */

  /**
   * Descarga el archivo de configuracion de Safe Exam Browser.
   *
   * OJO CON EL FLUJO. Este archivo NO contiene la Config Key: SEB la DERIVA del
   * contenido completo de la configuracion. Es decir, la clave que el servidor
   * espera tiene que ser la que muestre el configurador de SEB despues de abrir
   * este archivo, no una que inventemos aqui.
   *
   * Por eso la respuesta incluye instrucciones. Sin ellas, lo esperable es
   * distribuir el .seb, activar la exigencia, y descubrir en pleno examen que
   * ningun estudiante puede entrar.
   */
  router.get(
    "/assessments/:assessmentId/seb-config",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const startUrl = `${config.APP_URL.replace(/\/$/, "")}/evaluacion?evaluacion=${req.assessment.id}`;

        const xml = seb.buildSebConfig({
          startUrl,
          title: req.assessment.title
        });

        auditRepo.recordFromRequest(req, {
          action: "assessment.seb_config_downloaded",
          entityType: "assessment",
          entityId: req.assessment.id
        });

        res.setHeader("Content-Type", "application/xml; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="evaluacion-${req.assessment.id}.seb"`
        );
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.send(xml);
      } catch (error) {
        next(error);
      }
    }
  );

  /** Rota la Config Key. Invalida los .seb ya distribuidos: se avisa. */
  router.post(
    "/assessments/:assessmentId/seb-key",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        if (req.assessment.status === "open") {
          throw conflict(
            "No se puede cambiar la clave con la evaluacion abierta: dejaria fuera " +
              "a quien ya esta presentando."
          );
        }

        assessmentRepo.setSebConfigKey(req.assessment.id, seb.generateConfigKey());

        auditRepo.recordFromRequest(req, {
          action: "assessment.seb_key_rotated",
          entityType: "assessment",
          entityId: req.assessment.id
        });

        res.json({
          ok: true,
          warning:
            "Los archivos .seb que ya repartiste dejaron de servir. Vuelve a " +
            "descargarlo y distribuirlo."
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /**
   * Coincidencias de canario.
   *
   * Se devuelven con su probabilidad de ocurrir por azar. Una coincidencia
   * suelta con cuatro opciones tiene una probabilidad de 1/4: no es un
   * hallazgo, es ruido. Lo que importa es el par que se repite.
   */
  router.get(
    "/assessments/:assessmentId/canarios",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const hits = attemptRepo.listCanaryHits(req.assessment.id);

        res.json({
          enabled: req.assessment.canary_count > 0,
          hits: hits.map((h) => ({
            attemptId: h.attempt_id,
            questionId: h.question_id,
            matchedStudent: h.matched_student_name,
            matchedAttemptId: h.matched_attempt_id,
            chance: h.chance,
            at: h.created_at
          })),
          disclaimer:
            "Una coincidencia aislada puede ser azar: con cuatro opciones ocurre " +
            "una de cada cuatro veces. Solo el patron repetido significa algo."
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /**
   * Identifica de que intento salio un texto filtrado.
   *
   * La docente pega lo que le llego —de un chat, de un grupo— y el servidor
   * busca la marca invisible. Solo funciona con texto copiado tal cual: una
   * FOTO de la pantalla no conserva la marca, y reescribir la pregunta a mano
   * tampoco.
   */
  router.post(
    "/assessments/:assessmentId/identificar-fuga",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const text = typeof req.body.text === "string" ? req.body.text : "";
        if (text.length < 10) throw badRequest("Pega el texto que quieres identificar.");

        const attempts = attemptRepo.listForAssessment(req.assessment.id).map((a) => ({
          id: a.id,
          watermarkSeed: a.watermark_seed,
          studentName: a.full_name
        }));

        const result = watermark.identify(text, attempts);

        auditRepo.recordFromRequest(req, {
          action: "assessment.leak_identified",
          entityType: "assessment",
          entityId: req.assessment.id,
          newValue: { matches: result.matches.length }
        });

        res.json({
          ...result,
          disclaimer:
            "La marca dice de que sesion salio el texto, no quien lo compartio. " +
            "Un equipo prestado o una pantalla fotografiada por otro producen el " +
            "mismo resultado."
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Contenido ---------------- */

  router.put(
    "/assessments/:assessmentId/content",
    requireStaff(),
    ownedAssessment,
    validate({ body: assessmentContentSchema }),
    (req, res, next) => {
      try {
        if (req.assessment.status === "open") {
          throw conflict("No se puede cambiar el contenido de una evaluacion abierta.");
        }

        // Toda pregunta y todo banco deben pertenecer a esta materia: sin esta
        // comprobacion se podria armar un examen con preguntas de otro docente.
        for (const entry of req.body.questions) {
          const owner = questionRepo.findQuestionOwner(entry.questionId);
          if (!owner || owner.course_id !== req.assessment.course_id) {
            throw badRequest(`La pregunta ${entry.questionId} no pertenece a esta materia.`);
          }
        }

        for (const rule of req.body.rules) {
          const owner = questionRepo.findBankOwner(rule.bankId);
          if (!owner || owner.course_id !== req.assessment.course_id) {
            throw badRequest(`El banco ${rule.bankId} no pertenece a esta materia.`);
          }

          const available = questionRepo.countByRule({
            bankId: rule.bankId,
            difficulty: rule.difficulty ?? null,
            topic: rule.topic ?? null
          });
          if (available < rule.count) {
            const filtro = [
              rule.difficulty ? `dificultad ${rule.difficulty}` : null,
              rule.topic ? `tema "${rule.topic}"` : null
            ]
              .filter(Boolean)
              .join(", ");
            throw badRequest(
              `La regla de ${filtro || "cualquier pregunta"} pide ${rule.count} pero el banco solo tiene ${available}.`
            );
          }
        }

        assessmentRepo.setQuestions(req.assessment.id, req.body.questions);
        assessmentRepo.setRules(req.assessment.id, req.body.rules);

        auditRepo.recordFromRequest(req, {
          action: "assessment.content_updated",
          entityType: "assessment",
          entityId: req.assessment.id,
          newValue: { questions: req.body.questions.length, rules: req.body.rules.length }
        });

        res.json({ ok: true });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Publicacion ---------------- */

  router.post(
    "/assessments/:assessmentId/status",
    requireStaff(),
    ownedAssessment,
    validate({ body: statusSchema }),
    (req, res, next) => {
      try {
        const { status } = req.body;

        if (status === "open") {
          const questions = assessmentRepo.listQuestions(req.assessment.id);
          const rules = assessmentRepo.listRules(req.assessment.id);

          if (questions.length === 0 && rules.length === 0) {
            throw badRequest("No se puede abrir una evaluacion sin preguntas.");
          }
          if (!req.assessment.duration_minutes) {
            throw badRequest("Define la duracion antes de abrir la evaluacion.");
          }
        }

        const updated = assessmentRepo.setStatus(req.assessment.id, status);

        // Al cerrar, finalizar todos los intentos que siguen en curso.
        if (status === "closed") {
          attemptService.closeOpenAttemptsForAssessment(req.assessment.id);
        }

        auditRepo.recordFromRequest(req, {
          action: `assessment.${status}`,
          entityType: "assessment",
          entityId: updated.id,
          oldValue: { status: req.assessment.status },
          newValue: { status: updated.status }
        });

        res.json(shape(updated));
      } catch (error) {
        next(error);
      }
    }
  );

  /* Publicar / ocultar resultados independientemente del estado de la evaluacion. */
  router.post(
    "/assessments/:assessmentId/publish-results",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        if (req.assessment.status !== "closed") {
          throw badRequest("Solo se pueden publicar resultados de evaluaciones cerradas.");
        }
        const updated = assessmentRepo.publishResults(req.assessment.id);
        auditRepo.recordFromRequest(req, {
          action: "assessment.results_published",
          entityType: "assessment",
          entityId: updated.id,
          newValue: { results_published_at: updated.results_published_at }
        });
        res.json(shape(updated));
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/assessments/:assessmentId/unpublish-results",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const updated = assessmentRepo.unpublishResults(req.assessment.id);
        auditRepo.recordFromRequest(req, {
          action: "assessment.results_unpublished",
          entityType: "assessment",
          entityId: updated.id
        });
        res.json(shape(updated));
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Monitoreo ---------------- */

  router.get(
    "/assessments/:assessmentId/attempts",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const attempts = attemptRepo.listForAssessment(req.assessment.id).map((a) => ({
          id: a.id,
          studentId: a.student_id,
          studentName: a.full_name,
          email: a.email,
          status: a.status,
          startedAt: a.started_at,
          submittedAt: a.submitted_at,
          deadlineAt: a.deadline_at,
          answerGrade: a.answer_grade,
          rawScore: a.raw_score,
          maxScore: a.max_score,
          violations: a.violations,
          focusSeconds: a.focus_seconds,
          flagged: Boolean(a.flagged),
          flagReasons: a.flag_reasons ? JSON.parse(a.flag_reasons) : [],
          lastHeartbeatAt: a.last_heartbeat_at,
          answered: attemptRepo.answeredPositions(a.id).length,
          totalItems: attemptRepo.countItems(a.id)
        }));

        res.json({ assessment: shape(req.assessment), attempts });
      } catch (error) {
        next(error);
      }
    }
  );

  /* Exportar resultados como CSV. */
  router.get(
    "/assessments/:assessmentId/export-csv",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const a = req.assessment;
        const attempts = attemptRepo.listForAssessment(a.id);

        const header = [
          "Nombre", "Correo", "Estado", "Iniciado", "Entregado",
          "Respuestas correctas", "Total preguntas", "Nota", "Escala",
          "Infracciones", "Marcado"
        ];

        const rows = attempts.map((t) => {
          const answered = attemptRepo.answeredPositions(t.id).length;
          const total    = attemptRepo.countItems(t.id);
          return [
            t.full_name,
            t.email,
            t.status,
            t.started_at  ? t.started_at.replace("T", " ").slice(0, 16)  : "",
            t.submitted_at ? t.submitted_at.replace("T", " ").slice(0, 16) : "",
            t.raw_score ?? "",
            total,
            t.answer_grade ?? "",
            t.max_score ?? "",
            t.violations ?? 0,
            t.flagged ? "Sí" : "No"
          ];
        });

        const slug = a.title.replace(/[^a-z0-9]/gi, "_").toLowerCase().slice(0, 40);
        const filename = `resultados_${slug}_${a.id}.csv`;

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.send(toCsv(header, rows));
      } catch (error) {
        next(error);
      }
    }
  );

  /**
   * Reinicia la evaluacion de UN estudiante.
   *
   * Para cuando el examen se corta por algo ajeno al estudiante: se cayo la
   * red, se apago el equipo, el navegador se cerro. Anula el intento en curso y
   * le permite empezar de cero.
   *
   * NO ES LO MISMO QUE ANULAR, aunque por debajo hagan lo mismo:
   *
   *   reiniciar  el estudiante VUELVE a presentar. Es una reparacion.
   *   anular     la entrega no cuenta. Es una sancion.
   *
   * Se separan porque la intencion queda escrita en la auditoria, y meses
   * despues —ante una reclamacion— la diferencia entre "se le reinicio porque
   * se cayo la red" y "se le anulo" es justo lo que hay que poder demostrar.
   *
   * El intento anterior NO se borra: queda en la base con sus respuestas y su
   * telemetria. Borrarlo destruiria la evidencia de lo que si alcanzo a hacer.
   */
  /**
   * Libera un intento congelado por pantalla dividida.
   *
   * Solo reanuda: no descuenta vidas ni anula nada. La penalizacion, si la
   * docente decide que la hubo, es una accion aparte —y esa separacion es lo que
   * permite liberar rapido a quien fue un falso positivo sin dejarlo marcado.
   */
  router.post("/attempts/:attemptId/liberar", requireStaff(), (req, res, next) => {
    try {
      const attempt = attemptRepo.findById(Number(req.params.attemptId));
      if (!attempt) throw notFound("Intento no encontrado.");

      const assessment = assessmentRepo.findWithCourse(attempt.assessment_id);
      if (!assessment || assessment.teacher_id !== req.session.userId) {
        throw notFound("Intento no encontrado.");
      }

      const updated = attemptService.unfreezeAttempt(attempt.id, {
        actorId: req.session.userId,
        actorRole: req.session.role
      });

      res.json({
        ok: true,
        attemptId: updated.id,
        frozenSeconds: updated.frozen_seconds,
        deadlineAt: updated.deadline_at,
        message: `Intento reactivado. Se le devolvieron ${updated.frozen_seconds} segundos.`
      });
    } catch (error) {
      next(error);
    }
  });

  /** Intentos congelados ahora mismo, para el panel de monitoreo. */
  router.get(
    "/assessments/:assessmentId/congelados",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const rows = attemptRepo.listFrozenForAssessment(req.assessment.id).map((r) => ({
          attemptId: r.id,
          studentId: r.student_id,
          studentName: r.full_name,
          email: r.email,
          frozenAt: r.frozen_at,
          reason: r.frozen_reason,
          freezeCount: r.freeze_count,
          evidence: r.frozen_evidence ? JSON.parse(r.frozen_evidence) : null
        }));
        res.json({ frozen: rows });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/attempts/:attemptId/reiniciar", requireStaff(), (req, res, next) => {
    try {
      const attempt = attemptRepo.findById(Number(req.params.attemptId));
      if (!attempt) throw notFound("Intento no encontrado.");

      const assessment = assessmentRepo.findWithCourse(attempt.assessment_id);
      if (!assessment || assessment.teacher_id !== req.session.userId) {
        throw notFound("Intento no encontrado.");
      }

      if (attempt.status === "voided") {
        throw conflict("Este intento ya estaba anulado. El estudiante puede volver a entrar.");
      }

      const reason = String(req.body.reason || "").trim();
      if (reason.length < 5) {
        throw badRequest(
          "Escribe por que se reinicia. Queda en el registro y es lo que sostiene " +
            "la decision si alguien la cuestiona despues."
        );
      }

      attemptRepo.void(attempt.id, `Reinicio: ${reason.slice(0, 280)}`);

      auditRepo.recordFromRequest(req, {
        action: "attempt.reset",
        entityType: "attempt",
        entityId: attempt.id,
        oldValue: {
          status: attempt.status,
          grade: attempt.answer_grade,
          answered: attemptRepo.listAnswers(attempt.id).length
        },
        newValue: { reason, studentId: attempt.student_id }
      });

      /**
       * La trampa de esta operacion: reiniciar con la evaluacion CERRADA deja al
       * estudiante sin su intento anterior y sin poder hacer uno nuevo. Se avisa
       * en vez de impedirlo, porque puede ser deliberado —reiniciar ahora y
       * reabrir en un momento—.
       */
      const abierta = attemptService.assessmentIsOpen(assessment);

      res.json({
        ok: true,
        canRetake: abierta,
        warning: abierta
          ? null
          : "La evaluacion no esta abierta, asi que el estudiante todavia no puede " +
            "entrar. Abrela cuando este listo para presentar."
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/attempts/:attemptId/void", requireStaff(), (req, res, next) => {
    try {
      const attempt = attemptRepo.findById(Number(req.params.attemptId));
      if (!attempt) throw notFound("Intento no encontrado.");

      const assessment = assessmentRepo.findWithCourse(attempt.assessment_id);
      if (!assessment || assessment.teacher_id !== req.session.userId) {
        throw notFound("Intento no encontrado.");
      }

      const reason = String(req.body.reason || "Anulado por la docente").slice(0, 300);
      const voided = attemptRepo.void(attempt.id, reason);

      auditRepo.recordFromRequest(req, {
        action: "attempt.voided",
        entityType: "attempt",
        entityId: attempt.id,
        oldValue: { status: attempt.status, grade: attempt.answer_grade },
        newValue: { status: "voided", reason }
      });

      res.json({ ok: true, attempt: voided });
    } catch (error) {
      next(error);
    }
  });

  router.get("/attempts/:attemptId/events", requireStaff(), (req, res, next) => {
    try {
      const attempt = attemptRepo.findById(Number(req.params.attemptId));
      if (!attempt) throw notFound("Intento no encontrado.");

      const assessment = assessmentRepo.findWithCourse(attempt.assessment_id);
      if (!assessment || assessment.teacher_id !== req.session.userId) {
        throw notFound("Intento no encontrado.");
      }

      const raw = attemptRepo.listEvents(attempt.id).map((e) => ({
        type: e.type,
        occurredAt: e.occurred_at,
        elapsedSeconds: e.elapsed_seconds,
        durationMs: e.duration_ms
      }));

      // Se devuelven interpretados: el tipo crudo (`window_blur`) no le dice
      // nada a quien tiene que decidir si eso fue trampa o una notificacion.
      const events = interpretEvents(raw);

      res.json({
        student: { id: attempt.student_id },
        summary: summarize(events),
        events
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = { createAssessmentRoutes };
