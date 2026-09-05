"use strict";

const { toNumber } = require("../../lib/numbers");

/**
 * Estadistica robusta para la deteccion de anomalias.
 *
 * POR QUE MEDIANA Y MAD, NO MEDIA Y DESVIACION ESTANDAR
 *
 * Un grupo tiene 30 o 40 estudiantes. Con esa muestra, un solo caso extremo
 * —alguien que dejo la pestana abierta media hora— arrastra la media y infla la
 * desviacion estandar lo suficiente como para que ningun otro caso parezca
 * anomalo. Es decir: el tramposo mas evidente esconde a los demas.
 *
 * La mediana y la desviacion absoluta mediana (MAD) no se mueven por valores
 * extremos, que es exactamente lo que hace falta cuando lo que se busca SON los
 * valores extremos.
 */

/** Ordena una copia numerica ascendente, descartando lo que no sea finito. */
function clean(values) {
  return values
    .map(toNumber)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
}

function median(values) {
  const sorted = clean(values);
  if (sorted.length === 0) return null;

  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

/** Percentil por interpolacion lineal. `p` en [0, 1]. */
function percentile(values, p) {
  /**
   * `p` es una FRACCION entre 0 y 1, no un porcentaje.
   *
   * Antes se recortaba con `Math.min(1, ...)`, asi que llamar
   * `percentile(notas, 25)` devolvia el maximo sin protestar. Un percentil 25
   * que sale igual al 75 no salta a la vista en una pantalla de estadisticas:
   * hay que estar mirandolo. Ahora falla en vez de mentir. Ver PLAN.md §15, H-047.
   */
  if (!Number.isFinite(p) || p < 0 || p > 1) {
    throw new RangeError(`percentile() espera una fraccion entre 0 y 1, recibio ${p}.`);
  }

  const sorted = clean(values);
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];

  const position = (sorted.length - 1) * p;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);

  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

/**
 * Desviacion absoluta mediana, escalada para ser comparable con la desviacion
 * estandar en una distribucion normal (factor 1.4826).
 */
function mad(values) {
  const sorted = clean(values);
  if (sorted.length === 0) return null;

  const center = median(sorted);
  const deviations = sorted.map((v) => Math.abs(v - center));
  return median(deviations) * 1.4826;
}

/**
 * Puntuacion z robusta: cuantas MAD se aleja un valor de la mediana.
 *
 * Devuelve null cuando la dispersion es cero —todo el grupo respondio en el
 * mismo tiempo—, porque ahi la nocion de "atipico" no significa nada y forzar
 * un numero produciria falsos positivos.
 */
function robustZ(value, values) {
  if (!Number.isFinite(toNumber(value))) return null;

  const center = median(values);
  const spread = mad(values);

  if (center === null || spread === null || spread === 0) return null;
  return (toNumber(value) - center) / spread;
}

/** Resumen habitual de una serie. */
function summarize(values) {
  const sorted = clean(values);
  if (sorted.length === 0) {
    return { n: 0, median: null, p10: null, p90: null, mad: null, min: null, max: null };
  }

  return {
    n: sorted.length,
    median: median(sorted),
    p10: percentile(sorted, 0.1),
    p90: percentile(sorted, 0.9),
    mad: mad(sorted),
    min: sorted[0],
    max: sorted[sorted.length - 1]
  };
}

/**
 * Coeficiente de variacion robusto: dispersion relativa al centro.
 *
 * Sirve para detectar la firma de "latencia demasiado uniforme": alguien que
 * transcribe cada pregunta a una herramienta externa tarda un tiempo parecido
 * en todas, mientras que quien resuelve tarda poco en las faciles y mucho en
 * las dificiles.
 */
function robustCv(values) {
  const center = median(values);
  const spread = mad(values);
  if (center === null || spread === null || center === 0) return null;
  return spread / Math.abs(center);
}

module.exports = { median, percentile, mad, robustZ, summarize, robustCv, clean, toNumber };
