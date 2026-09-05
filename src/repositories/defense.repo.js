"use strict";

/**
 * Sustentaciones (Fase 2E).
 *
 * Una fila por intento sustentado. `probe_items` y `policy_snapshot` se guardan
 * como JSON congelado a proposito: si mas adelante cambia el generador de items
 * o la politica de la evaluacion, la ficha debe seguir mostrando lo que la
 * docente tenia delante el dia que califico. Recalcularla a posteriori
 * reescribiria la historia.
 */
function createDefenseRepo(db) {
  const stmts = {
    insert: db.prepare(`
      INSERT INTO defenses (attempt_id, student_id, selection, flag_reasons,
                            probe_items, provisional_grade, policy_snapshot)
      VALUES (@attempt_id, @student_id, @selection, @flag_reasons,
              @probe_items, @provisional_grade, @policy_snapshot)
      ON CONFLICT (attempt_id) DO UPDATE SET
        selection = excluded.selection,
        flag_reasons = excluded.flag_reasons,
        probe_items = excluded.probe_items,
        policy_snapshot = excluded.policy_snapshot
    `),
    byId: db.prepare("SELECT * FROM defenses WHERE id = ?"),
    byAttempt: db.prepare("SELECT * FROM defenses WHERE attempt_id = ?"),

    listForAssessment: db.prepare(`
      SELECT d.*, u.full_name AS student_name, u.email AS student_email,
             t.answer_grade, t.violations, t.flagged, t.status AS attempt_status
      FROM defenses d
      JOIN attempts t ON t.id = d.attempt_id
      JOIN users u ON u.id = d.student_id
      WHERE t.assessment_id = ?
      ORDER BY
        CASE WHEN d.outcome IS NULL THEN 0 ELSE 1 END,
        CASE d.selection WHEN 'flagged' THEN 0 WHEN 'manual' THEN 1 ELSE 2 END,
        u.full_name
    `),

    resolve: db.prepare(`
      UPDATE defenses
      SET outcome = @outcome, observation = @observation, final_grade = @final_grade,
          defended_at = datetime('now'), defended_by = @defended_by
      WHERE id = @id
    `),

    /** Intentos provisionales que todavia no tienen ficha de sustentacion. */
    pendingAttempts: db.prepare(`
      SELECT t.id AS attempt_id, t.student_id, t.answer_grade, t.flagged, t.flag_reasons,
             u.full_name AS student_name
      FROM attempts t
      JOIN users u ON u.id = t.student_id
      WHERE t.assessment_id = ? AND t.status = 'provisional'
      ORDER BY u.full_name
    `),

    countByOutcome: db.prepare(`
      SELECT d.outcome, COUNT(*) AS n
      FROM defenses d JOIN attempts t ON t.id = d.attempt_id
      WHERE t.assessment_id = ?
      GROUP BY d.outcome
    `)
  };

  return {
    /** Crea o actualiza la ficha. Idempotente: repetir el sorteo no duplica. */
    upsert(data) {
      stmts.insert.run({
        attempt_id: data.attemptId,
        student_id: data.studentId,
        selection: data.selection,
        flag_reasons: data.flagReasons ? JSON.stringify(data.flagReasons) : null,
        probe_items: JSON.stringify(data.probeItems || []),
        provisional_grade: data.provisionalGrade,
        policy_snapshot: JSON.stringify(data.policySnapshot || {})
      });
      return stmts.byAttempt.get(data.attemptId);
    },

    findById: (id) => stmts.byId.get(id) || null,
    findByAttempt: (attemptId) => stmts.byAttempt.get(attemptId) || null,
    listForAssessment: (assessmentId) => stmts.listForAssessment.all(assessmentId),
    listPendingAttempts: (assessmentId) => stmts.pendingAttempts.all(assessmentId),

    resolve(id, { outcome, observation, finalGrade, defendedBy }) {
      stmts.resolve.run({
        id,
        outcome,
        observation: observation || null,
        final_grade: finalGrade,
        defended_by: defendedBy
      });
      return stmts.byId.get(id);
    },

    countByOutcome: (assessmentId) => stmts.countByOutcome.all(assessmentId)
  };
}

module.exports = { createDefenseRepo };
