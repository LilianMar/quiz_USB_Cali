"use strict";

/**
 * Configuracion de la aplicacion, validada al arrancar.
 *
 * Regla de oro: no hay valores por defecto para secretos. Si falta un secreto
 * el proceso termina con un mensaje claro en vez de arrancar en un estado
 * inseguro. Esto es lo que cierra los hallazgos C3 y C4 de la auditoria
 * (contrasena de admin y secreto de sesion embebidos en el codigo).
 */

const path = require("path");
const { z } = require("zod");
const { basePathFromUrl, originFromUrl } = require("../lib/basePath");

const ROOT_DIR = path.resolve(__dirname, "..", "..");

const booleanish = z
  .string()
  .transform((value) => ["1", "true", "yes", "on"].includes(value.trim().toLowerCase()));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  // Direccion publica completa, con el prefijo incluido si la aplicacion no
  // vive en la raiz del dominio:
  //   https://lidis.usbcali.edu.co/quiz
  // De aqui sale basePath (ver lib/basePath.js). No hay una variable aparte
  // para el prefijo a proposito.
  APP_URL: z.string().url().default("http://localhost:3000"),

  // Firma de las cookies de sesion. 32 bytes minimo.
  // Generar con: npm run secrets
  SESSION_SECRET: z
    .string({ required_error: "SESSION_SECRET es obligatorio" })
    .min(32, "SESSION_SECRET debe tener al menos 32 caracteres. Genera uno con: npm run secrets"),

  // Sal para hashear direcciones IP antes de almacenarlas (minimizacion de datos).
  APP_SALT: z
    .string({ required_error: "APP_SALT es obligatorio" })
    .min(16, "APP_SALT debe tener al menos 16 caracteres. Genera uno con: npm run secrets"),

  DB_PATH: z.string().default("./storage/app.db"),

  UPLOAD_DIR: z.string().default("./storage/uploads"),

  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(10),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  // Numero de proxies de confianza delante de la app. Importante: si esto queda
  // mal configurado, el limite de tasa por IP se puede eludir falsificando la
  // cabecera X-Forwarded-For.
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),

  SESSION_HOURS: z.coerce.number().int().min(1).max(24).default(8),

  // Permite desactivar la exigencia de cookie segura en desarrollo local sin HTTPS.
  COOKIE_SECURE: booleanish.optional(),

  // --- Correo saliente ---
  // Todo opcional: sin SMTP la plataforma arranca igual y el restablecimiento
  // autonomo queda desactivado (la docente sigue entregando el codigo en mano).
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().trim().optional()
});

function formatIssues(error) {
  return error.issues
    .map((issue) => `  - ${issue.path.join(".") || "(raiz)"}: ${issue.message}`)
    .join("\n");
}

function load(source = process.env) {
  const parsed = schema.safeParse(source);

  if (!parsed.success) {
    const message = [
      "",
      "No se pudo arrancar: la configuracion es invalida o esta incompleta.",
      "",
      formatIssues(parsed.error),
      "",
      "Revisa tu archivo .env (puedes partir de .env.example).",
      "Para generar secretos nuevos:  npm run secrets",
      ""
    ].join("\n");

    // Salida directa a stderr: el logger todavia no existe en este punto.
    process.stderr.write(message + "\n");
    process.exit(1);
  }

  const env = parsed.data;
  const isProduction = env.NODE_ENV === "production";

  return Object.freeze({
    ...env,
    isProduction,
    isTest: env.NODE_ENV === "test",
    rootDir: ROOT_DIR,
    // Prefijo de montaje ("" o "/quiz") y origen sin prefijo, deducidos de APP_URL.
    basePath: basePathFromUrl(env.APP_URL),
    appOrigin: originFromUrl(env.APP_URL),
    dbPath: path.resolve(ROOT_DIR, env.DB_PATH),
    uploadDir: path.resolve(ROOT_DIR, env.UPLOAD_DIR),
    // En produccion la cookie segura no es negociable; en desarrollo se puede
    // desactivar para trabajar sobre http://localhost.
    cookieSecure: isProduction ? true : env.COOKIE_SECURE ?? false,
    appUrl: env.APP_URL.replace(/\/+$/, ""),
    smtp: {
      host: env.SMTP_HOST || null,
      port: env.SMTP_PORT,
      user: env.SMTP_USER || null,
      pass: env.SMTP_PASS || null,
      from: env.MAIL_FROM || env.SMTP_USER || null
    }
  });
}

module.exports = { load, schema };
