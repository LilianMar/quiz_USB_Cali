"use strict";

const express = require("express");
const { requireStaff, requireAuth } = require("../middleware/auth");
const { notFound } = require("../lib/httpError");
const { toCsv } = require("../lib/csvSafe");
const { buildGradebook } = require("../services/gradebook/weighting");
const { round2 } = require("../lib/numbers");
const { summarizeGroup } = require("../services/gradebook/stats");

/**
 * Libro de calificaciones (Fase 5, Modulo 4).
 *
 * Responde dos preguntas sin abrir una hoja de calculo: como va este estudiante
 * y como va el grupo.
 *
 * CONTRATO DE SEGURIDAD:
 *
 *   - La docente ve su curso completo. Un estudiante ve SOLO lo suyo, y solo lo
 *     publicado.
 *   - La exportacion pasa por `csvSafe`: un estudiante llamado
 *     `=HYPERLINK("http://malo","Reclama")` no ejecuta nada al abrir el archivo.
 *   - El historial sale de `audit_log`, no de una copia paralela.
 */
function createGradebookRoutes({ gradebookRepo, auditRepo, guards }) {
  const router = express.Router();
  const { requireCourseOwner } = guards;

  /** Arma el libro. Compartido por la vista y la exportacion. */
  function build(courseId, groupId) {
    const course = gradebookRepo.findCourse(courseId);
    const scaleMax = course.grade_scale_max || 5;
    const passing = course.passing_grade ?? 3;

    const assessments = gradebookRepo.listAssessments(courseId, groupId);
    const students = gradebookRepo.listStudents(courseId, groupId);
    const gradesByStudent = gradebookRepo.gradesByStudent(courseId, groupId);

    const { weights, rows } = buildGradebook({
      students,
      assessments,
      gradesByStudent,
      scaleMax,
      passing
    });

    return { course, scaleMax, passing, assessments, rows, weights };
  }

  /* ================= Matriz ================= */

  router.get("/courses/:courseId/libro", requireCourseOwner, (req, res, next) => {
    try {
      const groupId = req.query.grupo ? Number(req.query.grupo) : null;
      const { course, scaleMax, passing, assessments, rows, weights } = build(
        req.course.id,
        groupId
      );

      res.json({
        course: {
          id: course.id,
          name: course.name,
          code: course.code,
          term: course.term_name,
          scaleMax,
          passing
        },
        groups: gradebookRepo.listGroups(course.id),
        weights,
        assessments: assessments.map((a) => ({
          id: a.id,
          title: a.title,
          kind: a.kind,
          status: a.status,
          weight: a.weight
        })),
        rows,
        stats: summarizeGroup(
          rows.map((r) => r.current),
          { scaleMax, passing }
        ),
        note:
          "«Actual» es cómo va cada estudiante con lo cursado hasta hoy. " +
          "«Proyectada» cuenta como cero lo que todavía falta: sirve de aviso, no de nota."
      });
    } catch (error) {
      next(error);
    }
  });

  /* ================= Exportacion ================= */

  router.get("/courses/:courseId/libro.csv", requireCourseOwner, (req, res, next) => {
    try {
      const groupId = req.query.grupo ? Number(req.query.grupo) : null;
      const { course, assessments, rows, weights } = build(req.course.id, groupId);

      const header = [
        "Estudiante",
        ...assessments.map((a) => `${a.title} (${round2(a.weight)}%)`),
        "Definitiva",
        "Proyectada",
        "% cursado",
        "Estado"
      ];

      const body = rows.map((row) => [
        row.studentName,
        ...row.cells.map((cell) =>
          cell.status === "graded" ? String(cell.grade ?? "") : ""
        ),
        row.current ?? "",
        row.projected ?? "",
        `${row.coverage}%`,
        row.passing === null ? "Sin evaluar" : row.passing ? "Aprueba" : "No aprueba"
      ]);

      // Si los pesos no suman 100 % la exportacion lo dice EN el archivo. Un
      // CSV se abre meses despues y fuera de contexto; el aviso de la pantalla
      // no viaja con el.
      if (!weights.ok) {
        body.push([], [`AVISO: ${weights.warning}`]);
      }

      auditRepo.recordFromRequest(req, {
        action: "gradebook.exported",
        entityType: "course",
        entityId: course.id,
        newValue: { students: rows.length, assessments: assessments.length, groupId }
      });

      const nombre = `libro-${course.code || course.id}${groupId ? `-grupo${groupId}` : ""}.csv`;

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${nombre}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(toCsv(header, body));
    } catch (error) {
      next(error);
    }
  });

  /* ================= Historial ================= */

  /**
   * Historial de cambios de una nota.
   *
   * Es lo que sostiene una reclamacion: quien cambio que y cuando. Sale de
   * `audit_log`, que ya venia registrando desde la Fase 0.
   */
  router.get(
    "/assessments/:assessmentId/historial",
    requireStaff(),
    (req, res, next) => {
      try {
        const studentId = req.query.estudiante ? Number(req.query.estudiante) : null;
        const rows = gradebookRepo.history(Number(req.params.assessmentId), studentId);

        res.json(
          rows.map((row) => ({
            id: row.id,
            action: row.action,
            actor: row.actor_name,
            at: row.occurred_at,
            from: safeParse(row.old_value),
            to: safeParse(row.new_value)
          }))
        );
      } catch (error) {
        next(error);
      }
    }
  );

  /* ================= Vista del estudiante ================= */

  /**
   * Sus notas y de donde sale cada punto.
   *
   * Solo lo PUBLICADO. Y con el desglose completo: en una evaluacion 20/80, ver
   * «3,0» sin saber que 0,6 vino de la respuesta y 2,4 del procedimiento es lo
   * que genera la mitad de las reclamaciones.
   */
  router.get("/my/libro", requireAuth, (req, res, next) => {
    try {
      const rows = gradebookRepo
        .listForStudent(req.session.userId)
        .filter((row) => row.published);

      // Peso total del curso, incluidas las evaluaciones que aun no se han
      // aplicado. Sin esto el "porcentaje cursado" saldria siempre 100 %.
      const totalWeights = gradebookRepo.totalWeightByCourse(req.session.userId);

      const byCourse = new Map();

      for (const row of rows) {
        if (!byCourse.has(row.course_id)) {
          byCourse.set(row.course_id, {
            courseId: row.course_id,
            courseName: row.course_name,
            scaleMax: row.grade_scale_max || 5,
            passing: row.passing_grade ?? 3,
            entries: []
          });
        }

        byCourse.get(row.course_id).entries.push({
          assessmentId: row.assessment_id,
          title: row.title,
          kind: row.kind,
          weight: row.weight,
          grade: row.grade,
          feedback: row.feedback,
          breakdown: row.formula_snapshot
            ? safeParse(row.formula_snapshot)?.explanation ?? null
            : null
        });
      }

      const courses = [...byCourse.values()].map((course) => {
        const { rows: computed } = buildGradebook({
          students: [{ id: req.session.userId, name: "" }],
          assessments: course.entries.map((e) => ({ id: e.assessmentId, weight: e.weight })),
          gradesByStudent: new Map([
            [
              req.session.userId,
              new Map(course.entries.map((e) => [e.assessmentId, { grade: e.grade, published: true }]))
            ]
          ]),
          scaleMax: course.scaleMax,
          passing: course.passing
        });

        const totalWeight = totalWeights.get(course.courseId) || 0;
        const publishedWeight = course.entries.reduce((sum, e) => sum + (e.weight || 0), 0);

        return {
          ...course,
          current: computed[0].current,
          totalWeight,
          // Cuanto del curso lleva calificado, sobre el peso TOTAL configurado.
          coverage: totalWeight > 0 ? Math.round((publishedWeight / totalWeight) * 100) : 0
        };
      });

      res.json({
        courses,
        note:
          "Solo aparecen las notas publicadas. «Actual» es tu promedio con lo " +
          "cursado hasta hoy, no la definitiva del curso."
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

/** JSON que puede venir mal formado desde la base: nunca debe tumbar la ruta. */
function safeParse(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

module.exports = { createGradebookRoutes };
