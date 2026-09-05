"use strict";

const crypto = require("crypto");
const { badRequest } = require("../../lib/httpError");
const { generateItem } = require("../items/registry");

/**
 * Materializacion de los items de un intento.
 *
 * ESTE ARCHIVO CIERRA EL HALLAZGO C1.
 *
 * Al iniciar el intento, el servidor resuelve que preguntas tocan, en que orden
 * y con las opciones en que orden, y lo CONGELA en attempt_items. Consecuencias:
 *
 *   - La clave correcta se guarda en `correct_key`, que nunca sale al cliente.
 *   - Recargar la pagina no vuelve a sortear: se reanuda el mismo intento con
 *     las mismas preguntas (cierra el "reroll" del hallazgo §4.4).
 *   - El orden no depende del navegador, asi que no se puede manipular.
 */

/** Barajado Fisher-Yates con generador inyectable (reproducible en pruebas). */
function shuffle(array, random = Math.random) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Generador determinista a partir de una semilla.
 * Permite reproducir un intento identico meses despues para atender una
 * reclamacion, sin guardar mas datos de los necesarios.
 */
function seededRandom(seed) {
  let hash = crypto.createHash("sha256").update(String(seed)).digest();
  let index = 0;

  return function next() {
    if (index >= hash.length - 4) {
      hash = crypto.createHash("sha256").update(hash).digest();
      index = 0;
    }
    const value = hash.readUInt32BE(index) / 0x100000000;
    index += 4;
    return value;
  };
}

/**
 * Resuelve la lista de preguntas de un intento: primero las fijas, luego las
 * que provengan de reglas ("n preguntas faciles del banco X").
 */
function resolveQuestionIds({ fixedQuestions, rules, questionRepo }) {
  const ids = [];
  const seen = new Set();

  for (const row of fixedQuestions) {
    if (!seen.has(row.question_id)) {
      ids.push({ questionId: row.question_id, points: row.points });
      seen.add(row.question_id);
    }
  }

  for (const rule of rules) {
    const available = questionRepo.countByRule({
      bankId: rule.bank_id,
      difficulty: rule.difficulty,
      topic: rule.topic
    });

    if (available < rule.count) {
      throw badRequest(
        `La regla pide ${rule.count} pregunta(s) del banco "${rule.bank_name}"` +
          `${rule.difficulty ? ` de dificultad ${rule.difficulty}` : ""}` +
          `${rule.topic ? ` sobre "${rule.topic}"` : ""}, pero solo hay ${available}.`
      );
    }

    const picked = questionRepo.pickByRule({
      bankId: rule.bank_id,
      difficulty: rule.difficulty,
      topic: rule.topic,
      count: rule.count
    });

    for (const id of picked) {
      if (!seen.has(id)) {
        ids.push({ questionId: id, points: null });
        seen.add(id);
      }
    }
  }

  return ids;
}

/**
 * Convierte una pregunta del banco en un item materializado.
 * Devuelve la fila lista para insertar en attempt_items.
 */
function materializeQuestion({ question, points, position, random, shuffleOptions, seed }) {
  const base = {
    question_id: question.id,
    position,
    seed: null,
    points: points ?? Number(question.points) ?? 1
  };

  /**
   * Item parametrico: el enunciado no existe en el banco, lo produce un
   * generador. Cada estudiante recibe valores distintos, asi que compartir
   * "la B" con un companero no sirve de nada.
   *
   * La semilla se guarda para poder reproducir el item identico mas adelante.
   */
  if (question.type === "parametric") {
    if (!question.generator_key) {
      throw badRequest(`La pregunta ${question.id} es paramétrica pero no indica generador.`);
    }

    // Semilla propia por item: deriva de la del intento mas la pregunta, de
    // modo que dos preguntas del mismo generador en el mismo examen no salen
    // identicas, y el conjunto sigue siendo reproducible.
    const itemSeed = `${seed}:${question.id}`;
    const generated = generateItem(question.generator_key, itemSeed);

    if (generated.isNumeric) {
      return {
        ...base,
        seed: itemSeed,
        stem: generated.stem,
        options_json: null,
        correct_key: `${generated.numeric}|${generated.tolerance ?? 0}`
      };
    }

    // Las claves son posicionales (o0, o1...) porque estas opciones no existen
    // en question_options: viven solo dentro de este intento.
    const labels = [generated.correct, ...generated.distractors];
    const ordered = shuffleOptions ? shuffle(labels, random) : labels;
    const options = ordered.map((label, index) => ({ key: `o${index}`, label: String(label) }));
    const correct = options.find((o) => o.label === String(generated.correct));

    return {
      ...base,
      seed: itemSeed,
      stem: generated.stem,
      options_json: JSON.stringify(options),
      correct_key: correct.key
    };
  }

  if (question.type === "numeric") {
    if (question.correct_numeric === null || question.correct_numeric === undefined) {
      throw badRequest(`La pregunta ${question.id} es numerica pero no tiene respuesta definida.`);
    }
    return {
      ...base,
      stem: question.stem,
      options_json: null,
      // "valor|tolerancia": el item queda autosuficiente para calificarse.
      correct_key: `${question.correct_numeric}|${question.numeric_tolerance ?? 0}`
    };
  }

  const options = question.options || [];
  if (options.length < 2) {
    throw badRequest(`La pregunta ${question.id} necesita al menos dos opciones.`);
  }

  const correct = options.find((o) => o.is_correct);
  if (!correct) {
    throw badRequest(`La pregunta ${question.id} no tiene ninguna opcion marcada como correcta.`);
  }

  const ordered = shuffleOptions ? shuffle(options, random) : options;

  return {
    ...base,
    stem: question.stem,
    // Solo etiqueta y clave: `is_correct` no viaja en este JSON.
    options_json: JSON.stringify(ordered.map((o) => ({ key: String(o.id), label: o.label }))),
    correct_key: String(correct.id)
  };
}

/**
 * Construye todos los items de un intento.
 *
 * @returns {{items: object[], questionOrder: number[], optionOrders: object}}
 */
function buildAttemptItems({ assessment, fixedQuestions, rules, questionRepo, seed }) {
  const random = seededRandom(seed);

  const resolved = resolveQuestionIds({ fixedQuestions, rules, questionRepo });

  if (resolved.length === 0) {
    throw badRequest(
      "La evaluacion no tiene preguntas. Anade preguntas fijas o una regla de seleccion."
    );
  }

  const ordered = assessment.shuffle_questions ? shuffle(resolved, random) : resolved;

  const items = ordered.map((entry, index) => {
    const question = questionRepo.findQuestionById(entry.questionId);
    if (!question || !question.is_active) {
      throw badRequest(`La pregunta ${entry.questionId} ya no esta disponible.`);
    }

    return materializeQuestion({
      question,
      points: entry.points,
      position: index,
      random,
      shuffleOptions: assessment.shuffle_options,
      seed
    });
  });

  const optionOrders = {};
  for (const item of items) {
    if (item.options_json) {
      optionOrders[item.question_id] = JSON.parse(item.options_json).map((o) => o.key);
    }
  }

  return {
    items,
    questionOrder: items.map((i) => i.question_id),
    optionOrders
  };
}

module.exports = { buildAttemptItems, materializeQuestion, shuffle, seededRandom };
