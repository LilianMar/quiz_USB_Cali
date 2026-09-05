"use strict";

/** Parametros de Argon2id recomendados por OWASP (2024). */
const ARGON2 = Object.freeze({
  algorithm: 2, // Argon2id
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1
});

/** Politica de contrasenas. Longitud sobre complejidad (NIST 800-63B). */
const PASSWORD = Object.freeze({
  minLength: 12,
  maxLength: 200
});

/** Bloqueo progresivo de cuentas tras intentos fallidos. */
const LOCKOUT = Object.freeze({
  delayAfterAttempts: 3,
  lockAfterAttempts: 10,
  lockMinutes: 15
});

const ROLES = Object.freeze({
  ADMIN: "admin",
  TEACHER: "teacher",
  STUDENT: "student"
});

const SESSION_COOKIE_NAME = "quiz.sid";

module.exports = { ARGON2, PASSWORD, LOCKOUT, ROLES, SESSION_COOKIE_NAME };
