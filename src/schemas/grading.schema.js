"use strict";

const { z } = require("zod");

/**
 * Calificacion manual e hibrida (Fase 3).
 *
 * Lo que NO aparece aqui es tan importante como lo que aparece: no hay campo
 * `finalGrade`. La nota final la calcula el servidor desde la rubrica, siempre.
 * Aceptarla del cliente seria el hallazgo C2 otra vez, en el modulo que decide
 * la nota que va al acta.
 */

const criterionSchema = z.object({
  name: z.string().trim().min(1, "Cada criterio necesita un nombre.").max(120),
  description: z.string().trim().max(500).optional().or(z.literal("")),
  maxPoints: z.coerce.number().positive("Los puntos deben ser mayores que cero.").max(1000)
});

const rubricSchema = z.object({
  name: z.string().trim().min(3, "El nombre de la rubrica es obligatorio.").max(150),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  isTemplate: z.boolean().default(false),
  criteria: z.array(criterionSchema).max(30).default([])
});

const gradeSchema = z.object({
  criterionScores: z
    .array(
      z.object({
        criterionId: z.coerce.number().int().positive(),
        points: z.coerce.number().min(0).max(1000),
        comment: z.string().trim().max(1000).optional().or(z.literal(""))
      })
    )
    .max(30)
    .default([]),

  // Solo se usa cuando la evaluacion no tiene rubrica: es el modo rapido para
  // transcribir lo que ya se califico en papel.
  directGrade: z.coerce.number().min(0).max(1000).nullable().optional(),

  feedback: z.string().trim().max(4000).optional().or(z.literal(""))
});

/**
 * Subida de un procedimiento.
 *
 * El archivo viaja en base64 dentro del JSON, no como multipart. Es menos
 * eficiente, pero evita añadir multer —una dependencia mas en la ruta que
 * recibe archivos de fuera— y el limite de 2 MB del cuerpo de Express ya acota
 * el tamano antes de que nada llegue a este esquema.
 */
const uploadSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  // ~14 MB en base64 ≈ 10 MB de archivo. El limite real lo aplica el servicio
  // de almacenamiento sobre los bytes ya decodificados.
  content: z.string().min(16).max(20_000_000),
  pageNumber: z.coerce.number().int().min(1).max(50).nullable().optional()
});

module.exports = { rubricSchema, gradeSchema, uploadSchema };
