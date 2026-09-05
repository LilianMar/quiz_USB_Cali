"use strict";

/**
 * Calificacion manual e hibrida (Fase 3, Modulo 3).
 *
 * Una fila de `manual_gradings` por estudiante y evaluacion. Se crean por lote
 * al abrir la evaluacion —una por matriculado— para que la lista de trabajo
 * exista desde el principio y se vea de un vistazo a quien falta.
 */
function createGradingRepo(db) {
  const stmts = {
    /* --- Rubricas --- */
    insertRubric: db.prepare(`
      INSERT INTO rubrics (course_id, name, description, is_template)
      VALUES (@course_id, @name, @description, @is_template)
    `),
    rubricById: db.prepare("SELECT * FROM rubrics WHERE id = ?"),
    rubricWithCourse: db.prepare(`
      SELECT r.*, c.teacher_id, c.grade_scale_max
      FROM rubrics r JOIN courses c ON c.id = r.course_id
      WHERE r.id = ?
    `),
    listRubrics: db.prepare(`
      SELECT r.*, (SELECT COUNT(*) FROM rubric_criteria k WHERE k.rubric_id = r.id) AS criteria_count,
             (SELECT COALESCE(SUM(k.max_points), 0) FROM rubric_criteria k WHERE k.rubric_id = r.id) AS total_points
      FROM rubrics r
      WHERE r.course_id = ?
      ORDER BY r.is_template DESC, r.name
    `),
    updateRubric: db.prepare(`
      UPDATE rubrics SET name = @name, description = @description, is_template = @is_template
      WHERE id = @id
    `),
    deleteRubric: db.prepare("DELETE FROM rubrics WHERE id = ?"),

    clearCriteria: db.prepare("DELETE FROM rubric_criteria WHERE rubric_id = ?"),
    insertCriterion: db.prepare(`
      INSERT INTO rubric_criteria (rubric_id, name, description, max_points, position)
      VALUES (?, ?, ?, ?, ?)
    `),
    listCriteria: db.prepare(
      "SELECT * FROM rubric_criteria WHERE rubric_id = ? ORDER BY position, id"
    ),

    /* --- Fichas de calificacion --- */
    insertGrading: db.prepare(`
      INSERT INTO manual_gradings (assessment_id, student_id, attempt_id, status, answer_grade)
      VALUES (@assessment_id, @student_id, @attempt_id, 'pending', @answer_grade)
      ON CONFLICT (assessment_id, student_id) DO UPDATE SET
        attempt_id = COALESCE(excluded.attempt_id, manual_gradings.attempt_id),
        answer_grade = COALESCE(excluded.answer_grade, manual_gradings.answer_grade),
        updated_at = datetime('now')
    `),
    gradingById: db.prepare("SELECT * FROM manual_gradings WHERE id = ?"),
    gradingWithContext: db.prepare(`
      SELECT g.*, u.full_name AS student_name, u.email AS student_email,
             a.title AS assessment_title, a.kind, a.answer_weight, a.procedure_weight,
             a.missing_procedure_policy, a.rubric_id, a.course_id,
             c.teacher_id, c.grade_scale_max
      FROM manual_gradings g
      JOIN users u ON u.id = g.student_id
      JOIN assessments a ON a.id = g.assessment_id
      JOIN courses c ON c.id = a.course_id
      WHERE g.id = ?
    `),
    listForAssessment: db.prepare(`
      SELECT g.*, u.full_name AS student_name, u.email AS student_email,
             (SELECT COUNT(*) FROM attachments t WHERE t.manual_grading_id = g.id) AS attachment_count
      FROM manual_gradings g
      JOIN users u ON u.id = g.student_id
      WHERE g.assessment_id = ?
      ORDER BY u.full_name
    `),
    forStudent: db.prepare(`
      SELECT g.*, a.title AS assessment_title, a.kind, a.answer_weight, a.procedure_weight,
             a.rubric_id, c.name AS course_name, c.grade_scale_max
      FROM manual_gradings g
      JOIN assessments a ON a.id = g.assessment_id
      JOIN courses c ON c.id = a.course_id
      WHERE g.student_id = ? AND g.published_at IS NOT NULL
      ORDER BY g.published_at DESC
    `),
    findForStudent: db.prepare(
      "SELECT * FROM manual_gradings WHERE assessment_id = ? AND student_id = ?"
    ),

    saveGrade: db.prepare(`
      UPDATE manual_gradings
      SET status = @status, procedure_raw = @procedure_raw, procedure_max = @procedure_max,
          procedure_grade = @procedure_grade, answer_grade = @answer_grade,
          final_grade = @final_grade, formula_snapshot = @formula_snapshot,
          feedback = @feedback, graded_by = @graded_by, graded_at = datetime('now'),
          updated_at = datetime('now')
      WHERE id = @id
    `),

    publish: db.prepare(`
      UPDATE manual_gradings SET published_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ? AND status = 'graded'
    `),
    unpublish: db.prepare(
      "UPDATE manual_gradings SET published_at = NULL, updated_at = datetime('now') WHERE id = ?"
    ),
    publishAll: db.prepare(`
      UPDATE manual_gradings SET published_at = datetime('now'), updated_at = datetime('now')
      WHERE assessment_id = ? AND status = 'graded' AND published_at IS NULL
    `),

    /* --- Puntajes por criterio --- */
    clearScores: db.prepare("DELETE FROM criterion_scores WHERE manual_grading_id = ?"),
    insertScore: db.prepare(`
      INSERT INTO criterion_scores (manual_grading_id, criterion_id, points, comment)
      VALUES (?, ?, ?, ?)
    `),
    listScores: db.prepare("SELECT * FROM criterion_scores WHERE manual_grading_id = ?"),

    /* --- Adjuntos --- */
    insertAttachment: db.prepare(`
      INSERT INTO attachments (manual_grading_id, storage_key, original_name, mime_type,
                               size_bytes, sha256, page_number, uploaded_by)
      VALUES (@manual_grading_id, @storage_key, @original_name, @mime_type,
              @size_bytes, @sha256, @page_number, @uploaded_by)
    `),
    attachmentById: db.prepare(`
      SELECT t.*, g.assessment_id, g.student_id, a.course_id, c.teacher_id
      FROM attachments t
      JOIN manual_gradings g ON g.id = t.manual_grading_id
      JOIN assessments a ON a.id = g.assessment_id
      JOIN courses c ON c.id = a.course_id
      WHERE t.id = ?
    `),
    listAttachments: db.prepare(
      "SELECT * FROM attachments WHERE manual_grading_id = ? ORDER BY page_number, id"
    ),
    deleteAttachment: db.prepare("DELETE FROM attachments WHERE id = ?"),
    nextPage: db.prepare(
      "SELECT COALESCE(MAX(page_number), 0) + 1 AS n FROM attachments WHERE manual_grading_id = ?"
    ),

    /** Duplicados: dos estudiantes que entregan exactamente la misma foto. */
    sameHash: db.prepare(`
      SELECT t.id, t.manual_grading_id, u.full_name AS student_name
      FROM attachments t
      JOIN manual_gradings g ON g.id = t.manual_grading_id
      JOIN users u ON u.id = g.student_id
      WHERE t.sha256 = ? AND g.assessment_id = ? AND t.manual_grading_id <> ?
    `),

    summary: db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'graded' THEN 1 ELSE 0 END) AS graded,
        SUM(CASE WHEN published_at IS NOT NULL THEN 1 ELSE 0 END) AS published,
        SUM(CASE WHEN (SELECT COUNT(*) FROM attachments t WHERE t.manual_grading_id = manual_gradings.id) = 0
                 THEN 1 ELSE 0 END) AS without_procedure
      FROM manual_gradings WHERE assessment_id = ?
    `)
  };

  const saveRubric = db.transaction((rubricId, criteria) => {
    stmts.clearCriteria.run(rubricId);
    criteria.forEach((c, i) => {
      stmts.insertCriterion.run(rubricId, c.name, c.description ?? null, c.maxPoints, i);
    });
  });

  const saveScores = db.transaction((gradingId, scores) => {
    stmts.clearScores.run(gradingId);
    for (const s of scores) {
      stmts.insertScore.run(gradingId, s.criterionId, s.points, s.comment ?? null);
    }
  });

  return {
    /* --- Rubricas --- */
    createRubric(data) {
      const info = stmts.insertRubric.run({
        course_id: data.courseId,
        name: data.name,
        description: data.description ?? null,
        is_template: data.isTemplate ? 1 : 0
      });
      const id = info.lastInsertRowid;
      if (data.criteria) saveRubric(id, data.criteria);
      return stmts.rubricById.get(id);
    },

    findRubric: (id) => stmts.rubricById.get(id) || null,
    findRubricWithCourse: (id) => stmts.rubricWithCourse.get(id) || null,
    listRubrics: (courseId) => stmts.listRubrics.all(courseId),
    listCriteria: (rubricId) => stmts.listCriteria.all(rubricId),

    updateRubric(id, data) {
      stmts.updateRubric.run({
        id,
        name: data.name,
        description: data.description ?? null,
        is_template: data.isTemplate ? 1 : 0
      });
      if (data.criteria) saveRubric(id, data.criteria);
      return stmts.rubricById.get(id);
    },

    deleteRubric: (id) => stmts.deleteRubric.run(id),

    /* --- Fichas --- */
    upsertGrading: (data) =>
      stmts.insertGrading.run({
        assessment_id: data.assessmentId,
        student_id: data.studentId,
        attempt_id: data.attemptId ?? null,
        answer_grade: data.answerGrade ?? null
      }),

    findGrading: (id) => stmts.gradingById.get(id) || null,
    findGradingWithContext: (id) => stmts.gradingWithContext.get(id) || null,
    listForAssessment: (assessmentId) => stmts.listForAssessment.all(assessmentId),
    listPublishedForStudent: (studentId) => stmts.forStudent.all(studentId),
    findForStudent: (assessmentId, studentId) =>
      stmts.findForStudent.get(assessmentId, studentId) || null,
    summary: (assessmentId) => stmts.summary.get(assessmentId),

    saveGrade(id, data) {
      stmts.saveGrade.run({
        id,
        status: data.status,
        procedure_raw: data.procedureRaw ?? null,
        procedure_max: data.procedureMax ?? null,
        procedure_grade: data.procedureGrade ?? null,
        answer_grade: data.answerGrade ?? null,
        final_grade: data.finalGrade ?? null,
        formula_snapshot: JSON.stringify(data.formulaSnapshot || {}),
        feedback: data.feedback ?? null,
        graded_by: data.gradedBy
      });
      return stmts.gradingById.get(id);
    },

    saveScores,
    listScores: (gradingId) => stmts.listScores.all(gradingId),

    publish: (id) => stmts.publish.run(id),
    unpublish: (id) => stmts.unpublish.run(id),
    publishAll: (assessmentId) => stmts.publishAll.run(assessmentId).changes,

    /* --- Adjuntos --- */
    addAttachment(data) {
      const page = data.pageNumber ?? stmts.nextPage.get(data.manualGradingId).n;
      const info = stmts.insertAttachment.run({
        manual_grading_id: data.manualGradingId,
        storage_key: data.storageKey,
        original_name: data.originalName,
        mime_type: data.mimeType,
        size_bytes: data.sizeBytes,
        sha256: data.sha256,
        page_number: page,
        uploaded_by: data.uploadedBy
      });
      return { id: info.lastInsertRowid, pageNumber: page };
    },

    findAttachment: (id) => stmts.attachmentById.get(id) || null,
    listAttachments: (gradingId) => stmts.listAttachments.all(gradingId),
    deleteAttachment: (id) => stmts.deleteAttachment.run(id),
    findDuplicates: (sha256, assessmentId, gradingId) =>
      stmts.sameHash.all(sha256, assessmentId, gradingId)
  };
}

module.exports = { createGradingRepo };
