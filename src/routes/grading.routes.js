"use strict";

const express = require("express");
const { validate } = require("../middleware/validate");
const { requireStaff, requireAuth } = require("../middleware/auth");
const { notFound, badRequest, forbidden } = require("../lib/httpError");
const { rubricSchema, gradeSchema, uploadSchema } = require("../schemas/grading.schema");
const { safeFileName } = require("../services/grading/storage");

/**
 * Calificacion manual e hibrida (Fase 3, Modulo 3).
 *
 * CONTRATO DE SEGURIDAD DE ESTE ARCHIVO
 *
 *   - La nota final NUNCA llega del cliente: se calcula en el servidor desde la
 *     rubrica guardada (hallazgo C2 aplicado al modulo que decide el acta).
 *   - Los adjuntos son fotos de examenes con el nombre y la letra de un
 *     estudiante. Se sirven SOLO por esta ruta, autenticada, y nunca como
 *     estatico.
 *   - Un estudiante puede ver su propio procedimiento y su propia nota; el de
 *     otro, no. Se comprueba en cada acceso, no al listar.
 */
function createGradingRoutes({
  gradingRepo,
  assessmentRepo,
  courseRepo,
  gradingService,
  storage,
  auditRepo,
  guards
}) {
  const router = express.Router();
  const { requireCourseOwner } = guards;

  function ownedAssessment(req, _res, next) {
    const assessment = assessmentRepo.findWithCourse(Number(req.params.assessmentId));
    if (!assessment || assessment.teacher_id !== req.session.userId) {
      return next(notFound("Evaluacion no encontrada."));
    }
    req.assessment = assessment;
    next();
  }

  /** Resuelve :gradingId comprobando que la materia sea de esta docente. */
  function ownedGrading(req, _res, next) {
    const grading = gradingRepo.findGradingWithContext(Number(req.params.gradingId));
    if (!grading || grading.teacher_id !== req.session.userId) {
      return next(notFound("Ficha de calificacion no encontrada."));
    }
    req.grading = grading;
    next();
  }

  /* ================= Rubricas ================= */

  router.get("/courses/:courseId/rubricas", requireCourseOwner, (req, res, next) => {
    try {
      res.json(
        gradingRepo.listRubrics(req.course.id).map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          isTemplate: Boolean(r.is_template),
          criteriaCount: r.criteria_count,
          totalPoints: r.total_points
        }))
      );
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/courses/:courseId/rubricas",
    requireCourseOwner,
    validate({ body: rubricSchema }),
    (req, res, next) => {
      try {
        const rubric = gradingRepo.createRubric({
          courseId: req.course.id,
          ...req.body,
          description: req.body.description || null
        });

        auditRepo.recordFromRequest(req, {
          action: "rubric.created",
          entityType: "rubric",
          entityId: rubric.id,
          newValue: { name: rubric.name, criteria: req.body.criteria.length }
        });

        res.status(201).json(shapeRubric(rubric, gradingRepo.listCriteria(rubric.id)));
      } catch (error) {
        next(error);
      }
    }
  );

  router.get("/rubricas/:rubricId", requireStaff(), (req, res, next) => {
    try {
      const rubric = gradingRepo.findRubricWithCourse(Number(req.params.rubricId));
      if (!rubric || rubric.teacher_id !== req.session.userId) {
        throw notFound("Rubrica no encontrada.");
      }
      res.json(shapeRubric(rubric, gradingRepo.listCriteria(rubric.id)));
    } catch (error) {
      next(error);
    }
  });

  router.put(
    "/rubricas/:rubricId",
    requireStaff(),
    validate({ body: rubricSchema }),
    (req, res, next) => {
      try {
        const rubric = gradingRepo.findRubricWithCourse(Number(req.params.rubricId));
        if (!rubric || rubric.teacher_id !== req.session.userId) {
          throw notFound("Rubrica no encontrada.");
        }

        const updated = gradingRepo.updateRubric(rubric.id, {
          ...req.body,
          description: req.body.description || null
        });

        auditRepo.recordFromRequest(req, {
          action: "rubric.updated",
          entityType: "rubric",
          entityId: rubric.id,
          oldValue: { name: rubric.name },
          newValue: { name: updated.name, criteria: req.body.criteria.length }
        });

        res.json(shapeRubric(updated, gradingRepo.listCriteria(rubric.id)));
      } catch (error) {
        next(error);
      }
    }
  );

  /* ================= Lista de trabajo ================= */

  router.post(
    "/assessments/:assessmentId/calificaciones/generar",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        if (!["manual", "hybrid"].includes(req.assessment.kind)) {
          throw badRequest(
            "Solo las evaluaciones manuales o hibridas tienen calificacion por rubrica."
          );
        }

        res.status(201).json(
          gradingService.createBatch({
            assessment: req.assessment,
            actorId: req.session.userId
          })
        );
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    "/assessments/:assessmentId/calificaciones",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        const rows = gradingRepo.listForAssessment(req.assessment.id);
        const criteria = req.assessment.rubric_id
          ? gradingRepo.listCriteria(req.assessment.rubric_id)
          : [];

        res.json({
          assessment: {
            id: req.assessment.id,
            title: req.assessment.title,
            kind: req.assessment.kind,
            answerWeight: req.assessment.answer_weight,
            procedureWeight: req.assessment.procedure_weight,
            missingProcedurePolicy: req.assessment.missing_procedure_policy,
            scaleMax: req.assessment.grade_scale_max,
            rubricId: req.assessment.rubric_id
          },
          criteria: criteria.map(shapeCriterion),
          summary: gradingRepo.summary(req.assessment.id),
          gradings: rows.map(shapeGrading)
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ================= Una ficha ================= */

  router.get("/calificaciones/:gradingId", requireStaff(), ownedGrading, (req, res, next) => {
    try {
      const criteria = req.grading.rubric_id
        ? gradingRepo.listCriteria(req.grading.rubric_id)
        : [];

      res.json({
        ...shapeGrading(req.grading),
        assessmentTitle: req.grading.assessment_title,
        kind: req.grading.kind,
        scaleMax: req.grading.grade_scale_max,
        answerWeight: req.grading.answer_weight,
        procedureWeight: req.grading.procedure_weight,
        criteria: criteria.map(shapeCriterion),
        scores: gradingRepo.listScores(req.grading.id).map((s) => ({
          criterionId: s.criterion_id,
          points: s.points,
          comment: s.comment
        })),
        attachments: gradingRepo.listAttachments(req.grading.id).map(shapeAttachment),
        // Respuestas en linea, para la vista dividida.
        onlineAnswers: req.grading.attempt_id
          ? gradingService.describeOnlineAnswers(req.grading.attempt_id)
          : null
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/calificaciones/:gradingId",
    requireStaff(),
    ownedGrading,
    validate({ body: gradeSchema }),
    (req, res, next) => {
      try {
        const { grading, result } = gradingService.grade({
          gradingId: req.grading.id,
          criterionScores: req.body.criterionScores,
          directGrade: req.body.directGrade ?? null,
          feedback: req.body.feedback || null,
          actorId: req.session.userId
        });

        res.json({ grading: shapeGrading(grading), explanation: result.explanation });
      } catch (error) {
        next(error);
      }
    }
  );

  /* ================= Publicacion ================= */

  router.post(
    "/calificaciones/:gradingId/publicar",
    requireStaff(),
    ownedGrading,
    (req, res, next) => {
      try {
        const grading = gradingService.publish({
          gradingId: req.grading.id,
          actorId: req.session.userId
        });
        res.json(shapeGrading(grading));
      } catch (error) {
        next(error);
      }
    }
  );

  router.delete(
    "/calificaciones/:gradingId/publicar",
    requireStaff(),
    ownedGrading,
    (req, res, next) => {
      try {
        const grading = gradingService.unpublish({
          gradingId: req.grading.id,
          actorId: req.session.userId
        });
        res.json(shapeGrading(grading));
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/assessments/:assessmentId/calificaciones/publicar",
    requireStaff(),
    ownedAssessment,
    (req, res, next) => {
      try {
        res.json(
          gradingService.publishAll({
            assessment: req.assessment,
            actorId: req.session.userId
          })
        );
      } catch (error) {
        next(error);
      }
    }
  );

  /* ================= Adjuntos ================= */

  router.post(
    "/calificaciones/:gradingId/adjuntos",
    requireStaff(),
    ownedGrading,
    validate({ body: uploadSchema }),
    (req, res, next) => {
      try {
        let buffer;
        try {
          buffer = Buffer.from(req.body.content, "base64");
        } catch {
          throw badRequest("El archivo no se pudo decodificar.");
        }

        let saved;
        try {
          // Aqui se comprueba el tipo REAL por los primeros bytes y el tamano
          // sobre los bytes ya decodificados, no sobre lo que diga el cliente.
          saved = storage.save(buffer, {
            originalName: req.body.fileName,
            uploadedBy: req.session.userId
          });
        } catch (error) {
          throw badRequest(error.message);
        }

        const attachment = gradingRepo.addAttachment({
          manualGradingId: req.grading.id,
          pageNumber: req.body.pageNumber ?? null,
          ...saved
        });

        // Dos estudiantes que entregan exactamente la misma foto: puede ser un
        // error al asignar las paginas, o puede ser que uno fotografio la hoja
        // del otro. Se informa; no se bloquea ni se acusa.
        const duplicates = gradingRepo.findDuplicates(
          saved.sha256,
          req.grading.assessment_id,
          req.grading.id
        );

        auditRepo.recordFromRequest(req, {
          action: "attachment.uploaded",
          entityType: "manual_grading",
          entityId: req.grading.id,
          newValue: {
            attachmentId: attachment.id,
            sizeBytes: saved.sizeBytes,
            duplicates: duplicates.length
          }
        });

        res.status(201).json({
          id: attachment.id,
          pageNumber: attachment.pageNumber,
          originalName: saved.originalName,
          mimeType: saved.mimeType,
          sizeBytes: saved.sizeBytes,
          duplicateOf: duplicates.map((d) => d.student_name)
        });
      } catch (error) {
        next(error);
      }
    }
  );

  /**
   * Descarga un adjunto.
   *
   * Es la UNICA via de acceso: los archivos viven fuera del webroot y
   * express.static no los ve. La comprobacion de permiso ocurre aqui, en cada
   * peticion, y no al listar — porque el identificador es adivinable y listar no
   * es lo que protege.
   */
  router.get("/adjuntos/:attachmentId", requireAuth, (req, res, next) => {
    try {
      const attachment = gradingRepo.findAttachment(Number(req.params.attachmentId));
      if (!attachment) throw notFound("Adjunto no encontrado.");

      const esDocente = attachment.teacher_id === req.session.userId;
      const esSuyo = attachment.student_id === req.session.userId;

      if (!esDocente && !esSuyo) {
        // 404 y no 403: confirmar que existe ya diria que hay un procedimiento
        // cargado para ese estudiante.
        throw notFound("Adjunto no encontrado.");
      }

      // El estudiante solo ve su procedimiento si la nota ya se publico. Antes
      // de eso, la hoja esta en revision y mostrarla invita a discutirla a
      // mitad de la calificacion.
      if (esSuyo && !esDocente) {
        const grading = gradingRepo.findGrading(attachment.manual_grading_id);
        if (!grading || !grading.published_at) {
          throw forbidden("Tu procedimiento estara disponible cuando se publique la nota.");
        }
      }

      if (!storage.exists(attachment.storage_key)) {
        throw notFound("El archivo ya no esta disponible.");
      }

      res.setHeader("Content-Type", attachment.mime_type);
      res.setHeader("X-Content-Type-Options", "nosniff");
      // `inline` para poder verlo en la pantalla dividida sin descargarlo. El
      // nombre va saneado: uno con comillas o saltos de linea permitiria
      // inyectar cabeceras.
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${safeFileName(attachment.original_name)}"`
      );
      res.setHeader("Cache-Control", "private, no-store");

      res.send(storage.read(attachment.storage_key));
    } catch (error) {
      next(error);
    }
  });

  router.delete("/adjuntos/:attachmentId", requireStaff(), (req, res, next) => {
    try {
      const attachment = gradingRepo.findAttachment(Number(req.params.attachmentId));
      if (!attachment || attachment.teacher_id !== req.session.userId) {
        throw notFound("Adjunto no encontrado.");
      }

      gradingRepo.deleteAttachment(attachment.id);
      storage.remove(attachment.storage_key);

      auditRepo.recordFromRequest(req, {
        action: "attachment.deleted",
        entityType: "manual_grading",
        entityId: attachment.manual_grading_id,
        oldValue: { attachmentId: attachment.id, originalName: attachment.original_name }
      });

      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  /* ================= Vista del estudiante ================= */

  router.get("/my/calificaciones", requireAuth, (req, res, next) => {
    try {
      const rows = gradingRepo.listPublishedForStudent(req.session.userId);

      res.json(
        rows.map((g) => ({
          id: g.id,
          assessmentTitle: g.assessment_title,
          courseName: g.course_name,
          kind: g.kind,
          finalGrade: g.final_grade,
          answerGrade: g.answer_grade,
          procedureGrade: g.procedure_grade,
          scaleMax: g.grade_scale_max,
          feedback: g.feedback,
          publishedAt: g.published_at,
          // Se muestra como se compuso la nota. Que el estudiante entienda de
          // donde sale evita la mitad de las reclamaciones.
          breakdown: g.formula_snapshot ? JSON.parse(g.formula_snapshot).explanation : null,
          // Los puntajes se leen UNA vez por ficha y se indexan. Antes se
          // consultaban dentro del map de criterios, o sea una consulta por
          // criterio devolviendo siempre lo mismo. Ver PLAN.md, H-052.
          criteria: shapeStudentCriteria(gradingRepo, g),
          attachments: gradingRepo.listAttachments(g.id).map((a) => ({
            id: a.id,
            pageNumber: a.page_number
          }))
        }))
      );
    } catch (error) {
      next(error);
    }
  });

  return router;
}

/* ---------------- Formas de salida ---------------- */

function shapeRubric(rubric, criteria) {
  return {
    id: rubric.id,
    courseId: rubric.course_id,
    name: rubric.name,
    description: rubric.description,
    isTemplate: Boolean(rubric.is_template),
    criteria: criteria.map(shapeCriterion),
    totalPoints: criteria.reduce((sum, c) => sum + c.max_points, 0)
  };
}

/**
 * Criterios de una ficha con su puntaje, para la vista del estudiante.
 *
 * Los puntajes se leen una sola vez y se indexan por criterio. Es lo que evita
 * repetir la misma consulta por cada fila de la rubrica.
 */
function shapeStudentCriteria(gradingRepo, grading) {
  if (!grading.rubric_id) return [];

  const scores = new Map(
    gradingRepo.listScores(grading.id).map((s) => [s.criterion_id, s])
  );

  return gradingRepo.listCriteria(grading.rubric_id).map((c) => {
    const score = scores.get(c.id);
    return {
      name: c.name,
      maxPoints: c.max_points,
      points: score ? score.points : null,
      comment: score ? score.comment : null
    };
  });
}

function shapeCriterion(c) {
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    maxPoints: c.max_points,
    position: c.position
  };
}

function shapeGrading(g) {
  return {
    id: g.id,
    assessmentId: g.assessment_id,
    studentId: g.student_id,
    studentName: g.student_name,
    status: g.status,
    answerGrade: g.answer_grade,
    procedureRaw: g.procedure_raw,
    procedureMax: g.procedure_max,
    procedureGrade: g.procedure_grade,
    finalGrade: g.final_grade,
    feedback: g.feedback,
    attachmentCount: g.attachment_count,
    publishedAt: g.published_at,
    gradedAt: g.graded_at
  };
}

function shapeAttachment(a) {
  return {
    id: a.id,
    pageNumber: a.page_number,
    originalName: a.original_name,
    mimeType: a.mime_type,
    sizeBytes: a.size_bytes
  };
}

module.exports = { createGradingRoutes };
