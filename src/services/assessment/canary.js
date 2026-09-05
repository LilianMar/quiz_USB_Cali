"use strict";

const { sha256 } = require("../../lib/crypto");

/**
 * Items canario.
 *
 * La trampa clasica de los cartografos —la calle falsa en el mapa, que solo
 * aparece en las copias— aplicada a evaluacion.
 *
 * Un canario es un item que NO PUNTUA y cuya opcion correcta DIFIERE entre
 * estudiantes. Si un estudiante marca la variante que le correspondia a otro,
 * no acerto: reprodujo la clave ajena. Es la unica senal de todo el sistema que
 * distingue "copio" de "respondio rapido", porque no depende de tiempos ni de
 * estadistica.
 *
 * POR QUE NO PUNTUA. Si puntuara, el estudiante que responde honestamente y se
 * equivoca perderia nota por una pregunta cuyo unico proposito es vigilarlo. Un
 * control de integridad no puede costarle puntos a quien no hizo nada.
 *
 * LO QUE NO ES. Una coincidencia aislada NO es prueba: con cuatro opciones, la
 * probabilidad de marcar por azar justo la variante del vecino es 1/4. Por eso
 * cada coincidencia se guarda con su probabilidad, y lo que vale es el patron
 * —el mismo par coincidiendo en varias evaluaciones—.
 *
 * Ver EVALUACION_ANTITRAMPAS.md §7.7.
 */

/**
 * Decide que variante le toca a cada intento.
 *
 * Se reparte por hash del intento para que sea deterministico —reproducible
 * meses despues ante una reclamacion— y a la vez no siga el orden de lista.
 * Si las variantes se asignaran por turnos, dos vecinos de pupitre tendrian
 * casi siempre variantes distintas y el canario perderia sensibilidad justo
 * donde mas se necesita.
 */
function variantFor({ attemptId, questionId, seed, optionCount }) {
  const digest = sha256(`canario:${seed}:${attemptId}:${questionId}`);
  return parseInt(digest.slice(0, 8), 16) % optionCount;
}

/**
 * Convierte un item ya materializado en canario.
 *
 * No genera la pregunta: toma una que la docente ya escribio y le cambia cual
 * es "la correcta". Asi el canario es indistinguible del resto —mismo estilo,
 * mismo tema— y no se delata por parecer raro.
 */
function makeCanary(item, { attemptId, seed }) {
  const options = item.options_json ? JSON.parse(item.options_json) : null;

  // Solo tiene sentido en opcion multiple: en una numerica no hay variantes
  // entre las que elegir, y forzarlo produciria una pregunta imposible.
  if (!options || options.length < 2) return null;

  const index = variantFor({
    attemptId,
    questionId: item.question_id,
    seed,
    optionCount: options.length
  });

  const variant = options[index].key;

  return {
    ...item,
    is_canary: 1,
    canary_variant: variant,
    correct_key: variant
    // `points` se deja intacto A PROPOSITO. Un item que vale cero entre otros
    // que valen uno se distingue a simple vista en la respuesta de la API, y
    // un canario reconocible no sirve para nada. Que no puntue lo decide el
    // calificador, que salta `is_canary`. Ver PLAN.md §15, H-032.
  };
}

/**
 * Elige QUE PREGUNTAS seran canario en una evaluacion.
 *
 * La primera version elegia POSICIONES con la semilla del intento, y por tanto
 * a cada estudiante le tocaba el canario en una pregunta distinta. Asi no hay
 * nada que comparar: la deteccion consiste precisamente en que dos personas
 * respondan LA MISMA pregunta y una reproduzca la variante de la otra. El
 * canario existia y no podia detectar nada. Ver PLAN.md §15, H-033.
 *
 * Se elige por identificador de pregunta y con la semilla de la EVALUACION, de
 * modo que:
 *
 *  - todos los estudiantes comparten la misma pregunta canario,
 *  - cada uno recibe una variante distinta (eso lo hace `variantFor`),
 *  - y sigue funcionando aunque las preguntas vengan barajadas, porque no
 *    depende de la posicion.
 *
 * La regla anterior de "nunca la primera ni la ultima" se cayo con el cambio:
 * con las preguntas barajadas, la misma pregunta ocupa posiciones distintas
 * para cada estudiante, asi que no existe una posicion que evitar.
 */
function pickCanaryQuestions(questionIds, canaryCount, assessmentSeed) {
  if (canaryCount < 1 || questionIds.length < 4) return new Set();

  // Orden deterministico por hash: no sigue el orden del banco, y es el mismo
  // en cada intento de la misma evaluacion.
  const ordered = [...questionIds].sort((a, b) => {
    const ha = sha256(`canario-orden:${assessmentSeed}:${a}`);
    const hb = sha256(`canario-orden:${assessmentSeed}:${b}`);
    return ha < hb ? -1 : ha > hb ? 1 : 0;
  });

  return new Set(ordered.slice(0, Math.min(canaryCount, ordered.length)));
}

/**
 * Busca a quien pertenece la variante que marco un estudiante.
 *
 * Devuelve null si lo que marco era SU propia variante —el caso normal— o si
 * no corresponde a nadie. Solo hay hallazgo cuando la eleccion coincide con la
 * variante de OTRO intento del mismo examen.
 */
function findMatch({ chosenKey, ownVariant, otherAttempts, questionId, seed, optionCount }) {
  if (!chosenKey || chosenKey === ownVariant) return null;

  for (const other of otherAttempts) {
    const index = variantFor({
      attemptId: other.id,
      questionId,
      seed: other.seed ?? seed,
      optionCount
    });

    if (other.options[index] === chosenKey) {
      return {
        attemptId: other.id,
        studentId: other.studentId,
        studentName: other.studentName,
        chance: 1 / optionCount
      };
    }
  }

  return null;
}

module.exports = { variantFor, makeCanary, pickCanaryQuestions, findMatch };
