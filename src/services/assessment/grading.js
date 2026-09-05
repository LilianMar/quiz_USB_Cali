"use strict";

/**
 * Calificacion de un intento.
 *
 * ESTE ARCHIVO CIERRA EL HALLAZGO C2.
 *
 * Antes, el navegador enviaba `correctAnswers` y el servidor lo aceptaba: una
 * peticion desde la consola otorgaba 5.0. Aqui la nota se calcula a partir de
 * dos cosas que el cliente no controla:
 *
 *   - los items materializados del intento (`attempt_items.correct_key`), y
 *   - las respuestas guardadas en la base (`attempt_answers`).
 *
 * Nada de lo que llegue en el cuerpo de la peticion de envio participa en el
 * calculo. Las funciones son puras para poder probarlas sin levantar el servidor.
 */

/** Redondeo a 2 decimales estable frente a errores de coma flotante. */
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Compara la respuesta de un item con su clave.
 *
 * @param {object} item   Fila de attempt_items (incluye correct_key y points).
 * @param {object|null} answer Fila de attempt_answers, o null si no respondio.
 * @param {string} type   Tipo de la pregunta.
 * @returns {{isCorrect: boolean, points: number}}
 */
function scoreItem(item, answer, type) {
  const points = Number(item.points) || 0;

  if (!answer) return { isCorrect: false, points: 0 };

  if (type === "numeric") {
    // La clave es "valor|tolerancia" para que el item materializado sea
    // autosuficiente y reproducible. Hay que separarla ANTES de convertir a
    // numero: Number("3.14|0") es NaN.
    const [expectedRaw, toleranceRaw] = String(item.correct_key).split("|");
    const expected = Number(expectedRaw);
    const given = answer.numeric_answer;

    if (
      !Number.isFinite(expected) ||
      given === null ||
      given === undefined ||
      !Number.isFinite(Number(given))
    ) {
      return { isCorrect: false, points: 0 };
    }

    const tolerance = Math.abs(Number(toleranceRaw) || 0);
    const isCorrect = Math.abs(Number(given) - expected) <= tolerance;

    return { isCorrect, points: isCorrect ? points : 0 };
  }

  // Opcion multiple y verdadero/falso: comparacion exacta de claves.
  const isCorrect =
    answer.answer_key !== null &&
    answer.answer_key !== undefined &&
    String(answer.answer_key) === String(item.correct_key);

  return { isCorrect, points: isCorrect ? points : 0 };
}

/**
 * Califica un intento completo.
 *
 * @param {object[]} items   attempt_items CON correct_key.
 * @param {object[]} answers attempt_answers guardadas.
 * @param {Map<number,string>} typeByQuestion  questionId -> tipo.
 * @param {number} scaleMax  Nota maxima del curso (por defecto 5).
 */
function gradeAttempt({ items, answers, typeByQuestion, scaleMax = 5 }) {
  const answerByQuestion = new Map(answers.map((a) => [a.question_id, a]));

  const detail = [];
  let rawScore = 0;
  let maxScore = 0;
  let correctCount = 0;

  for (const item of items) {
    /**
     * Los canarios no puntuan (Fase 2D).
     *
     * Se excluyen AQUI y no poniendoles `points = 0` en la base. La diferencia
     * importa: el item viaja al cliente con su puntaje, y un item que vale
     * cero entre otros que valen uno delata cual es el canario a quien mire la
     * respuesta de la API. Un control que se anuncia solo no controla nada.
     *
     * Un canario tampoco puede restar nota: su unico proposito es vigilar, y
     * el estudiante honesto que se equivoca en el no hizo nada malo.
     */
    if (item.is_canary) continue;

    const type = typeByQuestion.get(item.question_id) || "multiple_choice";
    const answer = answerByQuestion.get(item.question_id) || null;
    const { isCorrect, points } = scoreItem(item, answer, type);

    rawScore += points;
    maxScore += Number(item.points) || 0;
    if (isCorrect) correctCount += 1;

    detail.push({
      questionId: item.question_id,
      position: item.position,
      answered: Boolean(answer),
      isCorrect,
      points
    });
  }

  // Un intento sin items no puede valer 0/0: se marca como no calificable.
  const answerGrade = maxScore > 0 ? round2((rawScore / maxScore) * scaleMax) : null;

  return {
    rawScore: round2(rawScore),
    maxScore: round2(maxScore),
    answerGrade,
    correctCount,
    // Sin contar canarios: el estudiante nunca debe ver un total que no cuadre
    // con las preguntas que se le calificaron.
    totalItems: items.filter((i) => !i.is_canary).length,
    answeredCount: detail.filter((d) => d.answered).length,
    detail
  };
}

module.exports = { gradeAttempt, scoreItem, round2 };
