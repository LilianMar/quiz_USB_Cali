"use strict";

const pino = require("pino");

/**
 * Logger estructurado.
 *
 * La redaccion de campos sensibles no es opcional: sin ella, un log de una
 * peticion de login deja la contrasena en texto plano en disco (hallazgo M3).
 */
const REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  "req.body.password",
  "req.body.currentPassword",
  "req.body.newPassword",
  "req.body.token",
  "res.headers['set-cookie']",
  "password",
  "passwordHash",
  "password_hash",
  "token",
  "secret"
];

/**
 * ¿Esta disponible pino-pretty?
 *
 * Es una devDependency: embellece el log en desarrollo y no se instala en
 * produccion (`npm ci --omit=dev`). Pino no lo comprueba —falla al arrancar con
 * "unable to determine transport target"— y eso convertia un detalle cosmetico
 * del registro en que el servidor no levantara. Se descubrio al ejecutar la
 * imagen de Docker en modo desarrollo. Ver PLAN.md, H-059.
 */
function prettyDisponible() {
  try {
    require.resolve("pino-pretty");
    return true;
  } catch {
    return false;
  }
}

function createLogger(config) {
  // Sin pino-pretty se cae a JSON, que es lo que se quiere en produccion de
  // todos modos. El servidor arranca siempre; lo unico que se pierde es el
  // color.
  const bonito = !config.isProduction && prettyDisponible();

  return pino({
    level: config.isTest ? "silent" : config.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: "[redactado]" },
    base: { env: config.NODE_ENV },
    timestamp: pino.stdTimeFunctions.isoTime,
    transport: bonito
      ? {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "HH:MM:ss", ignore: "pid,hostname,env" }
        }
      : undefined
  });
}

module.exports = { createLogger, REDACT_PATHS };
