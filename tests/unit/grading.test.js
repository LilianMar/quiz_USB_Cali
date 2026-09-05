"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { gradeAttempt, scoreItem } = require("../../src/services/assessment/grading");

/** Constructor de items para las pruebas. */
const item = (questionId, correctKey, points = 1, position = 0) => ({
  question_id: questionId,
  correct_key: String(correctKey),
  points,
  position
});

const answer = (questionId, answerKey, numericAnswer = null) => ({
  question_id: questionId,
  answer_key: answerKey === null ? null : String(answerKey),
  numeric_answer: numericAnswer
});

const types = (entries) => new Map(entries);

describe("calificacion en el servidor", () => {
  describe("scoreItem: opcion multiple", () => {
    test("acierta cuando la clave coincide", () => {
      const result = scoreItem(item(1, "42", 2), answer(1, "42"), "multiple_choice");
      assert.deepEqual(result, { isCorrect: true, points: 2 });
    });

    test("falla cuando la clave no coincide", () => {
      const result = scoreItem(item(1, "42", 2), answer(1, "43"), "multiple_choice");
      assert.deepEqual(result, { isCorrect: false, points: 0 });
    });

    test("sin respuesta no otorga puntos", () => {
      const result = scoreItem(item(1, "42", 2), null, "multiple_choice");
      assert.deepEqual(result, { isCorrect: false, points: 0 });
    });

    test("una clave nula no acierta", () => {
      const result = scoreItem(item(1, "42"), answer(1, null), "multiple_choice");
      assert.equal(result.isCorrect, false);
    });

    test("compara como texto: 42 y '42' son la misma opcion", () => {
      const result = scoreItem(item(1, 42), { question_id: 1, answer_key: 42 }, "multiple_choice");
      assert.equal(result.isCorrect, true);
    });
  });

  describe("scoreItem: numerica", () => {
    test("acierta con el valor exacto y tolerancia cero", () => {
      const result = scoreItem(item(1, "3.14|0"), answer(1, null, 3.14), "numeric");
      assert.equal(result.isCorrect, true);
    });

    test("respeta la tolerancia", () => {
      const it = item(1, "3.14|0.01");
      assert.equal(scoreItem(it, answer(1, null, 3.145), "numeric").isCorrect, true);
      assert.equal(scoreItem(it, answer(1, null, 3.16), "numeric").isCorrect, false);
    });

    test("acepta desviacion negativa dentro de la tolerancia", () => {
      const result = scoreItem(item(1, "10|0.5"), answer(1, null, 9.6), "numeric");
      assert.equal(result.isCorrect, true);
    });

    test("un valor no numerico falla sin lanzar", () => {
      const result = scoreItem(item(1, "10|0"), answer(1, null, null), "numeric");
      assert.equal(result.isCorrect, false);
    });

    test("acepta cero como respuesta valida", () => {
      const result = scoreItem(item(1, "0|0"), answer(1, null, 0), "numeric");
      assert.equal(result.isCorrect, true, "cero no debe confundirse con 'sin respuesta'");
    });

    test("acepta negativos", () => {
      const result = scoreItem(item(1, "-98|0"), answer(1, null, -98), "numeric");
      assert.equal(result.isCorrect, true);
    });
  });

  describe("gradeAttempt", () => {
    test("calcula la nota sobre la escala del curso", () => {
      const items = [item(1, "a", 1, 0), item(2, "b", 1, 1), item(3, "c", 1, 2)];
      const answers = [answer(1, "a"), answer(2, "x"), answer(3, "c")];

      const result = gradeAttempt({
        items,
        answers,
        typeByQuestion: types([
          [1, "multiple_choice"],
          [2, "multiple_choice"],
          [3, "multiple_choice"]
        ]),
        scaleMax: 5
      });

      assert.equal(result.correctCount, 2);
      assert.equal(result.rawScore, 2);
      assert.equal(result.maxScore, 3);
      assert.equal(result.answerGrade, 3.33, "(2/3) * 5 = 3.33");
    });

    test("respeta los puntajes por pregunta", () => {
      const items = [item(1, "a", 3, 0), item(2, "b", 1, 1)];
      const answers = [answer(1, "a"), answer(2, "x")];

      const result = gradeAttempt({
        items,
        answers,
        typeByQuestion: types([
          [1, "multiple_choice"],
          [2, "multiple_choice"]
        ]),
        scaleMax: 5
      });

      assert.equal(result.rawScore, 3);
      assert.equal(result.maxScore, 4);
      assert.equal(result.answerGrade, 3.75);
    });

    test("todo correcto da la nota maxima", () => {
      const items = [item(1, "a", 1, 0), item(2, "b", 1, 1)];
      const answers = [answer(1, "a"), answer(2, "b")];

      const result = gradeAttempt({
        items,
        answers,
        typeByQuestion: types([
          [1, "multiple_choice"],
          [2, "multiple_choice"]
        ]),
        scaleMax: 5
      });

      assert.equal(result.answerGrade, 5);
    });

    test("sin responder nada da cero", () => {
      const items = [item(1, "a", 1, 0), item(2, "b", 1, 1)];

      const result = gradeAttempt({
        items,
        answers: [],
        typeByQuestion: types([
          [1, "multiple_choice"],
          [2, "multiple_choice"]
        ]),
        scaleMax: 5
      });

      assert.equal(result.answerGrade, 0);
      assert.equal(result.answeredCount, 0);
    });

    test("las preguntas sin responder cuentan como incorrectas, no se descartan", () => {
      const items = [item(1, "a", 1, 0), item(2, "b", 1, 1), item(3, "c", 1, 2)];
      const answers = [answer(1, "a")];

      const result = gradeAttempt({
        items,
        answers,
        typeByQuestion: types([
          [1, "multiple_choice"],
          [2, "multiple_choice"],
          [3, "multiple_choice"]
        ]),
        scaleMax: 5
      });

      assert.equal(result.maxScore, 3, "el denominador es el examen completo");
      assert.equal(result.answerGrade, 1.67);
    });

    test("un intento sin items no es calificable", () => {
      const result = gradeAttempt({
        items: [],
        answers: [],
        typeByQuestion: types([]),
        scaleMax: 5
      });

      assert.equal(result.answerGrade, null, "0/0 no es cero, es indefinido");
    });

    test("respeta una escala distinta de 5", () => {
      const items = [item(1, "a", 1, 0), item(2, "b", 1, 1)];
      const answers = [answer(1, "a")];

      const result = gradeAttempt({
        items,
        answers,
        typeByQuestion: types([
          [1, "multiple_choice"],
          [2, "multiple_choice"]
        ]),
        scaleMax: 100
      });

      assert.equal(result.answerGrade, 50);
    });

    test("mezcla tipos: numerica y opcion multiple en el mismo intento", () => {
      const items = [item(1, "a", 1, 0), item(2, "7.5|0.1", 1, 1)];
      const answers = [answer(1, "a"), answer(2, null, 7.55)];

      const result = gradeAttempt({
        items,
        answers,
        typeByQuestion: types([
          [1, "multiple_choice"],
          [2, "numeric"]
        ]),
        scaleMax: 5
      });

      assert.equal(result.correctCount, 2);
      assert.equal(result.answerGrade, 5);
    });

    test("el detalle informa posicion y acierto por pregunta", () => {
      const items = [item(1, "a", 1, 0), item(2, "b", 1, 1)];
      const answers = [answer(1, "a")];

      const result = gradeAttempt({
        items,
        answers,
        typeByQuestion: types([
          [1, "multiple_choice"],
          [2, "multiple_choice"]
        ]),
        scaleMax: 5
      });

      assert.deepEqual(result.detail, [
        { questionId: 1, position: 0, answered: true, isCorrect: true, points: 1 },
        { questionId: 2, position: 1, answered: false, isCorrect: false, points: 0 }
      ]);
    });
  });

  describe("estabilidad numerica", () => {
    test("no arrastra error de coma flotante", () => {
      const items = Array.from({ length: 3 }, (_, i) => item(i + 1, "a", 0.1, i));
      const answers = items.map((it) => answer(it.question_id, "a"));

      const result = gradeAttempt({
        items,
        answers,
        typeByQuestion: types(items.map((it) => [it.question_id, "multiple_choice"])),
        scaleMax: 5
      });

      assert.equal(result.rawScore, 0.3, "0.1*3 debe dar 0.3, no 0.30000000000000004");
      assert.equal(result.answerGrade, 5);
    });
  });
});
