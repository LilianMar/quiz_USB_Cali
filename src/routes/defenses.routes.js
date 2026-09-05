"use strict";

const express = require("express");
const { validate } = require("../middleware/validate");
const { requireStaff } = require("../middleware/auth");
const { notFound, badRequest, conflict } = require("../lib/httpError");
const { defenseResolveSchema, defenseSelectSchema } = require("../schemas/defense.schema");

const { selectForDefense } = require("../services/defense/selection");
const { pickProbeItems } = require("../services/defense/probes");
const { resolveDefense } = require("../services/defense/policy");
const {
  analyzeAttempt,
  buildGroupStats,
  suppressGroupWideSignals
} = require("../services/analytics/anomalies");

/**
 * Sustentacion en clase (Fase 2E).
 *
 * Aqui se cierra el ciclo que empezo en la Fase 2C: la analitica deja de ser un
 * panel para mirar y pasa a DECIDIR a quien se le pide explicar su
 * procedimiento. Los marcados entran siempre; del resto se sortea una parte.
 *
 * Nada de lo que hay aqui declara a nadie tramposo. Lo que produce es una lista
 * de personas a las que se les va a pedir que resuelvan en el tablero un
 * ejercicio que ya entregaron. El resultado lo escribe la docente, no el
 * sistema.
 */
function createDefenseRoutes({
  defenseRepo,
  assessmentRepo,
  attemptRepo,
  analyticsRepo,
  auditRepo
}) {
  const router = express.Router();

  function ownedAssessment(req, _res, next) {
    const assessment = assessmentRepo.findWithCourse(Number(req.params.assessmentId));
    if (!assessment || assessment.teacher_id !== req.session.userId) {
      return next(notFound("Evaluacion no encontrada."));
    }
    req.assessment = assessment;
    next();
  }

  /** Marca de la analitica por intento: quien entra si o si al muestreo. */
  function flaggedByAnalytics(assessment) {
    const answers = analyticsRepo.listAnswers(assessment.id);
    const attempts = analyticsRepo.listAttempts(assessment.id);
    const eventsByAttempt = analyticsRepo.eventsByAttempt(assessment.id);
    const answersByAttempt = analyticsRepo.answersByAttempt(assessment.id);
    const groupStats = buildGroupStats(answers);

    const analyzed = attempts
      .filter((a) => ["submitted", "auto_submitted", "provisional"].includes(a.status))
      .map((attempt) => ({
        attemptId: attempt.id,
        ...analyzeAttempt({
          attempt: { ...attempt, maxViolations: assessment.max_violations },
          answers: answersByAttempt.get(attempt.id) || [],
          events: eventsByAttempt.get(attempt.id) || [],
          groupStats
        })
      }));

    // Misma correccion que en el panel: una senal que afecta a casi todo el
    // grupo describe un umbral mal calibrado, no a cuarenta tramposos. Sin
    // esto, el muestreo seleccionaria a la clase entera y volveria a costar
    // una clase completa, que es justo lo que se queria evitar (H-025).
    const { analyses } = suppressGroupWideSignals(analyzed);

    return new Map(analyses.map((a) => [a.attemptId, a]));
  }

  /* ---------------- Vista previa del muestreo ---------------- */

  /**
   * Muestra a quien tocaria sustentar SIN crear nada.
   *
   * Existe para que la docente vea cuanto tiempo de clase cuesta antes de
   * comprometerse. Si el resultado son 28 sustentaciones, conviene saberlo
   * antes y no cuando ya estan las fichas creadas.
   */
  router.get(
    "/assessments/:assessmentId/sustentacion/muestreo",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const analysis = flaggedByAnalytics(req.assessment);
        const { pending, ungraded } = splitPending(
          defenseRepo.listPendingAttempts(req.assessment.id)
        );

        const candidates = pending.map((row) => {
          const a = analysis.get(row.attempt_id);
          return {
            attemptId: row.attempt_id,
            studentId: row.student_id,
            studentName: row.student_name,
            grade: row.answer_grade,
            flagged: Boolean(a && a.score > 0),
            reasons: a ? a.reasons : []
          };
        });

        const { selected, summary } = selectForDefense(candidates, {
          samplePct: req.assessment.defense_sample_pct,
          seed: `evaluacion:${req.assessment.id}`
        });

        res.json({
          summary,
          selected: selected.map((s) => ({
            attemptId: s.attemptId,
            studentName: s.studentName,
            selection: s.selection,
            reasons: s.reasons
          })),
          ungraded: ungraded.map((r) => ({ attemptId: r.attempt_id, studentName: r.student_name })),
          note:
            "Vista previa: todavia no se ha creado ninguna ficha. El sorteo es " +
            "reproducible, asi que este resultado no cambia al recargar."
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Crear las fichas ---------------- */

  router.post(
    "/assessments/:assessmentId/sustentacion/seleccionar",
    requireStaff(),
    ownedAssessment,
    validate({ body: defenseSelectSchema }),
    (req, res, next) => {
      try {
        if (!req.assessment.requires_defense) {
          throw badRequest(
            "Esta evaluacion no exige sustentacion. Actívala en la configuracion primero."
          );
        }

        const analysis = flaggedByAnalytics(req.assessment);
        const { pending } = splitPending(defenseRepo.listPendingAttempts(req.assessment.id));

        if (pending.length === 0) {
          throw conflict(
            "No hay entregas pendientes de sustentacion. ¿Ya se crearon las fichas?"
          );
        }

        const candidates = pending.map((row) => {
          const a = analysis.get(row.attempt_id);
          return {
            attemptId: row.attempt_id,
            studentId: row.student_id,
            studentName: row.student_name,
            grade: row.answer_grade,
            flagged: Boolean(a && a.score > 0),
            reasons: a ? a.reasons : [],
            suspiciousQuestions: a ? questionsFromSignals(a.signals) : new Set()
          };
        });

        const { selected, summary } = selectForDefense(candidates, {
          samplePct: req.assessment.defense_sample_pct,
          seed: `evaluacion:${req.assessment.id}`,
          manual: req.body.manual || []
        });

        // La politica se congela en la ficha: si cambia despues, la nota de
        // esta sustentacion se calculo con la que estaba vigente ese dia.
        const policySnapshot = {
          policy: req.assessment.defense_policy,
          partialFactor: req.assessment.partial_factor,
          samplePct: req.assessment.defense_sample_pct,
          scaleMax: req.assessment.grade_scale_max
        };

        for (const entry of selected) {
          const items = attemptRepo
            .listItemsWithAnswers(entry.attemptId)
            .map((item) => ({
              ...item,
              type: (attemptRepo.findItemWithType(entry.attemptId, item.question_id) || {}).type
            }));

          const answerByQuestion = new Map(
            attemptRepo.listAnswers(entry.attemptId).map((a) => [a.question_id, a])
          );

          defenseRepo.upsert({
            attemptId: entry.attemptId,
            studentId: entry.studentId,
            selection: entry.selection,
            flagReasons: entry.reasons,
            probeItems: pickProbeItems(items, answerByQuestion, entry.suspiciousQuestions),
            provisionalGrade: entry.grade,
            policySnapshot
          });
        }

        auditRepo.recordFromRequest(req, {
          action: "defense.selected",
          entityType: "assessment",
          entityId: req.assessment.id,
          newValue: summary
        });

        res.status(201).json({ summary });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Lista de fichas ---------------- */

  router.get(
    "/assessments/:assessmentId/sustentacion",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const rows = defenseRepo.listForAssessment(req.assessment.id);

        res.json({
          policy: req.assessment.defense_policy,
          partialFactor: req.assessment.partial_factor,
          scaleMax: req.assessment.grade_scale_max,
          pendingAttempts: defenseRepo.listPendingAttempts(req.assessment.id).length,
          defenses: rows.map(shapeDefense),
          disclaimer:
            "Sustentar no es acusar. Es pedir que expliquen un ejercicio que ya " +
            "entregaron; la mayoria lo hara sin problema."
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ---------------- Registrar el resultado ---------------- */

  router.post(
    "/sustentacion/:defenseId",
    requireStaff(),
    validate({ body: defenseResolveSchema }),
    (req, res, next) => {
      try {
        const defense = defenseRepo.findById(Number(req.params.defenseId));
        if (!defense) throw notFound("Ficha de sustentacion no encontrada.");

        const attempt = attemptRepo.findById(defense.attempt_id);
        const assessment = attempt ? assessmentRepo.findWithCourse(attempt.assessment_id) : null;
        if (!assessment || assessment.teacher_id !== req.session.userId) {
          throw notFound("Ficha de sustentacion no encontrada.");
        }

        // Se usa la politica CONGELADA en la ficha, no la vigente. Si la
        // evaluacion cambio de politica a mitad de las sustentaciones, las ya
        // hechas no pueden recalcularse con otra regla.
        const snapshot = defense.policy_snapshot ? JSON.parse(defense.policy_snapshot) : {};

        const outcome = resolveDefense({
          provisionalGrade: defense.provisional_grade,
          outcome: req.body.outcome,
          policy: snapshot.policy || assessment.defense_policy,
          partialFactor: snapshot.partialFactor ?? assessment.partial_factor,
          defenseGrade: req.body.defenseGrade ?? null,
          scaleMax: snapshot.scaleMax ?? assessment.grade_scale_max
        });

        const updated = defenseRepo.resolve(defense.id, {
          outcome: req.body.outcome,
          observation: req.body.observation,
          finalGrade: outcome.finalGrade,
          defendedBy: req.session.userId
        });

        // Cerrar el intento solo cuando hay nota. Si quedo en suspenso —el
        // estudiante no se presento— el intento sigue provisional a proposito.
        if (!outcome.pending) {
          attemptRepo.applyDefenseGrade(defense.attempt_id);
        }

        auditRepo.recordFromRequest(req, {
          action: "defense.resolved",
          entityType: "attempt",
          entityId: defense.attempt_id,
          oldValue: { provisionalGrade: defense.provisional_grade },
          newValue: {
            outcome: req.body.outcome,
            finalGrade: outcome.finalGrade,
            policy: snapshot.policy
          }
        });

        res.json({
          defense: shapeDefense({ ...updated, student_name: null }),
          explanation: outcome.explanation,
          pending: outcome.pending
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

/**
 * Separa las entregas SIN nota calculada.
 *
 * `answer_grade` puede ser null si el intento no tiene ningun item calificable.
 * Meterlas al muestreo con un cero de relleno haria que la sustentacion
 * "confirmara" un cero que nadie calculo — el mismo descuido de H-024, con la
 * misma consecuencia: una nota inventada contra quien no hizo nada mal.
 *
 * Se apartan y se informan: necesitan que la docente las mire, no un sorteo.
 */
function splitPending(rows) {
  const pending = [];
  const ungraded = [];

  for (const row of rows) {
    (row.answer_grade === null || row.answer_grade === undefined ? ungraded : pending).push(row);
  }
  return { pending, ungraded };
}

/** Preguntas concretas que la analitica senalo, para priorizarlas como sonda. */
function questionsFromSignals(signals) {
  const ids = new Set();
  if (!signals) return ids;

  for (const key of ["tooFast", "slowAndCorrect", "absenceThenCorrect"]) {
    for (const signal of signals[key] || []) {
      if (signal.questionId) ids.add(signal.questionId);
    }
  }
  return ids;
}

function shapeDefense(row) {
  return {
    id: row.id,
    attemptId: row.attempt_id,
    studentName: row.student_name,
    selection: row.selection,
    reasons: row.flag_reasons ? JSON.parse(row.flag_reasons) : [],
    probeItems: row.probe_items ? JSON.parse(row.probe_items) : [],
    provisionalGrade: row.provisional_grade,
    outcome: row.outcome,
    observation: row.observation,
    finalGrade: row.final_grade,
    defendedAt: row.defended_at
  };
}

module.exports = { createDefenseRoutes };
