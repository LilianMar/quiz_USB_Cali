"use strict";

const { PASSWORD } = require("../config/constants");

/**
 * Politica de contrasenas.
 *
 * Longitud sobre complejidad, siguiendo NIST 800-63B: no se exigen simbolos ni
 * mayusculas ni caducidad forzada. Esas reglas empujan a la gente hacia
 * "Password1!" y a reutilizar, que es peor que una frase larga.
 *
 * Lo que si se hace: rechazar longitudes cortas y las contrasenas mas
 * predecibles del contexto (institucion, materia, rol).
 */
const COMMON_PASSWORDS = new Set([
  "contrasena123",
  "contrasena1234",
  "password1234",
  "passwordpassword",
  "123456789012",
  "1234567890123",
  "qwertyuiop12",
  "administrador",
  "admin1234567",
  "usbcali123456",
  "universidad12",
  "profesor12345",
  "estudiante123",
  "matematicas12",
  "trigonometria"
]);

function validatePassword(password, { email = "", fullName = "" } = {}) {
  const problems = [];

  if (typeof password !== "string" || password.length < PASSWORD.minLength) {
    problems.push(`Debe tener al menos ${PASSWORD.minLength} caracteres.`);
    return problems; // sin longitud minima, el resto de comprobaciones sobra
  }

  if (password.length > PASSWORD.maxLength) {
    problems.push(`No puede superar ${PASSWORD.maxLength} caracteres.`);
  }

  const lower = password.toLowerCase();

  if (COMMON_PASSWORDS.has(lower)) {
    problems.push("Es una contrasena demasiado predecible.");
  }

  if (/^(.)\1+$/.test(password)) {
    problems.push("No puede ser un solo caracter repetido.");
  }

  if (/^(0123456789|1234567890|abcdefghij)/.test(lower)) {
    problems.push("No puede ser una secuencia de teclado.");
  }

  // No debe contener el propio correo ni el nombre: son lo primero que se prueba.
  const localPart = String(email).split("@")[0].toLowerCase();
  if (localPart.length >= 4 && lower.includes(localPart)) {
    problems.push("No puede contener tu correo.");
  }

  for (const part of String(fullName).toLowerCase().split(/\s+/)) {
    if (part.length >= 4 && lower.includes(part)) {
      problems.push("No puede contener tu nombre.");
      break;
    }
  }

  return problems;
}

module.exports = { validatePassword, COMMON_PASSWORDS };
