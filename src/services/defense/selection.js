"use strict";

const { sha256 } = require("../../lib/crypto");

/**
 * A quien sustentar (Fase 2E).
 *
 * EL PROBLEMA QUE RESUELVE. Sustentar a 30 estudiantes a 3 minutos son 90
 * minutos: una clase entera. Como rutina no es sostenible, y una medida que no
 * se puede aplicar no protege nada.
 *
 * LA SOLUCION ES MUESTREAR, Y DECIRLO. El efecto disuasorio no viene de
 * sustentar a todos, sino de que nadie sepa de antemano si le toca:
 *
 *   · el 100 % de los intentos MARCADOS por la analitica
 *   · mas un porcentaje ALEATORIO del resto (25 % por defecto)
 *   · mas quien la docente elija a mano
 *
 * Con 30 estudiantes son unas 10 sustentaciones, media hora. Eso si cabe.
 *
 * POR QUE LOS MARCADOS ENTRAN SIEMPRE. Porque es lo que cierra el ciclo con la
 * Fase 2C: la analitica deja de ser un panel para mirar y pasa a decidir a quien
 * se le pide explicar su procedimiento. Y quien copio tiene una probabilidad
 * alta de caer, no una de cuatro.
 *
 * Ver EVALUACION_ANTITRAMPAS.md §9.3.2.
 */

/**
 * Sorteo deterministico y reproducible.
 *
 * NO se usa Math.random(). Ante una reclamacion —"¿por que a mi y no a otro?"—
 * hay que poder rehacer el sorteo meses despues y obtener exactamente la misma
 * lista. Con un aleatorio del sistema, la respuesta seria "porque si", que es
 * justo lo que no puede responderse cuando alguien impugna una nota.
 *
 * La semilla incluye la evaluacion, de modo que dos examenes distintos no
 * sortean a las mismas personas.
 */
function lotteryValue(attemptId, seed) {
  return parseInt(sha256(`sorteo:${seed}:${attemptId}`).slice(0, 12), 16);
}

/**
 * Selecciona a quien sustentar.
 *
 * @param {object[]} candidates  { attemptId, studentId, studentName, grade, flagged, reasons }
 * @param {object} options
 * @param {number} options.samplePct  porcentaje del resto que se sortea
 * @param {string} options.seed       semilla del sorteo (id de la evaluacion)
 * @param {number[]} options.manual   intentos elegidos a mano
 */
function selectForDefense(candidates, { samplePct = 25, seed = "", manual = [] } = {}) {
  const manualSet = new Set(manual.map(Number));

  const flagged = [];
  const rest = [];

  for (const candidate of candidates) {
    if (manualSet.has(candidate.attemptId)) continue;
    (candidate.flagged ? flagged : rest).push(candidate);
  }

  // El resto se ordena por el sorteo y se toma la cabeza. Ordenar y cortar
  // —en vez de decidir uno a uno con un umbral— garantiza que salga
  // exactamente el numero esperado y no "aproximadamente".
  const pct = Math.max(0, Math.min(100, samplePct));
  const wanted = Math.round((rest.length * pct) / 100);

  const sampled = [...rest]
    .sort((a, b) => lotteryValue(a.attemptId, seed) - lotteryValue(b.attemptId, seed))
    .slice(0, wanted);

  const selected = [
    ...candidates
      .filter((c) => manualSet.has(c.attemptId))
      .map((c) => ({ ...c, selection: "manual" })),
    ...flagged.map((c) => ({ ...c, selection: "flagged" })),
    ...sampled.map((c) => ({ ...c, selection: "random" }))
  ];

  return {
    selected,
    summary: {
      total: candidates.length,
      flagged: flagged.length,
      random: sampled.length,
      manual: manualSet.size,
      selected: selected.length,
      // Cuanto tiempo de clase cuesta. Es el dato que decide si el muestreo
      // se puede aplicar de verdad o se queda en el papel.
      estimatedMinutes: selected.length * 3
    }
  };
}

module.exports = { selectForDefense, lotteryValue };
