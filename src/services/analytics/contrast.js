"use strict";

const { median, mad, robustZ, toNumber } = require("./stats");

/**
 * Contraste de desempeno entre dos evaluaciones del mismo curso.
 *
 * EL INDICADOR MAS LIMPIO QUE HAY, Y ES GRATIS
 *
 * Ninguna herramienta de vigilancia da una senal tan buena como comparar el
 * desempeno de un estudiante en dos contextos distintos. El caso canonico es
 * "en linea sin supervisar" contra "presencial supervisado", pero funciona con
 * cualquier par: quiz en casa contra quiz en aula, quiz contra sustentacion.
 *
 * Lo que se busca no es una nota baja ni una alta: es una BRECHA grande entre
 * las dos, en un estudiante concreto, cuando el resto del grupo no la tiene.
 *
 * Se compara contra la brecha tipica del grupo, no contra cero: si toda la
 * clase saco mejor nota en la primera evaluacion porque era mas facil, eso no
 * es sospechoso, es que la evaluacion era mas facil.
 *
 * Igual que el resto del modulo: esto senala a quien conviene sustentar
 * (EVALUACION_ANTITRAMPAS.md §9.3.2), no acusa a nadie.
 */

/**
 * @param {Array} rows  [{ studentId, studentName, gradeA, gradeB }]
 * @param {object} options
 * @returns {{gaps, groupGap, flagged}}
 */
function compareAssessments(rows, options = {}) {
  const { minZ = 2, minGap = 1.0 } = options;

  const usable = rows.filter(
    (r) => Number.isFinite(toNumber(r.gradeA)) && Number.isFinite(toNumber(r.gradeB))
  );

  if (usable.length < 3) {
    return {
      gaps: [],
      groupGap: null,
      flagged: [],
      note: "Se necesitan al menos 3 estudiantes con ambas notas para comparar."
    };
  }

  const gaps = usable.map((r) => ({
    ...r,
    gradeA: toNumber(r.gradeA),
    gradeB: toNumber(r.gradeB),
    // Positivo = le fue mejor en A (típicamente, la evaluación sin supervisar).
    gap: toNumber(r.gradeA) - toNumber(r.gradeB)
  }));

  const values = gaps.map((g) => g.gap);
  const groupGap = { median: median(values), mad: mad(values), n: values.length };

  const scored = gaps
    .map((g) => ({ ...g, z: robustZ(g.gap, values) }))
    .sort((x, y) => (y.z ?? -Infinity) - (x.z ?? -Infinity));

  // Solo interesan las brechas hacia arriba: mucho mejor sin supervisión que
  // con ella. La brecha inversa es un mal día, no una señal de integridad.
  const flagged = scored.filter(
    (g) => g.z !== null && g.z >= minZ && g.gap >= minGap
  );

  return { gaps: scored, groupGap, flagged };
}

module.exports = { compareAssessments };
