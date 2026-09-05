"use strict";

const crypto = require("crypto");

/**
 * Generador de aleatoriedad determinista.
 *
 * POR QUE NO Math.random()
 *
 * Los generadores originales del diagnostico usaban Math.random(), lo que hace
 * imposible reproducir un item. Si un estudiante reclama su nota tres meses
 * despues, hay que poder mostrar EXACTAMENTE la pregunta que le toco.
 *
 * Con una semilla guardada en attempt_items.seed, el mismo generador produce el
 * mismo enunciado, los mismos numeros y los mismos distractores, sin necesidad
 * de almacenar nada mas.
 *
 * La secuencia sale de encadenar SHA-256: no es criptograficamente segura como
 * fuente de entropia, pero no lo necesita — solo debe ser reproducible y estar
 * bien distribuida.
 */
function createRng(seed) {
  let block = crypto.createHash("sha256").update(String(seed)).digest();
  let offset = 0;

  /** Siguiente flotante en [0, 1). */
  function next() {
    if (offset > block.length - 4) {
      block = crypto.createHash("sha256").update(block).digest();
      offset = 0;
    }
    const value = block.readUInt32BE(offset) / 0x100000000;
    offset += 4;
    return value;
  }

  /** Entero en [min, max], ambos incluidos. */
  function int(min, max) {
    return Math.floor(next() * (max - min + 1)) + min;
  }

  /** Entero en [min, max] distinto de cero. Util para coeficientes. */
  function nonZero(min, max) {
    let value;
    do {
      value = int(min, max);
    } while (value === 0);
    return value;
  }

  /** Un elemento cualquiera del arreglo. */
  function pick(array) {
    return array[Math.floor(next() * array.length)];
  }

  /** Copia barajada, sin mutar el original. */
  function shuffle(array) {
    const result = [...array];
    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  /** true con la probabilidad indicada. Sustituye a `Math.random() < 0.5`. */
  function chance(probability = 0.5) {
    return next() < probability;
  }

  return { next, int, nonZero, pick, shuffle, chance };
}

module.exports = { createRng };
