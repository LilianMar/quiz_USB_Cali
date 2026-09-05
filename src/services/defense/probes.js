"use strict";

/**
 * Items sonda: que preguntarle al estudiante en la sustentacion.
 *
 * La sustentacion no es un examen nuevo. Es una VERIFICACION DE AUTORIA sobre
 * el trabajo que el estudiante ya entrego: se le pide reproducir en el tablero
 * dos o tres ejercicios que ya respondio. O sabe resolverlos, o no.
 *
 * POR QUE FUNCIONA AQUI Y NO EN OTRA PLATAFORMA. Por los items parametricos de
 * la Fase 2B. El ejercicio de ese estudiante tiene SUS numeros —nadie mas
 * recibio "(-14) x (7)"— asi que no hay banco que memorizar ni respuesta que
 * pedirle a un companero la noche anterior. Sin parametrizacion, esto seria
 * pedirle que recite algo que puede haber memorizado.
 *
 * QUE SE ELIGE, en este orden:
 *
 *  1. Items que respondio BIEN. Preguntar por uno que fallo no verifica nada:
 *     no saber resolverlo es coherente con haberlo fallado honestamente.
 *  2. Preferentemente PARAMETRICOS, por lo anterior.
 *  3. Preferentemente los de latencia sospechosa, si la analitica los marco.
 *
 * NUNCA se elige un CANARIO. Su respuesta "correcta" es arbitraria: pedirle a
 * alguien que justifique en el tablero una opcion que no es la verdadera seria
 * ponerlo a defender un error inventado por el sistema.
 *
 * Ver EVALUACION_ANTITRAMPAS.md §9.3.
 */

const DEFAULT_COUNT = 3;

/**
 * @param {object[]} items    attempt_items con `type`, `is_canary`, `position`
 * @param {Map} answerByQuestion  questionId -> attempt_answers
 * @param {Set<number>} suspiciousQuestions  preguntas senaladas por la analitica
 */
function pickProbeItems(items, answerByQuestion, suspiciousQuestions = new Set(), count = DEFAULT_COUNT) {
  const candidates = items
    .filter((item) => !item.is_canary)
    .map((item) => {
      const answer = answerByQuestion.get(item.question_id) || null;
      return { item, answer, correct: Boolean(answer && answer.is_correct) };
    })
    .filter((entry) => entry.correct);

  // Sin ninguna respuesta correcta no hay autoria que verificar: quien no
  // acerto nada no necesita demostrar que el trabajo es suyo.
  if (candidates.length === 0) return [];

  const score = ({ item }) => {
    let value = 0;
    if (suspiciousQuestions.has(item.question_id)) value += 4;
    if (item.type === "parametric") value += 2;
    if (item.seed) value += 1; // materializado con semilla: reproducible
    return value;
  };

  const ordered = [...candidates].sort((a, b) => {
    const diff = score(b) - score(a);
    // A igualdad, por posicion: la ficha sigue el orden del examen y es mas
    // facil de seguir en el tablero.
    return diff !== 0 ? diff : a.item.position - b.item.position;
  });

  return ordered.slice(0, count).map(({ item, answer }) => {
    const options = item.options_json ? JSON.parse(item.options_json) : null;
    const label = (key) =>
      options ? (options.find((o) => o.key === String(key)) || {}).label ?? null : null;

    return {
      questionId: item.question_id,
      position: item.position,
      stem: item.stem,
      parametric: item.type === "parametric",
      seed: item.seed,
      suspicious: suspiciousQuestions.has(item.question_id),
      studentAnswer: options ? label(answer.answer_key) : answer.numeric_answer,
      latencyMs: answer.latency_ms
    };
  });
}

module.exports = { pickProbeItems, DEFAULT_COUNT };
