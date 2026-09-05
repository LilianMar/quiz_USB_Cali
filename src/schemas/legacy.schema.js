"use strict";

const { z } = require("zod");

/**
 * Lo unico que sobrevive del quiz anterior.
 *
 * `submitSchema` y `nameOnlySchema` se eliminaron con los endpoints que
 * validaban (H-029). `loginSchema` y `personName` vivian aqui duplicados: la
 * version en uso es la de core.schema.js, que exige correo ademas de clave.
 */
const idSchema = z.object({ id: z.coerce.number().int().positive() });

module.exports = { idSchema };
