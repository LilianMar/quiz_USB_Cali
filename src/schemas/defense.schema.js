"use strict";

const { z } = require("zod");

/**
 * Sustentacion en clase (Fase 2E).
 *
 * `defenseGrade` solo se exige con la politica ponderada. El servicio vuelve a
 * comprobarlo —el esquema no puede saber que politica quedo congelada en la
 * ficha— pero validarlo aqui evita que un numero absurdo llegue al calculo.
 */
const defenseResolveSchema = z.object({
  outcome: z.enum(["confirmed", "partial", "not_confirmed", "absent"]),
  observation: z.string().trim().max(2000).optional().or(z.literal("")),
  defenseGrade: z.coerce.number().min(0).max(100).nullable().optional()
});

const defenseSelectSchema = z.object({
  // Intentos que la docente anade a mano al muestreo.
  manual: z.array(z.coerce.number().int().positive()).max(200).default([])
});

module.exports = { defenseResolveSchema, defenseSelectSchema };
