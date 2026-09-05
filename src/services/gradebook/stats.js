"use strict";

const { median, percentile, clean } = require("../analytics/stats");
const { round2 } = require("../../lib/numbers");

/**
 * Estadisticas del grupo (Fase 5, Modulo 4).
 *
 * Se reutiliza la estadistica robusta de la Fase 2C: mediana y percentiles, no
 * promedio a secas. El motivo aqui es distinto que alli pero igual de concreto:
 * en un grupo de treinta, dos personas que no presentaron arrastran el promedio
 * lo suficiente como para esconder que el resto va bien.
 *
 * El promedio se calcula igual —es lo que pide el sistema institucional— pero
 * se muestra JUNTO a la mediana. Cuando se separan mucho, esa distancia es en
 * si misma la informacion: significa que el grupo no es homogeneo.
 */

/** Franjas de la distribucion. Cortes pensados para una escala 0–5. */
function buildDistribution(grades, scaleMax = 5, passing = 3) {
  const step = scaleMax / 5;

  const bands = [
    { label: `0 – ${round2(step)}`, from: 0, to: step },
    { label: `${round2(step)} – ${round2(step * 2)}`, from: step, to: step * 2 },
    { label: `${round2(step * 2)} – ${round2(step * 3)}`, from: step * 2, to: step * 3 },
    { label: `${round2(step * 3)} – ${round2(step * 4)}`, from: step * 3, to: step * 4 },
    { label: `${round2(step * 4)} – ${round2(scaleMax)}`, from: step * 4, to: scaleMax }
  ];

  return bands.map((band, index) => ({
    label: band.label,
    // La ultima franja incluye el extremo superior; si no, un 5,0 exacto no
    // caeria en ninguna.
    count: grades.filter((g) =>
      index === bands.length - 1 ? g >= band.from && g <= band.to : g >= band.from && g < band.to
    ).length,
    passing: band.from >= passing
  }));
}

/**
 * Resume las notas de un grupo.
 *
 * Devuelve null en `average` y compañia cuando no hay ninguna nota, en vez de
 * cero. Un grupo sin evaluar no tiene promedio cero: no tiene promedio.
 */
function summarizeGroup(rawGrades, { scaleMax = 5, passing = 3 } = {}) {
  const grades = clean(rawGrades);

  if (grades.length === 0) {
    return {
      count: 0,
      average: null,
      median: null,
      min: null,
      max: null,
      p25: null,
      p75: null,
      passing: null,
      passingCount: 0,
      distribution: buildDistribution([], scaleMax, passing),
      note: "Todavía no hay notas publicadas en este curso."
    };
  }

  const sum = grades.reduce((total, g) => total + g, 0);
  const passingCount = grades.filter((g) => g >= passing).length;

  const average = round2(sum / grades.length);
  const med = round2(median(grades));

  return {
    count: grades.length,
    average,
    median: med,
    min: round2(Math.min(...grades)),
    max: round2(Math.max(...grades)),
    // Fracción, no porcentaje: `percentile(x, 25)` se recorta a 1 y devuelve
    // el máximo. Ver PLAN.md §15, H-047.
    p25: round2(percentile(grades, 0.25)),
    p75: round2(percentile(grades, 0.75)),
    passing: Math.round((passingCount / grades.length) * 100),
    passingCount,
    distribution: buildDistribution(grades, scaleMax, passing),
    // Cuando promedio y mediana se separan, esa distancia ES la informacion:
    // el grupo no es homogeneo y el promedio solo esconde a alguien.
    note:
      Math.abs(average - med) >= scaleMax * 0.1
        ? `El promedio (${average}) y la mediana (${med}) se separan bastante: ` +
          `el grupo no es homogéneo y el promedio por sí solo engaña.`
        : null
  };
}

module.exports = { summarizeGroup, buildDistribution };
