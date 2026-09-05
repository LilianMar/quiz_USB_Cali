"use strict";

const { clamp, round2, toNumber } = require("../../lib/numbers");

/**
 * Nota final de una evaluacion manual o hibrida (Modulo 3).
 *
 * Es la funcion mas delicada del proyecto: decide la nota que va al acta. Por
 * eso vive aparte, sin base de datos, sin peticiones y sin dependencias — se
 * puede leer entera, razonar sobre ella y probarla caso por caso.
 *
 * DOS ESCENARIOS SOBRE LA MISMA FORMULA:
 *
 *   manual   La evaluacion se hizo en papel. La nota es la de la rubrica.
 *   hibrida  El estudiante respondio en linea, pero la nota depende de que el
 *            procedimiento a mano respalde la respuesta:
 *
 *                final = 0,20 x respuesta + 0,80 x procedimiento
 *
 * LO QUE ESTA FORMULA DICE, y conviene que los estudiantes lo sepan desde el
 * primer dia: con 20/80, quien plantea y desarrolla impecablemente y comete un
 * error aritmetico al final saca 4,0. Y quien acierta la respuesta sin mostrar
 * como llego, saca 1,0. Es deliberado —premia el proceso— pero es exactamente
 * el tipo de regla que genera reclamaciones si se descubre al ver la nota.
 *
 * Casos de prueba en PLAN.md §16.1. Ver tambien PLAN.md §5.4.3.
 */

/** Politicas para el procedimiento que no llego. */
const MISSING_POLICIES = ["zero_procedure", "hold", "void_attempt"];

/**
 * Suma los puntos de la rubrica y los lleva a la escala del curso.
 *
 * @returns {{raw: number, max: number, grade: number}|null}
 */
function scoreRubric(criterionScores, criteria, scaleMax = 5) {
  if (!Array.isArray(criteria) || criteria.length === 0) return null;

  const pointsById = new Map(
    (criterionScores || []).map((s) => [Number(s.criterionId ?? s.criterion_id), toNumber(s.points)])
  );

  let raw = 0;
  let max = 0;
  let calificados = 0;

  for (const criterion of criteria) {
    const techo = toNumber(criterion.maxPoints ?? criterion.max_points);
    if (!Number.isFinite(techo) || techo <= 0) continue;

    max += techo;

    const puntos = pointsById.get(Number(criterion.id));
    if (Number.isFinite(puntos)) {
      // Un criterio no puede dar mas de su techo ni restar. Sin este limite,
      // un 12 sobre 10 en un criterio compensaria un cero en otro y la nota
      // dejaria de significar lo que dice la rubrica.
      raw += clamp(puntos, 0, techo);
      calificados += 1;
    }
  }

  // Ningun criterio calificado es "sin calificar", no "cero".
  if (max <= 0 || calificados === 0) return null;

  return { raw: round2(raw), max: round2(max), grade: round2((raw / max) * scaleMax) };
}

/**
 * Calcula la nota final.
 *
 * @param {object} input
 * @param {string} input.kind                 'manual' | 'hybrid'
 * @param {number|null} input.answerGrade     nota del componente en linea
 * @param {number|null} input.procedureRaw    puntos obtenidos en la rubrica
 * @param {number|null} input.procedureMax    puntos posibles de la rubrica
 * @param {number} input.answerWeight         0,20 por defecto
 * @param {number} input.procedureWeight      0,80 por defecto
 * @param {string} input.missingProcedurePolicy
 * @param {number} input.scaleMax             nota maxima del curso
 */
function computeFinalGrade({
  kind = "hybrid",
  answerGrade = null,
  procedureRaw = null,
  procedureMax = null,
  answerWeight = 0.2,
  procedureWeight = 0.8,
  missingProcedurePolicy = "zero_procedure",
  scaleMax = 5
} = {}) {
  if (!MISSING_POLICIES.includes(missingProcedurePolicy)) {
    throw new Error(`Politica de procedimiento faltante desconocida: ${missingProcedurePolicy}`);
  }

  const raw = toNumber(procedureRaw);
  const max = toNumber(procedureMax);
  const answer = toNumber(answerGrade);

  const hasProcedure = Number.isFinite(raw) && Number.isFinite(max) && max > 0;

  const procedureGrade = hasProcedure
    ? round2(clamp((raw / max) * scaleMax, 0, scaleMax))
    : null;

  /* ---------------- Evaluacion 100 % manual ---------------- */

  if (kind === "manual") {
    // Sin rubrica calificada no hay nota. Devolver cero seria inventarse un
    // resultado para quien todavia no se ha calificado.
    if (!hasProcedure) {
      return {
        finalGrade: null,
        procedureGrade: null,
        status: "pending",
        explanation: "Sin calificar: falta puntuar la rubrica."
      };
    }

    return {
      finalGrade: procedureGrade,
      procedureGrade,
      status: "graded",
      explanation: `Nota de la rubrica: ${raw} de ${max} puntos.`
    };
  }

  /* ---------------- Evaluacion hibrida ---------------- */

  const pesoR = toNumber(answerWeight);
  const pesoP = toNumber(procedureWeight);

  if (!Number.isFinite(pesoR) || !Number.isFinite(pesoP)) {
    throw new Error("Los pesos deben ser numeros.");
  }
  if (Math.abs(pesoR + pesoP - 1) > 0.001) {
    throw new Error(`Los pesos deben sumar 1. Recibido: ${pesoR} + ${pesoP}.`);
  }

  // Sin componente en linea no hay nada que ponderar: la nota es la del
  // procedimiento. Ocurre cuando el estudiante no presento el quiz pero si
  // entrego la hoja.
  const answerComponent = Number.isFinite(answer) ? clamp(answer, 0, scaleMax) : null;

  if (!hasProcedure) {
    if (missingProcedurePolicy === "hold") {
      return {
        finalGrade: null,
        procedureGrade: null,
        status: "pending",
        explanation:
          "Falta el procedimiento. La nota queda pendiente hasta que se cargue o " +
          "se decida otra cosa."
      };
    }

    if (missingProcedurePolicy === "void_attempt") {
      return {
        finalGrade: 0,
        procedureGrade: 0,
        status: "graded",
        explanation: "Sin procedimiento: la evaluacion se anula por completo."
      };
    }

    // zero_procedure: el procedimiento vale cero, la respuesta conserva su peso.
    const final = answerComponent === null ? 0 : round2(answerComponent * pesoR);
    return {
      finalGrade: final,
      procedureGrade: 0,
      status: "graded",
      explanation:
        `Sin procedimiento: solo cuenta el ${Math.round(pesoR * 100)} % de la respuesta.`
    };
  }

  if (answerComponent === null) {
    return {
      finalGrade: procedureGrade,
      procedureGrade,
      status: "graded",
      explanation:
        "Sin componente en linea: la nota es la del procedimiento. Revisa si el " +
        "estudiante debia presentar el quiz."
    };
  }

  const final = round2(clamp(answerComponent * pesoR + procedureGrade * pesoP, 0, scaleMax));

  return {
    finalGrade: final,
    procedureGrade,
    status: "graded",
    explanation:
      `${Math.round(pesoR * 100)} % de la respuesta (${round2(answerComponent)}) + ` +
      `${Math.round(pesoP * 100)} % del procedimiento (${procedureGrade}).`
  };
}

module.exports = { computeFinalGrade, scoreRubric, MISSING_POLICIES };
