"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const { computeFinalGrade, scoreRubric } = require("../../src/services/grading/formula");

/**
 * Formula de calificacion (Fase 3, Modulo 3).
 *
 * Es la funcion que decide la nota que va al acta. Los diez primeros casos son
 * los de PLAN.md §16.1, copiados con sus valores exactos: si alguno cambia, o
 * cambio la formula o cambio el acuerdo, y en cualquier caso hay que mirarlo.
 */
describe("formula de calificacion", () => {
  /* ================= Los diez casos del plan ================= */

  describe("casos de PLAN.md §16.1", () => {
    const hibrida = (extra) =>
      computeFinalGrade({
        kind: "hybrid",
        answerWeight: 0.2,
        procedureWeight: 0.8,
        scaleMax: 5,
        ...extra
      });

    test("1 · hibrida, todo perfecto -> 5,00", () => {
      const r = hibrida({ answerGrade: 5, procedureRaw: 10, procedureMax: 10 });
      assert.equal(r.finalGrade, 5);
    });

    test("2 · respuesta correcta, procedimiento parcial -> 3,00", () => {
      // 1,00 + 2,00
      const r = hibrida({ answerGrade: 5, procedureRaw: 5, procedureMax: 10 });
      assert.equal(r.procedureGrade, 2.5);
      assert.equal(r.finalGrade, 3);
    });

    test("3 · respuesta INCORRECTA, procedimiento correcto -> 4,00", () => {
      // El caso que hay que explicarle al grupo el primer dia: premia el proceso.
      const r = hibrida({ answerGrade: 0, procedureRaw: 10, procedureMax: 10 });
      assert.equal(r.finalGrade, 4);
    });

    test("4 · sin procedimiento, politica zero_procedure -> 1,00", () => {
      const r = hibrida({
        answerGrade: 5,
        procedureRaw: null,
        missingProcedurePolicy: "zero_procedure"
      });
      assert.equal(r.finalGrade, 1, "solo el 20 % de la respuesta");
    });

    test("5 · sin procedimiento, politica hold -> null", () => {
      const r = hibrida({
        answerGrade: 5,
        procedureRaw: null,
        missingProcedurePolicy: "hold"
      });
      assert.equal(r.finalGrade, null);
      assert.equal(r.status, "pending");
    });

    test("6 · sin procedimiento, politica void_attempt -> 0,00", () => {
      const r = hibrida({
        answerGrade: 5,
        procedureRaw: null,
        missingProcedurePolicy: "void_attempt"
      });
      assert.equal(r.finalGrade, 0);
    });

    test("7 · parcial en ambos -> 3,47", () => {
      // 0,666 + 2,80
      const r = hibrida({ answerGrade: 3.33, procedureRaw: 7, procedureMax: 10 });
      assert.equal(r.procedureGrade, 3.5);
      assert.equal(r.finalGrade, 3.47);
    });

    test("8 · 100 % manual con rubrica -> 4,00", () => {
      const r = computeFinalGrade({
        kind: "manual",
        procedureRaw: 8,
        procedureMax: 10,
        scaleMax: 5
      });
      assert.equal(r.finalGrade, 4);
    });

    test("9 · 100 % manual sin calificar -> null", () => {
      const r = computeFinalGrade({ kind: "manual", procedureRaw: null, scaleMax: 5 });
      assert.equal(r.finalGrade, null);
      assert.equal(r.status, "pending");
    });

    test("10 · pesos personalizados 30/70 -> 3,30", () => {
      // 1,20 + 2,10
      const r = computeFinalGrade({
        kind: "hybrid",
        answerGrade: 4,
        procedureRaw: 6,
        procedureMax: 10,
        answerWeight: 0.3,
        procedureWeight: 0.7,
        scaleMax: 5
      });
      assert.equal(r.finalGrade, 3.3);
    });
  });

  /* ================= Ausencia frente a cero ================= */

  describe("la ausencia no es un cero", () => {
    test("procedimiento nulo no es procedimiento en cero", () => {
      // Con 'hold' la diferencia es visible: null queda pendiente, 0 califica.
      const ausente = computeFinalGrade({
        kind: "hybrid",
        answerGrade: 5,
        procedureRaw: null,
        procedureMax: 10,
        missingProcedurePolicy: "hold"
      });
      const cero = computeFinalGrade({
        kind: "hybrid",
        answerGrade: 5,
        procedureRaw: 0,
        procedureMax: 10,
        missingProcedurePolicy: "hold"
      });

      assert.equal(ausente.finalGrade, null);
      assert.equal(cero.finalGrade, 1, "un cero real si califica");
    });

    test("cadena vacia se trata como ausencia, no como cero", () => {
      const r = computeFinalGrade({
        kind: "manual",
        procedureRaw: "",
        procedureMax: 10
      });
      assert.equal(r.finalGrade, null);
    });

    test("sin nota en linea la nota es la del procedimiento", () => {
      // Ocurre cuando no presento el quiz pero si entrego la hoja.
      const r = computeFinalGrade({
        kind: "hybrid",
        answerGrade: null,
        procedureRaw: 8,
        procedureMax: 10
      });
      assert.equal(r.finalGrade, 4);
      assert.match(r.explanation, /Sin componente en linea/i);
    });
  });

  /* ================= Limites ================= */

  describe("limites", () => {
    test("nunca pasa del maximo de la escala", () => {
      const r = computeFinalGrade({
        kind: "hybrid",
        answerGrade: 99,
        procedureRaw: 20,
        procedureMax: 10
      });
      assert.equal(r.finalGrade, 5);
    });

    test("nunca es negativa", () => {
      const r = computeFinalGrade({
        kind: "hybrid",
        answerGrade: -3,
        procedureRaw: -5,
        procedureMax: 10
      });
      assert.ok(r.finalGrade >= 0);
    });

    test("rechaza pesos que no suman 1", () => {
      assert.throws(
        () =>
          computeFinalGrade({
            kind: "hybrid",
            answerGrade: 5,
            procedureRaw: 5,
            procedureMax: 10,
            answerWeight: 0.3,
            procedureWeight: 0.8
          }),
        /deben sumar 1/i
      );
    });

    test("rechaza una politica desconocida", () => {
      assert.throws(
        () => computeFinalGrade({ missingProcedurePolicy: "perdonar" }),
        /desconocida/i
      );
    });

    test("funciona con otra escala", () => {
      const r = computeFinalGrade({
        kind: "manual",
        procedureRaw: 8,
        procedureMax: 10,
        scaleMax: 100
      });
      assert.equal(r.finalGrade, 80);
    });
  });

  /* ================= Rubrica ================= */

  describe("puntuacion de la rubrica", () => {
    const criteria = [
      { id: 1, name: "Planteamiento", maxPoints: 2 },
      { id: 2, name: "Desarrollo", maxPoints: 4 },
      { id: 3, name: "Justificacion", maxPoints: 2 },
      { id: 4, name: "Notacion", maxPoints: 2 }
    ];

    test("suma y escala la rubrica de ejemplo (§16.2)", () => {
      const r = scoreRubric(
        [
          { criterionId: 1, points: 2 },
          { criterionId: 2, points: 3 },
          { criterionId: 3, points: 2 },
          { criterionId: 4, points: 1 }
        ],
        criteria
      );

      assert.equal(r.raw, 8);
      assert.equal(r.max, 10);
      assert.equal(r.grade, 4);
    });

    test("un criterio no puede dar mas de su techo", () => {
      // Sin este limite, un 12 sobre 4 compensaria un cero en otro criterio y
      // la nota dejaria de significar lo que dice la rubrica.
      const r = scoreRubric([{ criterionId: 2, points: 12 }], criteria);
      assert.equal(r.raw, 4, "el criterio vale 4 como maximo");
    });

    test("un criterio no puede restar", () => {
      const r = scoreRubric(
        [
          { criterionId: 1, points: 2 },
          { criterionId: 2, points: -10 }
        ],
        criteria
      );
      assert.equal(r.raw, 2);
    });

    test("ningun criterio calificado es 'sin calificar', no 'cero'", () => {
      assert.equal(scoreRubric([], criteria), null);
    });

    test("calificar solo algunos criterios ya produce nota", () => {
      // Es intencional: permite guardar a medias sin perder el trabajo.
      const r = scoreRubric([{ criterionId: 1, points: 2 }], criteria);
      assert.equal(r.raw, 2);
      assert.equal(r.max, 10, "el maximo es el de la rubrica completa");
    });

    test("una rubrica sin criterios no produce nota", () => {
      assert.equal(scoreRubric([{ criterionId: 1, points: 2 }], []), null);
    });

    test("acepta los nombres de columna de la base", () => {
      const r = scoreRubric(
        [{ criterion_id: 1, points: 2 }],
        [{ id: 1, max_points: 2 }]
      );
      assert.equal(r.grade, 5);
    });
  });
});
