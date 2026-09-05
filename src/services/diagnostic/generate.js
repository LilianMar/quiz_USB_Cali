"use strict";

const { createRng } = require("../items/rng");
const { GENERATORS, generateItem } = require("../items/registry");
const { detectDomain, subtopicsFor, ASPECTS } = require("./domains");
const T = require("./templates");

/**
 * Generacion de diagnosticos (Fase 4, Modulo 2).
 *
 * DOS CAMBIOS DE FONDO respecto a la herramienta original, y los dos importan:
 *
 * 1. CORRE EN EL SERVIDOR. En la version HTML la generacion ocurria en el
 *    navegador, asi que las respuestas correctas estaban del lado del
 *    estudiante desde el primer instante. Traerlo al servidor es lo que evita
 *    reintroducir el hallazgo C1 en un modulo nuevo.
 *
 * 2. ES REPRODUCIBLE. Usa la misma semilla determinista que los items
 *    parametricos en vez de Math.random(). Con eso, "generame otra vez el
 *    diagnostico de la semana pasada" tiene respuesta, y regenerar un solo item
 *    no altera los demas.
 *
 * TRES CAMINOS DE GENERACION, con calidades muy distintas:
 *
 *   matematicas  Generadores parametricos de la Fase 2B. Ejercicios de verdad,
 *                con respuesta verificable y distractores calculados.
 *   otro dominio Plantillas sobre el banco de subtemas del area.
 *   sin dominio  Plantillas sobre aspectos genericos.
 *
 * Los dos ultimos producen items que PARECEN preguntas pero apenas evaluan
 * contenido. Por eso `generateDiagnostic` devuelve `quality` en cada item y la
 * revision antes de publicar es obligatoria. Ver PLAN.md §15, H-044.
 */

const TYPES = ["mc", "vf", "gamificado"];
const MAX_ITEMS = 40;

/**
 * Repite el banco barajado hasta cubrir la cantidad pedida.
 *
 * `rng.shuffle` y `rng.pick` vienen del generador de la Fase 2B: no se
 * reimplementan aqui. Lo unico que falta en aquel modulo es este ciclado, que
 * solo hace falta cuando se piden mas items que conceptos hay en el banco.
 */
function cycleToLength(pool, length, rng) {
  const out = [];
  while (out.length < length) out.push(...rng.shuffle(pool));
  return out.slice(0, length);
}

/* ================= Camino matematico ================= */

/**
 * Items matematicos: se delega en los generadores de la Fase 2B.
 *
 * No se reimplementa nada. Cada item sale con sus numeros propios y su
 * respuesta calculada, que es lo que distingue un diagnostico util de un
 * cuestionario de apariencia.
 */
function generateMath({ count, seed, type }) {
  const keys = Object.keys(GENERATORS).filter((key) => key.startsWith("fund."));
  const rng = createRng(`${seed}:math`);
  const chosen = cycleToLength(keys, count, rng);

  return chosen.map((key, index) => {
    const generated = generateItem(key, `${seed}:${index}:${key}`);

    // Los generadores numericos no encajan en un diagnostico de opcion
    // multiple; se convierten a opciones con sus propios distractores.
    if (generated.isNumeric) {
      return {
        type: "multiple_choice",
        generatorKey: key,
        stem: generated.stem,
        options: [String(generated.numeric)],
        correctIndex: 0,
        explanation: generated.explanation || null,
        topic: generated.topic || "Matemáticas fundamentales",
        quality: "generated",
        numeric: true
      };
    }

    const labels = rng.shuffle([generated.correct, ...generated.distractors]).map(String);

    return {
      type: type === "vf" ? "true_false" : "multiple_choice",
      generatorKey: key,
      stem: generated.stem,
      options: labels,
      correctIndex: labels.indexOf(String(generated.correct)),
      explanation: generated.explanation || null,
      topic: generated.topic || "Matemáticas fundamentales",
      quality: "generated"
    };
  });
}

/* ================= Camino por plantillas ================= */

function generateTemplated({ count, seed, type, objetivo, tema, concepts }) {
  const rng = createRng(`${seed}:tpl`);

  const pool = concepts
    ? cycleToLength(concepts, count, rng).map((concepto) => ({ concepto, aspect: concepto }))
    : cycleToLength(ASPECTS, count, rng).map((aspect) => ({
        concepto: `${aspect.short} de ${tema}`,
        aspect: aspect.short
      }));

  if (type === "vf") {
    // Mitad verdaderas, mitad falsas, repartidas al azar. Sin esto, un
    // estudiante que responda "verdadero" a todo acertaria la mitad por
    // construccion y el reporte no significaria nada.
    const trueCount = Math.floor(count / 2);
    const truths = rng.shuffle([
      ...Array(trueCount).fill(true),
      ...Array(count - trueCount).fill(false)
    ]);

    return pool.map(({ concepto, aspect }, i) => {
      const isTrue = truths[i];
      const template = rng.pick(isTrue ? T.VF_TRUE_TPLS : T.VF_FALSE_TPLS);

      return {
        type: "true_false",
        stem: T.fill(template, { concepto, tema }),
        options: ["Verdadero", "Falso"],
        correctIndex: isTrue ? 0 : 1,
        explanation: T.fill(isTrue ? T.VF_EXPL_TRUE_TPL : T.VF_EXPL_FALSE_TPL, {
          concepto,
          tema,
          objetivo
        }),
        topic: aspect,
        quality: "templated"
      };
    });
  }

  const stems = cycleToLength(type === "gamificado" ? T.GAM_STEMS : T.MC_STEMS, count, rng);

  return pool.map(({ concepto, aspect }, i) => {
    const correct = T.fill(rng.pick(T.MC_CORRECT_TPLS), { concepto });
    const distractors = rng
      .shuffle(T.MC_DISTRACTOR_TPLS)
      .slice(0, 3)
      .map((template) => T.fill(template, { concepto }));

    const options = rng.shuffle([correct, ...distractors]);

    return {
      type: "multiple_choice",
      stem: T.fill(stems[i], { concepto, tema }),
      options,
      correctIndex: options.indexOf(correct),
      explanation: T.fill(T.MC_EXPL_TPL, { concepto, tema, objetivo }),
      topic: aspect,
      quality: "templated"
    };
  });
}

/* ================= Entrada publica ================= */

/**
 * Genera un diagnostico completo.
 *
 * @param {object} input
 * @param {string} input.objetivo  objetivo de aprendizaje, texto libre
 * @param {string} input.tema      tematica, texto libre
 * @param {string} input.type      mc | vf | gamificado
 * @param {number} input.count     cuantos items
 * @param {string} input.seed      semilla; misma semilla, mismo diagnostico
 */
function generateDiagnostic({ objetivo, tema, type = "mc", count = 10, seed }) {
  if (!TYPES.includes(type)) {
    throw new Error(`Tipo de diagnostico desconocido: ${type}`);
  }

  const total = Math.max(1, Math.min(MAX_ITEMS, Number(count) || 10));
  const objetivoLimpio = String(objetivo ?? "").trim();
  const temaLimpio = String(tema ?? "").trim();

  const domain = detectDomain(objetivoLimpio, temaLimpio);
  const rng = createRng(`${seed}:meta`);

  const items =
    domain === "matematicas"
      ? generateMath({ count: total, seed, type })
      : generateTemplated({
          count: total,
          seed,
          type,
          objetivo: objetivoLimpio,
          tema: temaLimpio,
          concepts: subtopicsFor(domain)
        });

  // Enunciados repetidos: con bancos de subtemas cortos y muchos items, el
  // ciclado vuelve a pasar por el mismo concepto. Se numeran para que la
  // docente vea que son variantes y no un error de generacion.
  const seen = new Map();
  for (const item of items) {
    const count = seen.get(item.stem) || 0;
    seen.set(item.stem, count + 1);
    if (count > 0) item.stem = `${item.stem} (variante ${count + 1})`;
  }

  return {
    objetivo: objetivoLimpio,
    tema: temaLimpio,
    type,
    domain,
    // La docente tiene que saber por que camino salio: decide cuanta revision
    // hace falta antes de ponerlo delante de un grupo.
    quality: domain === "matematicas" ? "generated" : "templated",
    intro:
      type === "gamificado"
        ? T.fill(rng.pick(T.NARRATIVE_TPLS), { tema: temaLimpio, objetivo: objetivoLimpio })
        : type === "mc"
          ? T.fill(rng.pick(T.CASE_TPLS), { tema: temaLimpio, objetivo: objetivoLimpio })
          : null,
    items
  };
}

module.exports = { generateDiagnostic, TYPES, MAX_ITEMS };
