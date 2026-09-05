"use strict";

/**
 * Utilidades numericas compartidas.
 *
 * Estas tres funciones estaban copiadas en cinco modulos —analytics, grading,
 * defense, gradebook— y la copia de `toNumber` no es un detalle de estilo: es la
 * correccion de H-024, que tuvo que repetirse en H-037 y otra vez en la Fase 5
 * porque cada modulo nuevo volvia a escribir `Number()` a secas.
 *
 * Un arreglo que hay que recordar aplicar cuatro veces no es un arreglo. Vive
 * aqui para que el quinto modulo lo herede sin tener que acordarse.
 */

/**
 * Convierte a numero tratando la AUSENCIA como ausencia, no como cero.
 *
 * `Number(null)` es 0 y `Number("")` tambien. En un proyecto que decide notas y
 * senala estudiantes, esa diferencia decide cosas concretas:
 *
 *   - una latencia sin registrar entraria como "respondio en 0 ms", que es el
 *     caso mas sospechoso posible (H-024);
 *   - una nota provisional ausente entraria como un cero que la sustentacion
 *     luego "confirma" (H-037);
 *   - un procedimiento no entregado se confundiria con uno que vale cero.
 *
 * Devuelve NaN para que quien llame tenga que decidir explicitamente que hacer.
 */
function toNumber(value) {
  if (value === null || value === undefined || value === "") return NaN;
  if (typeof value === "boolean") return NaN;
  return Number(value);
}

/** Redondeo a dos decimales. Es la precision de todas las notas del sistema. */
function round2(value) {
  return Math.round(value * 100) / 100;
}

/** Acota un valor a un rango. */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

module.exports = { toNumber, round2, clamp };
