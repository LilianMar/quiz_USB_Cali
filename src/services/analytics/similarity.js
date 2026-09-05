"use strict";

/**
 * Similitud entre intentos: errores identicos compartidos.
 *
 * QUE MIDE Y POR QUE
 *
 * Que dos estudiantes acierten lo mismo no dice nada: la respuesta correcta es
 * una sola. Lo improbable es que **fallen igual**: que ante la misma pregunta
 * elijan exactamente el mismo distractor, varias veces.
 *
 * Con items parametrizados (Fase 2B) este indicador pierde casi todo su
 * sentido, porque los enunciados difieren entre estudiantes. Se conserva para:
 *
 *   - los bancos de preguntas fijas, que siguen existiendo y son legitimos;
 *   - las evaluaciones antiguas ya presentadas;
 *   - detectar si dos personas presentaron desde el mismo dispositivo.
 *
 * El indicador es una adaptacion del indice de errores identicos (Bellezza &
 * Bellezza): se comparan solo los items que ambos recibieron, y de esos, solo
 * los que ambos fallaron.
 */

/**
 * Probabilidad aproximada de coincidir por azar en un fallo.
 *
 * Si una pregunta tiene 4 opciones y una es correcta, quien falla elige entre 3
 * distractores. Dos personas que fallan coinciden por azar con probabilidad
 * ~1/3. Se usa el numero real de opciones del item cuando se conoce.
 */
function chanceOfMatchingError(optionCount) {
  const distractors = Math.max(1, (optionCount || 4) - 1);
  return 1 / distractors;
}

/**
 * Compara dos intentos.
 *
 * @param {Array} a  respuestas del intento A: {questionId, answerKey, isCorrect, optionCount}
 * @param {Array} b  respuestas del intento B
 * @returns {{shared, bothWrong, identicalErrors, expected, excess, ratio}|null}
 */
function comparePair(a, b) {
  const byQuestionB = new Map(b.map((x) => [x.questionId, x]));

  let shared = 0;
  let bothWrong = 0;
  let identicalErrors = 0;
  let expected = 0;
  const detail = [];

  for (const answerA of a) {
    const answerB = byQuestionB.get(answerA.questionId);
    if (!answerB) continue;

    shared += 1;

    if (answerA.isCorrect || answerB.isCorrect) continue;
    if (answerA.answerKey === null || answerB.answerKey === null) continue;

    bothWrong += 1;
    expected += chanceOfMatchingError(answerA.optionCount);

    if (String(answerA.answerKey) === String(answerB.answerKey)) {
      identicalErrors += 1;
      detail.push({ questionId: answerA.questionId, answerKey: String(answerA.answerKey) });
    }
  }

  // Sin items compartidos no hay nada que comparar: es el caso normal con
  // items parametrizados.
  if (shared === 0) return null;

  return {
    shared,
    bothWrong,
    identicalErrors,
    expected: Math.round(expected * 100) / 100,
    // Cuanto excede lo esperado por azar. Es el numero que importa.
    excess: Math.round((identicalErrors - expected) * 100) / 100,
    ratio: bothWrong > 0 ? Math.round((identicalErrors / bothWrong) * 100) / 100 : 0,
    detail
  };
}

/**
 * Compara todos los pares de una evaluacion y devuelve los mas atipicos.
 *
 * @param {Map<number, Array>} answersByAttempt
 * @param {object} meta  informacion de cada intento para poder mostrarla
 * @param {object} options
 */
function findSuspiciousPairs(answersByAttempt, meta, options = {}) {
  const { minBothWrong = 3, minExcess = 2.5, limit = 20 } = options;

  const attemptIds = [...answersByAttempt.keys()];
  const pairs = [];

  for (let i = 0; i < attemptIds.length; i += 1) {
    for (let j = i + 1; j < attemptIds.length; j += 1) {
      const idA = attemptIds[i];
      const idB = attemptIds[j];

      const result = comparePair(answersByAttempt.get(idA), answersByAttempt.get(idB));
      if (!result) continue;
      if (result.bothWrong < minBothWrong) continue;
      if (result.excess < minExcess) continue;

      pairs.push({
        a: meta[idA] || { attemptId: idA },
        b: meta[idB] || { attemptId: idB },
        ...result,
        // Señal adicional: si además comparten dispositivo o red, el par sube
        // mucho de interés. No prueba nada por sí solo (un aula comparte IP).
        sameDevice:
          Boolean(meta[idA]?.deviceHash) && meta[idA]?.deviceHash === meta[idB]?.deviceHash,
        sameIp: Boolean(meta[idA]?.ipHash) && meta[idA]?.ipHash === meta[idB]?.ipHash
      });
    }
  }

  return pairs.sort((x, y) => y.excess - x.excess).slice(0, limit);
}

module.exports = { comparePair, findSuspiciousPairs, chanceOfMatchingError };
