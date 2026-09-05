"use strict";

const { gcd } = require("../mathHelpers");

/**
 * Familias de triangulos con lados enteros.
 *
 * POR QUE SE PRECALCULAN
 *
 * Los generadores de trigonometria necesitan triangulos cuyas razones den
 * resultados EXACTOS. Una pregunta cuya respuesta correcta es 0.87 y su
 * distractor 0.866 no evalua trigonometria: evalua redondeo.
 *
 * Estas listas se calculan una sola vez al cargar el modulo (unos pocos
 * milisegundos) y dan al generador cientos de triangulos distintos en lugar de
 * la media docena que estaban escritos a mano.
 */

/**
 * Ternas pitagoricas primitivas por la formula de Euclides:
 *   a = m² − n²,  b = 2mn,  c = m² + n²
 * con m > n, coprimos y de paridad opuesta.
 */
function buildPythagorean(maxM = 14) {
  const triples = [];

  for (let m = 2; m <= maxM; m += 1) {
    for (let n = 1; n < m; n += 1) {
      if ((m - n) % 2 === 0) continue; // misma paridad -> no primitiva
      if (gcd(m, n) !== 1) continue;

      const a = m * m - n * n;
      const b = 2 * m * n;
      const c = m * m + n * n;

      triples.push([Math.min(a, b), Math.max(a, b), c]);
    }
  }

  return triples;
}

/**
 * Triangulos con un angulo de 60° o 120° y lados enteros (ternas de Eisenstein).
 *
 *   60°  ->  c² = a² + b² − ab
 *   120° ->  c² = a² + b² + ab
 *
 * Se excluyen los equilateros (a = b con 60°): la respuesta seria evidente sin
 * aplicar la ley de cosenos.
 */
function buildEisenstein(maxSide = 90) {
  const at60 = [];
  const at120 = [];

  for (let a = 2; a <= maxSide; a += 1) {
    for (let b = a; b <= maxSide; b += 1) {
      const s60 = a * a + b * b - a * b;
      const s120 = a * a + b * b + a * b;

      const r60 = Math.round(Math.sqrt(s60));
      const r120 = Math.round(Math.sqrt(s120));

      if (r60 * r60 === s60 && a !== b) at60.push([a, b, r60]);
      if (r120 * r120 === s120) at120.push([a, b, r120]);
    }
  }

  return { at60, at120 };
}

const PYTHAGOREAN = buildPythagorean();
// El limite de lado se sube a 200: cada incremento aporta muchas mas ternas
// de Eisenstein, que son las que alimentan la ley de cosenos.
const EISENSTEIN = buildEisenstein(200);

/**
 * Etiqueta en radianes de un angulo en grados, como fraccion simplificada de π.
 * 105° -> "7π/12",  180° -> "π",  360° -> "2π"
 */
function radianLabel(degrees) {
  if (degrees === 0) return "0";

  const divisor = gcd(degrees, 180);
  const numerator = degrees / divisor;
  const denominator = 180 / divisor;

  const top = numerator === 1 ? "π" : `${numerator}π`;
  return denominator === 1 ? top : `${top}/${denominator}`;
}

/**
 * Angulos "de examen": multiplos de 5° hasta dos vueltas completas.
 *
 * Se usan multiplos de 5 y no de 15 para triplicar la variedad sin perder
 * nada: 5° = π/36 es una fraccion simplificada igual de valida, y la destreza
 * evaluada (multiplicar por π/180 y simplificar) es exactamente la misma.
 */
const STEP_ANGLES = Array.from({ length: 143 }, (_, i) => (i + 1) * 5);

module.exports = { PYTHAGOREAN, EISENSTEIN, radianLabel, STEP_ANGLES };
