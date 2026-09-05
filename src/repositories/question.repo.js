"use strict";

/**
 * Bancos y preguntas.
 *
 * REGLA CRITICA DE ESTE ARCHIVO
 *
 * `is_correct` y `explanation` solo salen por los metodos marcados como "vista
 * docente". Existe un metodo aparte, `listForServing`, que devuelve lo que puede
 * ver un estudiante. Separarlos aqui —y no confiar en que cada ruta recuerde
 * filtrar— es lo que cierra el hallazgo C1: la clave de respuestas no puede
 * escaparse por descuido.
 */
function createQuestionRepo(db) {
  const stmts = {
    /* --- Bancos --- */
    insertBank: db.prepare(`
      INSERT INTO question_banks (course_id, name, description, is_diagnostic)
      VALUES (@course_id, @name, @description, @is_diagnostic)
    `),
    bankById: db.prepare("SELECT * FROM question_banks WHERE id = ?"),
    listBanks: db.prepare(`
      SELECT b.*,
             (SELECT COUNT(*) FROM questions q WHERE q.bank_id = b.id AND q.is_active = 1) AS question_count
      FROM question_banks b
      WHERE b.course_id = ?
      ORDER BY b.name COLLATE NOCASE
    `),
    updateBank: db.prepare(
      "UPDATE question_banks SET name = @name, description = @description WHERE id = @id"
    ),
    deleteBank: db.prepare("DELETE FROM question_banks WHERE id = ?"),

    /* --- Preguntas (vista docente: incluye la respuesta) --- */
    insertQuestion: db.prepare(`
      INSERT INTO questions (bank_id, type, difficulty, topic, learning_goal, stem,
                             explanation, correct_numeric, numeric_tolerance, points,
                             generator_key, generator_params, is_active)
      VALUES (@bank_id, @type, @difficulty, @topic, @learning_goal, @stem,
              @explanation, @correct_numeric, @numeric_tolerance, @points,
              @generator_key, @generator_params, @is_active)
    `),
    questionById: db.prepare("SELECT * FROM questions WHERE id = ?"),

    /**
     * Marca una pregunta como revisada Y la activa (Fase 4).
     *
     * Las dos cosas a la vez a proposito: si fueran operaciones separadas
     * existiria el estado "activa pero sin revisar", que es justo el que el
     * modulo de diagnostico quiere hacer imposible.
     */
    markReviewed: db.prepare(`
      UPDATE questions
      SET reviewed_by = ?, reviewed_at = datetime('now'), is_active = 1,
          updated_at = datetime('now')
      WHERE id = ?
    `),
    listQuestions: db.prepare(`
      SELECT * FROM questions
      WHERE bank_id = @bank_id AND (@include_inactive = 1 OR is_active = 1)
      ORDER BY id
    `),
    updateQuestion: db.prepare(`
      UPDATE questions
      SET type = @type, difficulty = @difficulty, topic = @topic,
          learning_goal = @learning_goal, stem = @stem, explanation = @explanation,
          correct_numeric = @correct_numeric, numeric_tolerance = @numeric_tolerance,
          points = @points, updated_at = datetime('now')
      WHERE id = @id
    `),
    deactivateQuestion: db.prepare(
      "UPDATE questions SET is_active = 0, updated_at = datetime('now') WHERE id = ?"
    ),
    activateQuestion: db.prepare(
      "UPDATE questions SET is_active = 1, updated_at = datetime('now') WHERE id = ?"
    ),

    /* --- Opciones --- */
    insertOption: db.prepare(`
      INSERT INTO question_options (question_id, label, is_correct, position)
      VALUES (?, ?, ?, ?)
    `),
    listOptions: db.prepare(
      "SELECT * FROM question_options WHERE question_id = ? ORDER BY position, id"
    ),
    deleteOptions: db.prepare("DELETE FROM question_options WHERE question_id = ?"),

    /* --- Seleccion para armar un intento --- */
    pickByRule: db.prepare(`
      SELECT id FROM questions
      WHERE bank_id = @bank_id
        AND is_active = 1
        AND (@difficulty IS NULL OR difficulty = @difficulty)
        AND (@topic IS NULL OR topic = @topic)
      ORDER BY RANDOM()
      LIMIT @count
    `),
    countByRule: db.prepare(`
      SELECT COUNT(*) AS n FROM questions
      WHERE bank_id = @bank_id
        AND is_active = 1
        AND (@difficulty IS NULL OR difficulty = @difficulty)
        AND (@topic IS NULL OR topic = @topic)
    `),

    topicsInBank: db.prepare(`
      SELECT DISTINCT topic FROM questions
      WHERE bank_id = ? AND topic IS NOT NULL AND topic <> ''
      ORDER BY topic COLLATE NOCASE
    `),

    bankWithCourse: db.prepare(`
      SELECT b.*, c.teacher_id
      FROM question_banks b
      JOIN courses c ON c.id = b.course_id
      WHERE b.id = ?
    `),
    bankOwner: db.prepare(`
      SELECT b.id, b.course_id, c.teacher_id
      FROM question_banks b
      JOIN courses c ON c.id = b.course_id
      WHERE b.id = ?
    `),
    questionOwner: db.prepare(`
      SELECT q.id, b.id AS bank_id, b.course_id, c.teacher_id
      FROM questions q
      JOIN question_banks b ON b.id = q.bank_id
      JOIN courses c ON c.id = b.course_id
      WHERE q.id = ?
    `),

    countQuestionsWithRefs: db.prepare(`
      SELECT COUNT(*) AS n
      FROM questions q
      WHERE q.bank_id = ?
        AND (
          EXISTS (SELECT 1 FROM attempt_items      ai  WHERE ai.question_id = q.id)
          OR
          EXISTS (SELECT 1 FROM assessment_questions aq WHERE aq.question_id = q.id)
        )
    `)
  };

  const insertQuestionTx = db.transaction((question, options) => {
    const info = stmts.insertQuestion.run(question);
    const questionId = info.lastInsertRowid;
    options.forEach((option, index) => {
      stmts.insertOption.run(questionId, option.label, option.isCorrect ? 1 : 0, index);
    });
    return questionId;
  });

  const replaceOptionsTx = db.transaction((questionId, options) => {
    stmts.deleteOptions.run(questionId);
    options.forEach((option, index) => {
      stmts.insertOption.run(questionId, option.label, option.isCorrect ? 1 : 0, index);
    });
  });

  return {
    /* ---------- Bancos ---------- */

    createBank({ courseId, name, description = null, isDiagnostic = false }) {
      const info = stmts.insertBank.run({
        course_id: courseId,
        name,
        description,
        is_diagnostic: isDiagnostic ? 1 : 0
      });
      return stmts.bankById.get(info.lastInsertRowid);
    },
    findBankById: (id) => stmts.bankById.get(id) || null,
    findBankOwner: (id) => stmts.bankOwner.get(id) || null,
    listBanks: (courseId) => stmts.listBanks.all(courseId),
    updateBank(id, { name, description }) {
      stmts.updateBank.run({ id, name, description });
      return stmts.bankById.get(id);
    },
    deleteBank: (id) => stmts.deleteBank.run(id).changes > 0,
    countQuestionsWithRefs: (bankId) => stmts.countQuestionsWithRefs.get(bankId).n,
    topicsInBank: (bankId) => stmts.topicsInBank.all(bankId).map((r) => r.topic),

    /* ---------- Preguntas: VISTA DOCENTE (incluye la respuesta) ---------- */

    createQuestion({
      bankId,
      type,
      difficulty = "medio",
      topic = null,
      learningGoal = null,
      stem = null,
      explanation = null,
      correctNumeric = null,
      numericTolerance = 0,
      points = 1,
      generatorKey = null,
      generatorParams = null,
      isActive = true,
      options = []
    }) {
      const id = insertQuestionTx(
        {
          bank_id: bankId,
          type,
          difficulty,
          topic,
          learning_goal: learningGoal,
          stem,
          explanation,
          correct_numeric: correctNumeric,
          numeric_tolerance: numericTolerance,
          points,
          generator_key: generatorKey,
          generator_params: generatorParams ? JSON.stringify(generatorParams) : null,
          is_active: isActive ? 1 : 0
        },
        options
      );
      return this.findQuestionById(id);
    },

    findQuestionById(id) {
      const question = stmts.questionById.get(id);
      if (!question) return null;
      return { ...question, options: stmts.listOptions.all(id) };
    },

    findQuestionOwner: (id) => stmts.questionOwner.get(id) || null,
    findBankWithCourse: (id) => stmts.bankWithCourse.get(id) || null,

    listQuestions(bankId, { includeInactive = false } = {}) {
      return stmts.listQuestions
        .all({ bank_id: bankId, include_inactive: includeInactive ? 1 : 0 })
        .map((q) => ({ ...q, options: stmts.listOptions.all(q.id) }));
    },

    updateQuestion(id, fields, options = null) {
      stmts.updateQuestion.run({
        id,
        type: fields.type,
        difficulty: fields.difficulty,
        topic: fields.topic ?? null,
        learning_goal: fields.learningGoal ?? null,
        stem: fields.stem ?? null,
        explanation: fields.explanation ?? null,
        correct_numeric: fields.correctNumeric ?? null,
        numeric_tolerance: fields.numericTolerance ?? 0,
        points: fields.points ?? 1
      });
      if (options) replaceOptionsTx(id, options);
      return this.findQuestionById(id);
    },

    markReviewed: (id, reviewerId) => stmts.markReviewed.run(reviewerId, id).changes > 0,
    deactivateQuestion: (id) => stmts.deactivateQuestion.run(id).changes > 0,
    activateQuestion: (id) => stmts.activateQuestion.run(id).changes > 0,

    /* ---------- Seleccion por regla ---------- */

    pickByRule({ bankId, difficulty = null, topic = null, count }) {
      return stmts.pickByRule
        .all({ bank_id: bankId, difficulty, topic, count })
        .map((r) => r.id);
    },

    countByRule({ bankId, difficulty = null, topic = null }) {
      return stmts.countByRule.get({ bank_id: bankId, difficulty, topic }).n;
    }
  };
}

module.exports = { createQuestionRepo };
