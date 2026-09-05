#!/usr/bin/env node
"use strict";

/**
 * Genera secretos criptograficamente aleatorios para el archivo .env.
 *
 * No escribe nada en disco a proposito: imprime para copiar y pegar, de modo
 * que no se sobrescribe por accidente un .env en uso.
 */

const crypto = require("crypto");

const sessionSecret = crypto.randomBytes(48).toString("base64");
const appSalt = crypto.randomBytes(32).toString("base64");

process.stdout.write(
  [
    "",
    "Secretos generados. Copialos a tu archivo .env:",
    "",
    `SESSION_SECRET=${sessionSecret}`,
    `APP_SALT=${appSalt}`,
    "",
    "Advertencias:",
    "  - No los compartas ni los subas al repositorio.",
    "  - Cambiar SESSION_SECRET cierra todas las sesiones abiertas.",
    "  - Cambiar APP_SALT invalida la correlacion de las IP ya registradas.",
    "    Hazlo solo entre periodos academicos.",
    ""
  ].join("\n")
);
