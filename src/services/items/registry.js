"use strict";

const { createRng } = require("./rng");
const fundamentals = require("./generators/fundamentals");
const trigonometry = require("./generators/trigonometry");
const { badRequest } = require("../../lib/httpError");

/**
 * Catalogo de generadores de items parametricos.
 *
 * La clave (`fund.negativos`, `trig.valorNotable`...) es lo que se guarda en
 * questions.generator_key. Nunca se cambia una clave existente: los intentos
 * historicos la referencian para poder reproducir el item.
 */
const GENERATORS = { ...fundamentals, ...trigonometry };

const FAMILIES = [
  { prefix: "fund.", label: "Matemáticas fundamentales" },
  { prefix: "trig.", label: "Trigonometría" }
];

/** Lista para la interfaz docente, agrupada por familia. */
function listGenerators() {
  return FAMILIES.map((family) => ({
    label: family.label,
    generators: Object.entries(GENERATORS)
      .filter(([key]) => key.startsWith(family.prefix))
      .map(([key, entry]) => ({ key, label: entry.label }))
  }));
}

function hasGenerator(key) {
  return Object.hasOwn(GENERATORS, key);
}

/**
 * Produce un item concreto a partir de una clave y una semilla.
 *
 * La misma semilla devuelve SIEMPRE el mismo item. Es lo que permite responder
 * una reclamacion meses despues mostrando la pregunta exacta que le toco a un
 * estudiante, sin guardar el enunciado por duplicado.
 *
 * @returns {{topic, stem, correct, distractors, explanation, numeric, tolerance}}
 */
function generateItem(key, seed) {
  const entry = GENERATORS[key];
  if (!entry) throw badRequest(`No existe el generador "${key}".`);

  const rng = createRng(seed);
  const item = entry.fn(rng);

  // Verificacion de contrato: un generador mal escrito debe fallar aqui y no
  // al servir el examen. Es la clase de error que, en produccion, se leeria
  // como "a todos les fue mal en esa pregunta".
  const isNumeric = item.numeric !== undefined && item.numeric !== null;

  if (!item.stem || typeof item.stem !== "string") {
    throw badRequest(`El generador "${key}" no produjo enunciado.`);
  }

  if (isNumeric) {
    if (!Number.isFinite(Number(item.numeric))) {
      throw badRequest(`El generador "${key}" produjo una respuesta numérica inválida.`);
    }
  } else {
    if (!item.correct) {
      throw badRequest(`El generador "${key}" no produjo respuesta correcta.`);
    }
    if (!Array.isArray(item.distractors) || item.distractors.length < 2) {
      throw badRequest(`El generador "${key}" no produjo suficientes distractores.`);
    }
    if (item.distractors.some((d) => String(d) === String(item.correct))) {
      throw badRequest(`El generador "${key}" repitió la respuesta correcta entre los distractores.`);
    }
    if (new Set(item.distractors.map(String)).size !== item.distractors.length) {
      throw badRequest(`El generador "${key}" produjo distractores repetidos.`);
    }
  }

  return { ...item, generatorKey: key, isNumeric };
}

/** Vista previa para la docente: varias muestras del mismo generador. */
function previewGenerator(key, count = 3) {
  return Array.from({ length: count }, (_, i) =>
    generateItem(key, `vista-previa-${key}-${Date.now()}-${i}`)
  );
}

module.exports = { GENERATORS, listGenerators, hasGenerator, generateItem, previewGenerator };
