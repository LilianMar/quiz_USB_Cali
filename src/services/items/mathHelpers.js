"use strict";

/**
 * Utilidades compartidas por los generadores de items.
 * Portadas del archivo del diagnostico, sin dependencia de Math.random().
 */

function gcd(a, b) {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

/** Devuelve la fraccion simplificada como texto: "3/4", "-2", "0". */
function simplifyFraction(numerator, denominator) {
  if (denominator < 0) {
    denominator = -denominator;
    numerator = -numerator;
  }
  if (numerator === 0) return "0";

  const divisor = gcd(numerator, denominator) || 1;
  numerator /= divisor;
  denominator /= divisor;

  return denominator === 1 ? `${numerator}` : `${numerator}/${denominator}`;
}

function isPrime(n) {
  if (n < 2) return false;
  for (let i = 2; i * i <= n; i += 1) {
    if (n % i === 0) return false;
  }
  return true;
}

/**
 * Depura los distractores: quita los que coinciden con la respuesta correcta,
 * elimina repetidos y rellena hasta completar la cantidad pedida.
 *
 * Es la funcion que evita el error mas visible de un generador: una pregunta
 * con dos opciones identicas, o con la correcta repetida entre las falsas.
 */
function finalizeDistractors(correctValue, rawCandidates, count = 3, rng = null) {
  const correctText = String(correctValue);
  const chosen = [];

  for (const candidate of rawCandidates) {
    const text = String(candidate);
    if (text !== correctText && !chosen.includes(text)) chosen.push(text);
    if (chosen.length >= count) break;
  }

  // Relleno determinista cuando los candidatos no alcanzan.
  let extra = 1;
  while (chosen.length < count && extra < 60) {
    const value =
      typeof correctValue === "number"
        ? correctValue + extra * 3 + (extra % 2 === 0 ? 1 : -1)
        : `${correctValue}_${extra}`;
    const text = String(value);
    if (text !== correctText && !chosen.includes(text)) chosen.push(text);
    extra += 1;
  }

  return rng ? rng.shuffle(chosen).slice(0, count) : chosen.slice(0, count);
}

/** Formatea "+ 5" / "- 5" para escribir polinomios legibles. */
function signedTerm(value) {
  return value >= 0 ? `+ ${value}` : `- ${Math.abs(value)}`;
}

/** Redondeo a n decimales sin arrastrar error de coma flotante. */
function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/**
 * Envuelve una expresion LaTeX para que el cliente la renderice con KaTeX
 * (ver public/js/math.js). Un numero entero suelto no necesita esto: ya se
 * lee bien como texto plano.
 */
function math(text) {
  return `\\(${text}\\)`;
}

module.exports = { gcd, simplifyFraction, isPrime, finalizeDistractors, signedTerm, round, math };
