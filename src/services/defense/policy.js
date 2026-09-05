"use strict";

const { clamp, round2, toNumber } = require("../../lib/numbers");

/**
 * Como se convierte una sustentacion en nota (Fase 2E).
 *
 * Dos politicas, configurables por evaluacion:
 *
 *   confirm   (por defecto)  La sustentacion VERIFICA. Confirma -> la nota del
 *                            quiz queda firme. Parcial -> se aplica un factor.
 *                            No confirma -> la nota es la de la sustentacion.
 *
 *   weighted                 La sustentacion EVALUA. final = 0,2*quiz + 0,8*sust.
 *                            Es la misma formula del Modulo 3.
 *
 * `confirm` es la recomendada porque el objetivo es verificar autoria, no volver
 * a examinar: cuesta un tercio del tiempo de clase.
 *
 * REGLA QUE ATRAVIESA TODO EL MODULO: la sustentacion **nunca sube** la nota
 * bajo `confirm`. Verificar que el trabajo es suyo confirma lo que ya obtuvo; no
 * es una segunda oportunidad de mejorarla. Si se quiere que sume, esa es
 * exactamente la politica `weighted`, y se elige a proposito.
 *
 * Ver EVALUACION_ANTITRAMPAS.md §9.3.1.
 */

const OUTCOMES = ["confirmed", "partial", "not_confirmed", "absent"];

/**
 * Calcula la nota final.
 *
 * @param {object} input
 * @param {number} input.provisionalGrade  nota del quiz
 * @param {string} input.outcome           confirmed | partial | not_confirmed | absent
 * @param {string} input.policy            confirm | weighted
 * @param {number} input.partialFactor     factor de "parcial" (0,7 por defecto)
 * @param {number} input.defenseGrade      nota de la sustentacion (solo weighted)
 * @param {number} input.scaleMax          nota maxima del curso
 */
function resolveDefense({
  provisionalGrade,
  outcome,
  policy = "confirm",
  partialFactor = 0.7,
  defenseGrade = null,
  scaleMax = 5
}) {
  if (!OUTCOMES.includes(outcome)) {
    throw new Error(`Resultado de sustentacion desconocido: ${outcome}`);
  }

  /**
   * La AUSENCIA de nota no es un cero.
   *
   * `Number(null)` y `Number("")` valen 0 en JavaScript. Si se usara `Number()`
   * a secas, un intento sin calificar entraria aqui como si hubiera sacado
   * cero, y la sustentacion "confirmaria" ese cero dejandolo firme. Es el mismo
   * descuido de H-024, en otro modulo y con la misma consecuencia: una nota
   * inventada contra alguien que no hizo nada mal.
   */
  const provisional = toNumber(provisionalGrade);

  if (!Number.isFinite(provisional)) {
    throw new Error("La nota provisional no es un numero.");
  }

  /**
   * AUSENTE no es lo mismo que NO CONFIRMA.
   *
   * Quien no se presenta puede haber estado enfermo. Poner un cero
   * automatico convertiria una inasistencia en una sancion por fraude, que es
   * una acusacion que el sistema no tiene con que sostener. Se deja la nota en
   * suspenso y decide la docente.
   */
  if (outcome === "absent") {
    return {
      finalGrade: null,
      pending: true,
      explanation:
        "No se presento a la sustentacion. La nota queda en suspenso: no se " +
        "asigna un cero automatico porque faltar no es lo mismo que no sustentar."
    };
  }

  if (policy === "weighted") {
    const defense = toNumber(defenseGrade);
    if (!Number.isFinite(defense)) {
      throw new Error(
        defenseGrade === null || defenseGrade === undefined || defenseGrade === ""
          ? "La politica ponderada necesita la nota de la sustentacion."
          : "La nota de la sustentacion no es un numero."
      );
    }

    return {
      finalGrade: round2(clamp(0.2 * provisional + 0.8 * defense, 0, scaleMax)),
      pending: false,
      explanation: `20 % del quiz (${round2(provisional)}) + 80 % de la sustentacion (${round2(defense)}).`
    };
  }

  /* ---- Politica 'confirm' ---- */

  if (outcome === "confirmed") {
    return {
      finalGrade: round2(provisional),
      pending: false,
      explanation: "Sustentacion confirmada: la nota del quiz queda firme."
    };
  }

  if (outcome === "partial") {
    const factor = clamp(Number(partialFactor), 0, 1);
    return {
      finalGrade: round2(clamp(provisional * factor, 0, scaleMax)),
      pending: false,
      explanation:
        `Sustentacion parcial: se aplica el factor ${factor} sobre ${round2(provisional)}.`
    };
  }

  // not_confirmed
  return {
    finalGrade: 0,
    pending: false,
    explanation:
      "No sustento el trabajo entregado. La nota es la de la sustentacion, no la del quiz."
  };
}

module.exports = { resolveDefense, OUTCOMES };
