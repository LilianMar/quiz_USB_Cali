"use strict";

const { matchPendingForAccount } = require("../lib/nameMatch");
const { ROLES } = require("../config/constants");

/**
 * Notas importadas que esperaban a que su dueno se registrara.
 *
 * EL PROBLEMA QUE RESUELVE
 *
 * Al subir las notas de un quiz en papel, parte de los estudiantes que lo
 * presentaron todavia no tenian cuenta. Sus filas quedaron en
 * `pending_external_grades`. Este servicio las aplica cuando esa persona
 * aparece, sin que la docente tenga que acordarse de reimportar el archivo.
 *
 * SE DISPARA AL MATRICULARSE, NO AL REGISTRARSE
 *
 * Una nota pendiente cuelga de una evaluacion, que cuelga de un curso. Hasta que
 * el estudiante no esta matriculado en ESE curso no hay forma legitima de
 * decidir que la nota es suya: dos personas pueden llamarse igual en cursos
 * distintos, y el curso es lo que desambigua.
 *
 * NUNCA ADIVINA
 *
 * El cruce lo hace `lib/nameMatch`, que devuelve null ante cualquier ambiguedad.
 * Una nota que no se resuelve sola no se pierde: sigue pendiente y la docente la
 * ve en su lista para asignarla a mano. Es preferible dejar trabajo manual que
 * ponerle a alguien la nota de otro.
 */

function createPendingGradesService({ db, auditRepo, logger }) {
  const stmts = {
    /** Pendientes sin resolver de las evaluaciones de un curso. */
    unresolvedForCourse: db.prepare(
      `SELECT p.*, a.title AS assessment_title
         FROM pending_external_grades p
         JOIN assessments a ON a.id = p.assessment_id
        WHERE a.course_id = ? AND p.resolved_at IS NULL`
    ),

    unresolvedForAssessment: db.prepare(
      `SELECT * FROM pending_external_grades
        WHERE assessment_id = ? AND resolved_at IS NULL
        ORDER BY source_name`
    ),

    /** Si la evaluacion ya tiene notas publicadas, la nueva sale publicada igual. */
    assessmentIsPublished: db.prepare(
      `SELECT COUNT(*) AS n FROM manual_gradings
        WHERE assessment_id = ? AND published_at IS NOT NULL`
    ),

    alreadyGraded: db.prepare(
      "SELECT id FROM manual_gradings WHERE assessment_id = ? AND student_id = ?"
    ),

    insertGrading: db.prepare(
      `INSERT INTO manual_gradings
         (assessment_id, student_id, attempt_id, status, final_grade, feedback,
          graded_at, published_at)
       VALUES (@assessment_id, @student_id, NULL, 'returned', @final_grade, @feedback,
               datetime('now'), @published_at)`
    ),

    markResolved: db.prepare(
      `UPDATE pending_external_grades
          SET student_id = ?, resolved_at = datetime('now')
        WHERE id = ?`
    ),

    courseOfGroup: db.prepare("SELECT course_id FROM course_groups WHERE id = ?")
  };

  /**
   * Aplica las notas pendientes que correspondan a un estudiante recien
   * matriculado en un curso.
   *
   * Es idempotente: si ya existe una calificacion manual para esa evaluacion y
   * ese estudiante, la pendiente se marca resuelta sin sobrescribir nada. Una
   * nota puesta a mano por la docente siempre gana sobre una importada.
   *
   * @returns {Array<{assessmentId, title, grade, how}>} lo aplicado
   */
  function resolveForStudent({ studentId, courseId, fullName }) {
    const pendings = stmts.unresolvedForCourse.all(courseId);
    if (pendings.length === 0) return [];

    const applied = [];

    const run = db.transaction(() => {
      // Se agrupa por evaluacion: una persona tiene como mucho UNA nota por
      // evaluacion, y cruzar contra el total mezclaria candidatos de quices
      // distintos.
      const byAssessment = new Map();
      for (const p of pendings) {
        if (!byAssessment.has(p.assessment_id)) byAssessment.set(p.assessment_id, []);
        byAssessment.get(p.assessment_id).push(p);
      }

      for (const [assessmentId, group] of byAssessment) {
        const hit = matchPendingForAccount(fullName, group);
        if (!hit) continue;

        const { pending, how } = hit;

        if (!stmts.alreadyGraded.get(assessmentId, studentId)) {
          const published =
            stmts.assessmentIsPublished.get(assessmentId).n > 0
              ? new Date().toISOString().replace("T", " ").slice(0, 19)
              : null;

          stmts.insertGrading.run({
            assessment_id: assessmentId,
            student_id: studentId,
            final_grade: pending.final_grade,
            feedback: pending.feedback,
            published_at: published
          });

          applied.push({
            assessmentId,
            title: pending.assessment_title,
            grade: pending.final_grade,
            how
          });
        }

        stmts.markResolved.run(studentId, pending.id);
      }
    });

    run();

    for (const a of applied) {
      auditRepo.record({
        actorId: studentId,
        actorRole: ROLES.STUDENT,
        action: "grade.pending_resolved",
        entityType: "assessment",
        entityId: a.assessmentId,
        newValue: { grade: a.grade, matchedBy: a.how }
      });
    }

    if (applied.length) {
      logger.info(
        { studentId, courseId, applied: applied.length },
        "Notas pendientes aplicadas al matricularse"
      );
    }

    return applied;
  }

  /** Igual, pero a partir del grupo en el que se acaba de matricular. */
  function resolveForEnrollment({ studentId, groupId, fullName }) {
    const row = stmts.courseOfGroup.get(groupId);
    if (!row) return [];
    return resolveForStudent({ studentId, courseId: row.course_id, fullName });
  }

  /** Lo que sigue esperando dueno, para que la docente lo vea y decida. */
  function listUnresolved(assessmentId) {
    return stmts.unresolvedForAssessment.all(assessmentId);
  }

  return { resolveForStudent, resolveForEnrollment, listUnresolved };
}

module.exports = { createPendingGradesService };
