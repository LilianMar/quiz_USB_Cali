"use strict";

function createAssessmentRepo(db) {
  const stmts = {
    insert: db.prepare(`
      INSERT INTO assessments (
        course_id, course_group_id, kind, title, instructions, status,
        duration_minutes, opens_at, closes_at, max_attempts,
        shuffle_questions, shuffle_options, require_approval, max_violations,
        show_feedback, one_item_at_a_time, allow_back,
        rubric_id,
        require_seb, seb_config_key, require_declaration, watermark_mode, canary_count,
        requires_defense, defense_policy, defense_sample_pct,
        weight_in_course, created_by
      ) VALUES (
        @course_id, @course_group_id, @kind, @title, @instructions, @status,
        @duration_minutes, @opens_at, @closes_at, @max_attempts,
        @shuffle_questions, @shuffle_options, @require_approval, @max_violations,
        @show_feedback, @one_item_at_a_time, @allow_back,
        @rubric_id,
        @require_seb, @seb_config_key, @require_declaration, @watermark_mode, @canary_count,
        @requires_defense, @defense_policy, @defense_sample_pct,
        @weight_in_course, @created_by
      )
    `),
    byId: db.prepare("SELECT * FROM assessments WHERE id = ?"),
    withCourse: db.prepare(`
      SELECT a.*, c.teacher_id, c.name AS course_name, c.code AS course_code,
             c.grade_scale_max, c.passing_grade, g.name AS group_name
      FROM assessments a
      JOIN courses c ON c.id = a.course_id
      LEFT JOIN course_groups g ON g.id = a.course_group_id
      WHERE a.id = ?
    `),
    listForCourse: db.prepare(`
      SELECT a.*, g.name AS group_name,
             (SELECT COUNT(*) FROM attempts t
               WHERE t.assessment_id = a.id AND t.status IN ('submitted','auto_submitted','provisional')
             ) AS submitted_count
      FROM assessments a
      LEFT JOIN course_groups g ON g.id = a.course_group_id
      WHERE a.course_id = ?
      ORDER BY a.created_at DESC
    `),
    update: db.prepare(`
      UPDATE assessments SET
        title = @title, instructions = @instructions,
        course_group_id = @course_group_id,
        duration_minutes = @duration_minutes, opens_at = @opens_at, closes_at = @closes_at,
        max_attempts = @max_attempts, shuffle_questions = @shuffle_questions,
        shuffle_options = @shuffle_options, require_approval = @require_approval,
        max_violations = @max_violations, show_feedback = @show_feedback,
        one_item_at_a_time = @one_item_at_a_time, allow_back = @allow_back,
        kind = @kind, rubric_id = @rubric_id,
        answer_weight = @answer_weight, procedure_weight = @procedure_weight,
        missing_procedure_policy = @missing_procedure_policy,
        require_seb = @require_seb, require_declaration = @require_declaration,
        watermark_mode = @watermark_mode, canary_count = @canary_count,
        requires_defense = @requires_defense,
        defense_policy = @defense_policy, defense_sample_pct = @defense_sample_pct,
        weight_in_course = @weight_in_course, updated_at = datetime('now')
      WHERE id = @id
    `),
    setStatus: db.prepare(
      "UPDATE assessments SET status = ?, updated_at = datetime('now') WHERE id = ?"
    ),
    publishResults: db.prepare(
      "UPDATE assessments SET results_published_at = datetime('now'), updated_at = datetime('now') WHERE id = ?"
    ),
    unpublishResults: db.prepare(
      "UPDATE assessments SET results_published_at = NULL, updated_at = datetime('now') WHERE id = ?"
    ),
    setSebKey: db.prepare(
      "UPDATE assessments SET seb_config_key = ?, updated_at = datetime('now') WHERE id = ?"
    ),
    remove: db.prepare("DELETE FROM assessments WHERE id = ?"),

    /* --- Seleccion de preguntas --- */
    clearQuestions: db.prepare("DELETE FROM assessment_questions WHERE assessment_id = ?"),
    addQuestion: db.prepare(`
      INSERT INTO assessment_questions (assessment_id, question_id, position, points)
      VALUES (?, ?, ?, ?)
    `),
    listQuestions: db.prepare(`
      SELECT aq.*, q.type, q.stem, q.difficulty, q.topic, q.points AS default_points
      FROM assessment_questions aq
      JOIN questions q ON q.id = aq.question_id
      WHERE aq.assessment_id = ?
      ORDER BY aq.position, aq.id
    `),

    clearRules: db.prepare("DELETE FROM assessment_rules WHERE assessment_id = ?"),
    addRule: db.prepare(`
      INSERT INTO assessment_rules (assessment_id, bank_id, difficulty, topic, count, position)
      VALUES (?, ?, ?, ?, ?, ?)
    `),
    listRules: db.prepare(`
      SELECT r.*, b.name AS bank_name
      FROM assessment_rules r
      JOIN question_banks b ON b.id = r.bank_id
      WHERE r.assessment_id = ?
      ORDER BY r.position, r.id
    `),

    /** Evaluaciones visibles para un estudiante, por sus matriculas. */
    listForStudent: db.prepare(`
      SELECT a.*, c.name AS course_name, c.code AS course_code, c.grade_scale_max,
             g.name AS group_name,
             (SELECT COUNT(*) FROM attempts t
               WHERE t.assessment_id = a.id AND t.student_id = @student_id
                 AND t.status <> 'voided') AS attempt_count,
             (SELECT t.id FROM attempts t
               WHERE t.assessment_id = a.id AND t.student_id = @student_id
                 AND t.status = 'in_progress'
               ORDER BY t.id DESC LIMIT 1) AS open_attempt_id,
             (SELECT t.answer_grade FROM attempts t
               WHERE t.assessment_id = a.id AND t.student_id = @student_id
                 AND t.status IN ('submitted','auto_submitted')
               ORDER BY t.id DESC LIMIT 1) AS last_grade,
             (SELECT t.id FROM attempts t
               WHERE t.assessment_id = a.id AND t.student_id = @student_id
                 AND t.status IN ('submitted','auto_submitted')
               ORDER BY t.id DESC LIMIT 1) AS last_attempt_id
      FROM assessments a
      JOIN courses c ON c.id = a.course_id
      JOIN enrollments e ON e.student_id = @student_id AND e.status = 'active'
      JOIN course_groups eg ON eg.id = e.course_group_id AND eg.course_id = a.course_id
      LEFT JOIN course_groups g ON g.id = a.course_group_id
      WHERE a.status IN ('open','closed')
        AND (a.course_group_id IS NULL OR a.course_group_id = e.course_group_id)
        AND c.archived_at IS NULL
      GROUP BY a.id
      ORDER BY a.opens_at DESC, a.id DESC
    `)
  };

  const boolInt = (value, fallback = 0) => (value === undefined ? fallback : value ? 1 : 0);

  function shape(row) {
    if (!row) return null;
    return {
      ...row,
      shuffle_questions: Boolean(row.shuffle_questions),
      shuffle_options: Boolean(row.shuffle_options),
      require_approval: Boolean(row.require_approval),
      one_item_at_a_time: Boolean(row.one_item_at_a_time),
      allow_back: Boolean(row.allow_back),
      require_seb: Boolean(row.require_seb),
      require_declaration: Boolean(row.require_declaration),
      requires_defense: Boolean(row.requires_defense)
    };
  }

  return {
    create(data) {
      const info = stmts.insert.run({
        course_id: data.courseId,
        course_group_id: data.courseGroupId ?? null,
        kind: data.kind ?? "quiz",
        title: data.title,
        instructions: data.instructions ?? null,
        status: data.status ?? "draft",
        duration_minutes: data.durationMinutes ?? null,
        opens_at: data.opensAt ?? null,
        closes_at: data.closesAt ?? null,
        max_attempts: data.maxAttempts ?? 1,
        shuffle_questions: boolInt(data.shuffleQuestions, 1),
        shuffle_options: boolInt(data.shuffleOptions, 1),
        require_approval: boolInt(data.requireApproval, 0),
        max_violations: data.maxViolations ?? 5,
        show_feedback: data.showFeedback ?? "after_close",
        one_item_at_a_time: boolInt(data.oneItemAtATime, 1),
        allow_back: boolInt(data.allowBack, 0),
        rubric_id: data.rubricId ?? null,
        require_seb: boolInt(data.requireSeb, 0),
        seb_config_key: data.sebConfigKey ?? null,
        require_declaration: boolInt(data.requireDeclaration, 1),
        watermark_mode: data.watermarkMode ?? "visible",
        canary_count: data.canaryCount ?? 0,
        requires_defense: boolInt(data.requiresDefense, 0),
        defense_policy: data.defensePolicy ?? "confirm",
        defense_sample_pct: data.defenseSamplePct ?? 25,
        weight_in_course: data.weightInCourse ?? 0,
        created_by: data.createdBy
      });
      return shape(stmts.byId.get(info.lastInsertRowid));
    },

    findById: (id) => shape(stmts.byId.get(id)),
    findWithCourse: (id) => shape(stmts.withCourse.get(id)),
    listForCourse: (courseId) => stmts.listForCourse.all(courseId).map(shape),
    listForStudent: (studentId) => stmts.listForStudent.all({ student_id: studentId }).map(shape),

    update(id, data) {
      stmts.update.run({
        id,
        title: data.title,
        instructions: data.instructions ?? null,
        course_group_id: data.courseGroupId ?? null,
        duration_minutes: data.durationMinutes ?? null,
        opens_at: data.opensAt ?? null,
        closes_at: data.closesAt ?? null,
        max_attempts: data.maxAttempts ?? 1,
        shuffle_questions: boolInt(data.shuffleQuestions, 1),
        shuffle_options: boolInt(data.shuffleOptions, 1),
        require_approval: boolInt(data.requireApproval, 0),
        max_violations: data.maxViolations ?? 5,
        show_feedback: data.showFeedback ?? "after_close",
        one_item_at_a_time: boolInt(data.oneItemAtATime, 1),
        allow_back: boolInt(data.allowBack, 0),
        kind: data.kind ?? "quiz",
        rubric_id: data.rubricId ?? null,
        answer_weight: data.answerWeight ?? 0.2,
        procedure_weight: data.procedureWeight ?? 0.8,
        missing_procedure_policy: data.missingProcedurePolicy ?? "zero_procedure",
        require_seb: boolInt(data.requireSeb, 0),
        require_declaration: boolInt(data.requireDeclaration, 1),
        watermark_mode: data.watermarkMode ?? "visible",
        canary_count: data.canaryCount ?? 0,
        requires_defense: boolInt(data.requiresDefense, 0),
        defense_policy: data.defensePolicy ?? "confirm",
        defense_sample_pct: data.defenseSamplePct ?? 25,
        weight_in_course: data.weightInCourse ?? 0
      });
      return shape(stmts.byId.get(id));
    },

    setStatus(id, status) {
      stmts.setStatus.run(status, id);
      return shape(stmts.byId.get(id));
    },

    publishResults(id) {
      stmts.publishResults.run(id);
      return shape(stmts.byId.get(id));
    },

    unpublishResults(id) {
      stmts.unpublishResults.run(id);
      return shape(stmts.byId.get(id));
    },

    setSebConfigKey(id, key) {
      stmts.setSebKey.run(key, id);
      return shape(stmts.byId.get(id));
    },
    remove: (id) => stmts.remove.run(id).changes > 0,

    setQuestions: db.transaction((assessmentId, questions) => {
      stmts.clearQuestions.run(assessmentId);
      questions.forEach((q, index) => {
        stmts.addQuestion.run(assessmentId, q.questionId, index, q.points ?? null);
      });
    }),
    listQuestions: (assessmentId) => stmts.listQuestions.all(assessmentId),

    setRules: db.transaction((assessmentId, rules) => {
      stmts.clearRules.run(assessmentId);
      rules.forEach((r, index) => {
        stmts.addRule.run(
          assessmentId,
          r.bankId,
          r.difficulty ?? null,
          r.topic ?? null,
          r.count,
          index
        );
      });
    }),
    listRules: (assessmentId) => stmts.listRules.all(assessmentId)
  };
}

module.exports = { createAssessmentRepo };
