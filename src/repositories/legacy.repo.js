"use strict";

/**
 * Repositorio de los datos del quiz anterior.
 *
 * Sustituye la lectura/escritura de data/*.json. La diferencia que importa: los
 * JSON se leian enteros, se mutaban en memoria y se reescribian, de modo que dos
 * envios simultaneos perdian uno (hallazgo A4). Aqui cada escritura es una
 * transaccion y SQLite serializa el acceso.
 *
 * Transitorio: la Fase 2 lo reemplaza por el motor de intentos.
 */

function normalizeName(name) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // quita tildes: "Ramírez" y "Ramirez" son el mismo nombre
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function createLegacyRepo(db) {
  const stmts = {
    insertResult: db.prepare(`
      INSERT INTO legacy_results
        (external_id, submitted_at, student_name, total_questions, correct_answers, grade, violations)
      VALUES (@external_id, @submitted_at, @student_name, @total_questions, @correct_answers, @grade, @violations)
    `),
    insertEvent: db.prepare(`
      INSERT INTO legacy_result_events (result_id, type, occurred_at, elapsed_seconds)
      VALUES (?, ?, ?, ?)
    `),
    resultById: db.prepare("SELECT * FROM legacy_results WHERE id = ?"),
    allResults: db.prepare("SELECT * FROM legacy_results ORDER BY submitted_at DESC"),
    eventsFor: db.prepare(
      "SELECT type, occurred_at, elapsed_seconds FROM legacy_result_events WHERE result_id = ? ORDER BY id"
    ),
    countResults: db.prepare("SELECT COUNT(*) AS n FROM legacy_results"),
    sumGrades: db.prepare("SELECT COALESCE(SUM(grade), 0) AS total FROM legacy_results"),

    insertApproval: db.prepare(`
      INSERT INTO legacy_approvals (external_id, student_name, name_normalized, status, registered_at)
      VALUES (@external_id, @student_name, @name_normalized, @status, @registered_at)
    `),
    approvalById: db.prepare("SELECT * FROM legacy_approvals WHERE id = ?"),
    approvalByName: db.prepare("SELECT * FROM legacy_approvals WHERE name_normalized = ?"),
    allApprovals: db.prepare("SELECT * FROM legacy_approvals ORDER BY registered_at DESC"),
    setApprovalStatus: db.prepare(`
      UPDATE legacy_approvals
      SET status = @status,
          approved_at = CASE WHEN @status = 'approved' THEN datetime('now') ELSE approved_at END,
          declined_at = CASE WHEN @status = 'declined' THEN datetime('now') ELSE declined_at END
      WHERE id = @id
    `),
    countApprovals: db.prepare("SELECT COUNT(*) AS n FROM legacy_approvals"),

    /* --- Reconciliacion de resultados heredados (Fase 1) --- */

    reconcileList: db.prepare(`
      SELECT r.*, u.full_name AS reconciled_name, u.email AS reconciled_email,
             g.name AS group_name, c.name AS course_name
      FROM legacy_results r
      LEFT JOIN users u ON u.id = r.reconciled_user_id
      LEFT JOIN course_groups g ON g.id = r.course_group_id
      LEFT JOIN courses c ON c.id = g.course_id
      ORDER BY r.submitted_at DESC
    `),
    reconcileById: db.prepare("SELECT * FROM legacy_results WHERE id = ?"),
    reconcileAssign: db.prepare(`
      UPDATE legacy_results
      SET reconciled_user_id = @user_id, course_group_id = @group_id,
          reconciled_at = datetime('now'), reconciled_by = @actor_id
      WHERE id = @id
    `),
    reconcileClear: db.prepare(`
      UPDATE legacy_results
      SET reconciled_user_id = NULL, course_group_id = NULL,
          reconciled_at = NULL, reconciled_by = NULL
      WHERE id = ?
    `),
    reconcileStats: db.prepare(`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN reconciled_user_id IS NOT NULL THEN 1 ELSE 0 END) AS assigned,
             SUM(CASE WHEN reconciled_at IS NOT NULL AND reconciled_user_id IS NULL
                      THEN 1 ELSE 0 END) AS marked_unassignable
      FROM legacy_results
    `)
  };

  const saveResultTx = db.transaction((result, events) => {
    const info = stmts.insertResult.run(result);
    const resultId = info.lastInsertRowid;
    for (const event of events) {
      stmts.insertEvent.run(resultId, event.type, event.occurredAt, event.elapsedSeconds);
    }
    return resultId;
  });

  return {
    normalizeName,

    saveResult({ externalId = null, submittedAt, studentName, totalQuestions, correctAnswers, grade, violations, events = [] }) {
      const id = saveResultTx(
        {
          external_id: externalId,
          submitted_at: submittedAt,
          student_name: studentName,
          total_questions: totalQuestions,
          correct_answers: correctAnswers,
          grade,
          violations
        },
        events
      );
      return stmts.resultById.get(id);
    },

    listResults() {
      return stmts.allResults.all().map((row) => ({
        ...row,
        events: stmts.eventsFor.all(row.id)
      }));
    },

    countResults: () => stmts.countResults.get().n,
    sumGrades: () => stmts.sumGrades.get().total,

    registerArrival({ externalId = null, studentName, status = "pending", registeredAt = null }) {
      const normalized = normalizeName(studentName);
      const existing = stmts.approvalByName.get(normalized);
      if (existing) return { created: false, approval: existing };

      const info = stmts.insertApproval.run({
        external_id: externalId,
        student_name: studentName,
        name_normalized: normalized,
        status,
        registered_at: registeredAt || new Date().toISOString()
      });
      return { created: true, approval: stmts.approvalById.get(info.lastInsertRowid) };
    },

    findApprovalByName: (name) => stmts.approvalByName.get(normalizeName(name)) || null,
    findApprovalById: (id) => stmts.approvalById.get(id) || null,
    listApprovals: () => stmts.allApprovals.all(),
    countApprovals: () => stmts.countApprovals.get().n,

    setApprovalStatus(id, status) {
      const before = stmts.approvalById.get(id);
      if (!before) return null;
      stmts.setApprovalStatus.run({ id, status });
      return stmts.approvalById.get(id);
    },

    /* --- Reconciliacion (Fase 1) --- */
    listForReconciliation: () => stmts.reconcileList.all(),
    findResultById: (id) => stmts.reconcileById.get(id) || null,
    assignResult: (data) => stmts.reconcileAssign.run(data),
    clearResult: (id) => stmts.reconcileClear.run(id),
    reconciliationStats: () => stmts.reconcileStats.get()
  };
}

module.exports = { createLegacyRepo, normalizeName };
