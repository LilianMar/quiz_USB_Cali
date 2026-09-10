"use strict";

/**
 * Intentos, items materializados, respuestas y telemetria.
 *
 * `attempt_items.correct_key` NUNCA debe salir de esta capa hacia el cliente.
 * Los metodos que sirven items al estudiante lo omiten explicitamente; los que
 * lo devuelven llevan "WithAnswers" en el nombre y solo los usa el calificador
 * o la vista docente.
 */
function createAttemptRepo(db) {
  const stmts = {
    insert: db.prepare(`
      INSERT INTO attempts (assessment_id, student_id, attempt_number, status,
                            question_order, option_orders, deadline_at,
                            ip_hash, user_agent, device_hash, session_id,
                            declaration_accepted_at, declaration_hash,
                            seb_status, watermark_seed)
      VALUES (@assessment_id, @student_id, @attempt_number, @status,
              @question_order, @option_orders, @deadline_at,
              @ip_hash, @user_agent, @device_hash, @session_id,
              @declaration_accepted_at, @declaration_hash,
              @seb_status, @watermark_seed)
    `),
    byId: db.prepare("SELECT * FROM attempts WHERE id = ?"),
    /** Con el nombre del estudiante: lo necesita la marca de agua visible. */
    byIdWithStudent: db.prepare(`
      SELECT t.*, u.full_name AS student_name, u.email AS student_email
      FROM attempts t JOIN users u ON u.id = t.student_id
      WHERE t.id = ?
    `),
    openForStudent: db.prepare(`
      SELECT * FROM attempts
      WHERE assessment_id = ? AND student_id = ? AND status = 'in_progress'
      ORDER BY id DESC LIMIT 1
    `),
    /**
     * Intentos que CUENTAN contra el limite. Los anulados no cuentan: anular es
     * precisamente lo que devuelve la oportunidad a un estudiante al que se le
     * corto el examen.
     */
    countForStudent: db.prepare(`
      SELECT COUNT(*) AS n FROM attempts
      WHERE assessment_id = ? AND student_id = ? AND status <> 'voided'
    `),

    /**
     * Numero mas alto usado, INCLUIDOS los anulados.
     *
     * Es distinto de `countForStudent` a proposito, y confundirlos rompia el
     * reinicio: `attempt_number` tiene un UNIQUE con (evaluacion, estudiante),
     * asi que numerar el intento nuevo a partir del recuento —que salta los
     * anulados— hacia que reusara el numero del intento anulado y chocara.
     * Ver PLAN.md §15, H-058.
     */
    maxAttemptNumber: db.prepare(`
      SELECT COALESCE(MAX(attempt_number), 0) AS n FROM attempts
      WHERE assessment_id = ? AND student_id = ?
    `),
    listForAssessment: db.prepare(`
      SELECT t.*, u.full_name, u.email
      FROM attempts t
      JOIN users u ON u.id = t.student_id
      WHERE t.assessment_id = ?
      ORDER BY t.started_at DESC
    `),
    listForStudent: db.prepare(`
      SELECT t.*, a.title, a.show_feedback, a.status AS assessment_status,
             c.grade_scale_max
      FROM attempts t
      JOIN assessments a ON a.id = t.assessment_id
      JOIN courses c ON c.id = a.course_id
      WHERE t.student_id = ? AND t.assessment_id = ?
      ORDER BY t.id DESC
    `),

    /** Intentos vencidos que siguen abiertos: los cierra el barrido periodico. */
    expired: db.prepare(`
      SELECT id FROM attempts
      WHERE status = 'in_progress'
        AND deadline_at <= datetime('now')
        AND frozen_at IS NULL
    `),

    /** Intentos en curso para una evaluacion: se usan al cerrarla manualmente. */
    inProgressForAssessment: db.prepare(`
      SELECT id FROM attempts
      WHERE assessment_id = ? AND status = 'in_progress'
    `),

    /* ---- Congelacion por pantalla dividida ---- */

    freeze: db.prepare(`
      UPDATE attempts
      SET frozen_at = datetime('now'),
          frozen_reason = @reason,
          frozen_evidence = @evidence,
          freeze_count = freeze_count + 1
      WHERE id = @id AND frozen_at IS NULL AND status = 'in_progress'
    `),

    /**
     * Liberar: se le devuelve al estudiante el tiempo que estuvo detenido
     * corriendo `deadline_at` hacia adelante los mismos segundos.
     */
    unfreeze: db.prepare(`
      UPDATE attempts
      SET deadline_at = CASE
            WHEN deadline_at IS NULL THEN NULL
            ELSE datetime(deadline_at, '+' || CAST(
              (julianday('now') - julianday(frozen_at)) * 86400 AS INTEGER) || ' seconds')
          END,
          frozen_seconds = frozen_seconds + CAST(
            (julianday('now') - julianday(frozen_at)) * 86400 AS INTEGER),
          frozen_at = NULL,
          frozen_reason = NULL,
          frozen_evidence = NULL
      WHERE id = ? AND frozen_at IS NOT NULL
    `),

    frozenForAssessment: db.prepare(`
      SELECT a.id, a.student_id, a.frozen_at, a.frozen_reason, a.frozen_evidence,
             a.freeze_count, u.full_name, u.email
      FROM attempts a JOIN users u ON u.id = a.student_id
      WHERE a.assessment_id = ? AND a.frozen_at IS NOT NULL
      ORDER BY a.frozen_at
    `),

    /**
     * Intentos congelados hace mas de N minutos sin que nadie los libere.
     *
     * Existe porque la docente puede no estar mirando el monitor: un estudiante
     * congelado hasta que termine el examen es una nota perdida por un problema
     * de logistica, no por su conducta. El barrido los reanuda y deja el
     * incidente registrado.
     */
    frozenLongerThan: db.prepare(`
      SELECT id FROM attempts
      WHERE frozen_at IS NOT NULL
        AND status = 'in_progress'
        AND (julianday('now') - julianday(frozen_at)) * 1440 >= ?
    `),

    finalize: db.prepare(`
      UPDATE attempts
      SET status = @status, submitted_at = datetime('now'),
          raw_score = @raw_score, max_score = @max_score, answer_grade = @answer_grade
      WHERE id = @id
    `),
    void_: db.prepare(
      "UPDATE attempts SET status = 'voided', voided_reason = ? WHERE id = ?"
    ),

    /**
     * Cierra un intento provisional tras la sustentacion (Fase 2E).
     *
     * `answer_grade` NO se pisa a proposito: es lo que saco el quiz, y hay que
     * poder ver la diferencia entre lo que entrego y lo que sustento. La nota
     * que vale vive en `defenses.final_grade`.
     *
     * El `WHERE status = 'provisional'` no es decorativo: impide que resolver
     * dos veces la misma ficha reabra un intento ya cerrado.
     */
    applyDefense: db.prepare(
      "UPDATE attempts SET status = 'submitted' WHERE id = ? AND status = 'provisional'"
    ),

    /**
     * Intento calificado de un estudiante (Fase 3).
     *
     * Es de donde sale el 20 % de la nota en una evaluacion hibrida. Se toma el
     * ultimo con nota: si hubo varios intentos permitidos, el que cuenta es el
     * mas reciente, igual que en el resto de la plataforma.
     */
    gradedForStudent: db.prepare(`
      SELECT * FROM attempts
      WHERE assessment_id = ? AND student_id = ?
        AND status IN ('submitted','auto_submitted','provisional')
        AND answer_grade IS NOT NULL
      ORDER BY id DESC LIMIT 1
    `),
    bumpViolations: db.prepare(`
      UPDATE attempts
      SET violations = violations + @count, focus_seconds = focus_seconds + @seconds
      WHERE id = @id
    `),
    flag: db.prepare("UPDATE attempts SET flagged = 1, flag_reasons = ? WHERE id = ?"),
    heartbeat: db.prepare(`
      UPDATE attempts
      SET last_heartbeat_at = datetime('now'), heartbeat_seq = @seq
      WHERE id = @id
    `),

    /* --- Items --- */
    insertItem: db.prepare(`
      INSERT INTO attempt_items (attempt_id, question_id, position, seed, stem,
                                 options_json, correct_key, points)
      VALUES (@attempt_id, @question_id, @position, @seed, @stem,
              @options_json, @correct_key, @points)
    `),
    /** Vista del ESTUDIANTE: sin correct_key. */
    itemAt: db.prepare(`
      SELECT id, attempt_id, question_id, position, stem, options_json, points, served_at
      FROM attempt_items
      WHERE attempt_id = ? AND position = ?
    `),
    listItemsForServing: db.prepare(`
      SELECT id, attempt_id, question_id, position, stem, options_json, points, served_at
      FROM attempt_items
      WHERE attempt_id = ?
      ORDER BY position
    `),
    /** Vista del CALIFICADOR: incluye correct_key. Nunca se envia al cliente. */
    listItemsWithAnswers: db.prepare(
      "SELECT * FROM attempt_items WHERE attempt_id = ? ORDER BY position"
    ),
    markServed: db.prepare(
      "UPDATE attempt_items SET served_at = datetime('now') WHERE id = ? AND served_at IS NULL"
    ),

    /**
     * Retoques posteriores a la creacion: marca de agua y canarios (Fase 2D).
     *
     * Se escriben aparte porque ambos dependen del identificador del intento,
     * que no existe hasta despues del INSERT. Las columnas se enumeran una a
     * una en vez de construir el SET dinamicamente: en el unico repositorio
     * con SQL del proyecto, un UPDATE con nombres de columna interpolados es
     * exactamente la puerta que el resto del codigo se esfuerza en cerrar.
     */
    updateItemStem: db.prepare("UPDATE attempt_items SET stem = ? WHERE id = ?"),
    /**
     * `points` NO se pone en cero: el item viaja al cliente con su puntaje, y
     * un cero entre unos delata cual es el canario. Que no puntue lo decide el
     * calificador, que salta los canarios. Ver PLAN.md §15, H-032.
     */
    updateItemCanary: db.prepare(`
      UPDATE attempt_items
      SET is_canary = 1, canary_variant = @variant, correct_key = @variant
      WHERE id = @id
    `),

    /* --- Canarios --- */
    insertCanaryHit: db.prepare(`
      INSERT INTO canary_hits (attempt_id, question_id, chosen_key, own_variant,
                               matched_attempt_id, matched_student_id, chance)
      VALUES (@attempt_id, @question_id, @chosen_key, @own_variant,
              @matched_attempt_id, @matched_student_id, @chance)
      ON CONFLICT (attempt_id, question_id) DO UPDATE SET
        chosen_key = excluded.chosen_key,
        matched_attempt_id = excluded.matched_attempt_id,
        matched_student_id = excluded.matched_student_id
    `),
    canaryItemsFor: db.prepare(`
      SELECT id, attempt_id, question_id, position, options_json, canary_variant
      FROM attempt_items
      WHERE attempt_id = ? AND is_canary = 1
    `),
    canaryPeers: db.prepare(`
      SELECT t.id, t.student_id, u.full_name AS student_name,
             ai.canary_variant, ai.question_id
      FROM attempt_items ai
      JOIN attempts t ON t.id = ai.attempt_id
      JOIN users u ON u.id = t.student_id
      WHERE ai.is_canary = 1 AND ai.question_id = ?
        AND t.assessment_id = ? AND t.id <> ?
    `),
    canaryHitsFor: db.prepare(`
      SELECT ch.*, u.full_name AS matched_student_name
      FROM canary_hits ch
      LEFT JOIN users u ON u.id = ch.matched_student_id
      JOIN attempts t ON t.id = ch.attempt_id
      WHERE t.assessment_id = ?
      ORDER BY ch.created_at DESC
    `),
    itemType: db.prepare(`
      SELECT ai.*, q.type, q.explanation, q.topic
      FROM attempt_items ai
      JOIN questions q ON q.id = ai.question_id
      WHERE ai.attempt_id = ? AND ai.question_id = ?
    `),
    countItems: db.prepare("SELECT COUNT(*) AS n FROM attempt_items WHERE attempt_id = ?"),

    /* --- Respuestas --- */
    upsertAnswer: db.prepare(`
      INSERT INTO attempt_answers (attempt_id, question_id, option_id, answer_key,
                                   numeric_answer, text_answer, latency_ms, answered_at)
      VALUES (@attempt_id, @question_id, @option_id, @answer_key,
              @numeric_answer, @text_answer, @latency_ms, datetime('now'))
      ON CONFLICT (attempt_id, question_id) DO UPDATE SET
        option_id = excluded.option_id,
        answer_key = excluded.answer_key,
        numeric_answer = excluded.numeric_answer,
        text_answer = excluded.text_answer,
        latency_ms = excluded.latency_ms,
        answered_at = datetime('now')
    `),
    listAnswers: db.prepare(
      "SELECT * FROM attempt_answers WHERE attempt_id = ? ORDER BY question_id"
    ),
    answeredPositions: db.prepare(`
      SELECT ai.position
      FROM attempt_answers aa
      JOIN attempt_items ai ON ai.attempt_id = aa.attempt_id AND ai.question_id = aa.question_id
      WHERE aa.attempt_id = ?
      ORDER BY ai.position
    `),
    scoreAnswer: db.prepare(`
      UPDATE attempt_answers SET is_correct = @is_correct, points_awarded = @points
      WHERE attempt_id = @attempt_id AND question_id = @question_id
    `),

    /* --- Telemetria --- */
    insertEvent: db.prepare(`
      INSERT INTO proctor_events (attempt_id, type, occurred_at, elapsed_seconds, duration_ms, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `),
    listEvents: db.prepare(
      "SELECT * FROM proctor_events WHERE attempt_id = ? ORDER BY occurred_at, id"
    ),
    countEvents: db.prepare("SELECT COUNT(*) AS n FROM proctor_events WHERE attempt_id = ?")
  };

  const createWithItems = db.transaction((attempt, items) => {
    const info = stmts.insert.run(attempt);
    const attemptId = info.lastInsertRowid;
    for (const item of items) {
      stmts.insertItem.run({ ...item, attempt_id: attemptId });
    }
    return attemptId;
  });

  return {
    createWithItems(attempt, items) {
      const id = createWithItems(attempt, items);
      return stmts.byId.get(id);
    },

    findById: (id) => stmts.byId.get(id) || null,
    findByIdWithStudent: (id) => stmts.byIdWithStudent.get(id) || null,
    applyDefenseGrade: (id) => stmts.applyDefense.run(id),
    findGradedForStudent: (assessmentId, studentId) =>
      stmts.gradedForStudent.get(assessmentId, studentId) || null,
    findOpenForStudent: (assessmentId, studentId) =>
      stmts.openForStudent.get(assessmentId, studentId) || null,
    maxAttemptNumber: (assessmentId, studentId) =>
      stmts.maxAttemptNumber.get(assessmentId, studentId).n,
    countForStudent: (assessmentId, studentId) =>
      stmts.countForStudent.get(assessmentId, studentId).n,
    listForAssessment: (assessmentId) => stmts.listForAssessment.all(assessmentId),
    listForStudent: (studentId, assessmentId) => stmts.listForStudent.all(studentId, assessmentId),
    listExpired: () => stmts.expired.all().map((r) => r.id),
    listInProgressForAssessment: (assessmentId) =>
      stmts.inProgressForAssessment.all(assessmentId).map((r) => r.id),

    freeze: (id, reason, evidence) =>
      stmts.freeze.run({
        id,
        reason: String(reason || "").slice(0, 280),
        evidence: evidence ? JSON.stringify(evidence).slice(0, 2000) : null
      }).changes > 0,
    unfreeze: (id) => stmts.unfreeze.run(id).changes > 0,
    listFrozenForAssessment: (assessmentId) => stmts.frozenForAssessment.all(assessmentId),
    listFrozenLongerThan: (minutes) => stmts.frozenLongerThan.all(minutes).map((r) => r.id),

    finalize({ id, status, rawScore, maxScore, answerGrade }) {
      stmts.finalize.run({
        id,
        status,
        raw_score: rawScore,
        max_score: maxScore,
        answer_grade: answerGrade
      });
      return stmts.byId.get(id);
    },

    void: (id, reason) => {
      stmts.void_.run(reason, id);
      return stmts.byId.get(id);
    },

    addViolations: (id, count, seconds = 0) =>
      stmts.bumpViolations.run({ id, count, seconds }),
    flag: (id, reasons) => stmts.flag.run(JSON.stringify(reasons), id),
    recordHeartbeat: (id, seq) => stmts.heartbeat.run({ id, seq }),

    /* --- Items --- */
    findItemAt: (attemptId, position) => stmts.itemAt.get(attemptId, position) || null,
    listItemsForServing: (attemptId) => stmts.listItemsForServing.all(attemptId),
    listItemsWithAnswers: (attemptId) => stmts.listItemsWithAnswers.all(attemptId),
    findItemWithType: (attemptId, questionId) => stmts.itemType.get(attemptId, questionId) || null,
    markServed: (itemId) => stmts.markServed.run(itemId),
    countItems: (attemptId) => stmts.countItems.get(attemptId).n,
    setItemStem: (itemId, stem) => stmts.updateItemStem.run(stem, itemId),
    setItemCanary: (itemId, variant) => stmts.updateItemCanary.run({ id: itemId, variant }),

    /* --- Canarios (Fase 2D) --- */
    listCanaryItems: (attemptId) => stmts.canaryItemsFor.all(attemptId),
    listCanaryPeers: (questionId, assessmentId, attemptId) =>
      stmts.canaryPeers.all(questionId, assessmentId, attemptId),
    recordCanaryHit: (hit) =>
      stmts.insertCanaryHit.run({
        attempt_id: hit.attemptId,
        question_id: hit.questionId,
        chosen_key: hit.chosenKey,
        own_variant: hit.ownVariant,
        matched_attempt_id: hit.matchedAttemptId ?? null,
        matched_student_id: hit.matchedStudentId ?? null,
        chance: hit.chance
      }),
    listCanaryHits: (assessmentId) => stmts.canaryHitsFor.all(assessmentId),

    /* --- Respuestas --- */
    saveAnswer(answer) {
      stmts.upsertAnswer.run({
        attempt_id: answer.attemptId,
        question_id: answer.questionId,
        option_id: answer.optionId ?? null,
        answer_key: answer.answerKey ?? null,
        numeric_answer: answer.numericAnswer ?? null,
        text_answer: answer.textAnswer ?? null,
        latency_ms: answer.latencyMs ?? null
      });
    },
    listAnswers: (attemptId) => stmts.listAnswers.all(attemptId),
    answeredPositions: (attemptId) => stmts.answeredPositions.all(attemptId).map((r) => r.position),
    scoreAnswer: (attemptId, questionId, isCorrect, points) =>
      stmts.scoreAnswer.run({
        attempt_id: attemptId,
        question_id: questionId,
        is_correct: isCorrect ? 1 : 0,
        points
      }),

    /* --- Telemetria --- */
    addEvent: (attemptId, event) =>
      stmts.insertEvent.run(
        attemptId,
        event.type,
        event.occurredAt || new Date().toISOString(),
        event.elapsedSeconds ?? 0,
        event.durationMs ?? null,
        event.details ? JSON.stringify(event.details) : null
      ),
    listEvents: (attemptId) => stmts.listEvents.all(attemptId),
    countEvents: (attemptId) => stmts.countEvents.get(attemptId).n,

    getStudentStats(studentId) {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS correct_count
           FROM attempt_answers aa
           JOIN attempts a ON a.id = aa.attempt_id
           WHERE a.student_id = ?
             AND a.status IN ('submitted', 'auto_submitted')
             AND aa.is_correct = 1`
        )
        .get(studentId);
      const xp = (row?.correct_count ?? 0) * 10;
      const level = Math.floor(xp / 100) + 1;
      const levelProgress = xp % 100;
      return { xp, level, levelProgress, streak: 0 };
    }
  };
}

module.exports = { createAttemptRepo };
