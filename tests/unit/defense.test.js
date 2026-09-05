"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const { selectForDefense, lotteryValue } = require("../../src/services/defense/selection");
const { pickProbeItems } = require("../../src/services/defense/probes");
const { resolveDefense } = require("../../src/services/defense/policy");

/**
 * Sustentacion en clase (Fase 2E).
 *
 * Dos propiedades se prueban con mas insistencia que el resto, porque son las
 * que sostienen el modulo ante una reclamacion:
 *
 *  1. El sorteo es REPRODUCIBLE. "¿Por que a mi?" tiene que poder responderse
 *     rehaciendo el sorteo, no con "porque si".
 *  2. La sustentacion NUNCA sube la nota bajo la politica de confirmacion.
 *     Verificar autoria no es una segunda oportunidad.
 */
describe("sustentacion en clase", () => {
  /* ================= Muestreo ================= */

  describe("seleccion por muestreo", () => {
    const grupo = (n, marcados = []) =>
      Array.from({ length: n }, (_, i) => ({
        attemptId: i + 1,
        studentId: 100 + i,
        studentName: `Estudiante ${i + 1}`,
        grade: 4,
        flagged: marcados.includes(i + 1)
      }));

    test("los marcados entran SIEMPRE", () => {
      const { selected } = selectForDefense(grupo(30, [3, 7, 19]), {
        samplePct: 0,
        seed: "e:1"
      });

      const ids = selected.map((s) => s.attemptId);
      for (const marcado of [3, 7, 19]) {
        assert.ok(ids.includes(marcado), `el intento ${marcado} debe entrar`);
      }
    });

    test("del resto se sortea el porcentaje pedido", () => {
      const { summary } = selectForDefense(grupo(30, [3, 7, 19]), {
        samplePct: 25,
        seed: "e:1"
      });

      // 27 sin marcar, 25 % -> 7 (redondeado)
      assert.equal(summary.flagged, 3);
      assert.equal(summary.random, 7);
      assert.equal(summary.selected, 10);
    });

    test("el sorteo es REPRODUCIBLE", () => {
      // Es lo que permite responder "¿por que a mi?" meses despues. Con
      // Math.random() la respuesta seria "porque si".
      const a = selectForDefense(grupo(30), { samplePct: 25, seed: "e:1" });
      const b = selectForDefense(grupo(30), { samplePct: 25, seed: "e:1" });

      assert.deepEqual(
        a.selected.map((s) => s.attemptId),
        b.selected.map((s) => s.attemptId)
      );
    });

    test("dos evaluaciones sortean a personas distintas", () => {
      const a = selectForDefense(grupo(30), { samplePct: 25, seed: "e:1" });
      const b = selectForDefense(grupo(30), { samplePct: 25, seed: "e:2" });

      assert.notDeepEqual(
        a.selected.map((s) => s.attemptId),
        b.selected.map((s) => s.attemptId)
      );
    });

    test("quien se elige a mano no se sortea dos veces", () => {
      const { selected, summary } = selectForDefense(grupo(30, [5]), {
        samplePct: 25,
        seed: "e:1",
        manual: [5, 11]
      });

      const ids = selected.map((s) => s.attemptId);
      assert.equal(ids.filter((id) => id === 5).length, 1, "sin duplicados");
      assert.equal(summary.manual, 2);
      assert.equal(selected.find((s) => s.attemptId === 11).selection, "manual");
    });

    test("informa cuanto tiempo de clase cuesta", () => {
      // Es el dato que decide si el muestreo se puede aplicar de verdad.
      const { summary } = selectForDefense(grupo(30, [1, 2]), { samplePct: 25, seed: "e:1" });
      assert.equal(summary.estimatedMinutes, summary.selected * 3);
    });

    test("con 0 % solo entran los marcados", () => {
      const { summary } = selectForDefense(grupo(30, [4]), { samplePct: 0, seed: "e:1" });
      assert.equal(summary.selected, 1);
    });

    test("con 100 % entra todo el grupo", () => {
      const { summary } = selectForDefense(grupo(12, [4]), { samplePct: 100, seed: "e:1" });
      assert.equal(summary.selected, 12);
    });

    test("un grupo sin nadie marcado tambien sortea", () => {
      const { summary } = selectForDefense(grupo(20), { samplePct: 25, seed: "e:1" });
      assert.equal(summary.flagged, 0);
      assert.equal(summary.random, 5);
    });

    test("el sorteo reparte, no ordena por lista", () => {
      // Si el valor de sorteo siguiera el id, sustentar siempre tocaria a los
      // primeros de la lista y el muestreo dejaria de ser impredecible.
      const valores = Array.from({ length: 10 }, (_, i) => lotteryValue(i + 1, "e:1"));
      const ordenados = [...valores].sort((a, b) => a - b);
      assert.notDeepEqual(valores, ordenados);
    });
  });

  /* ================= Items sonda ================= */

  describe("items sonda", () => {
    const item = (id, extra = {}) => ({
      question_id: id,
      position: id - 1,
      stem: `Pregunta ${id}`,
      options_json: JSON.stringify([
        { key: "a", label: "A" },
        { key: "b", label: "B" }
      ]),
      is_canary: 0,
      type: "multiple_choice",
      seed: null,
      ...extra
    });

    const answer = (id, correct) => [
      id,
      { question_id: id, answer_key: "a", is_correct: correct ? 1 : 0, latency_ms: 5000 }
    ];

    test("solo propone ejercicios que ACERTO", () => {
      // Preguntar por uno que fallo no verifica nada: no saber resolverlo es
      // coherente con haberlo fallado honestamente.
      const items = [item(1), item(2), item(3)];
      const answers = new Map([answer(1, true), answer(2, false), answer(3, true)]);

      const probes = pickProbeItems(items, answers);
      assert.deepEqual(probes.map((p) => p.questionId).sort(), [1, 3]);
    });

    test("NUNCA propone un canario", () => {
      // Su respuesta "correcta" es arbitraria: seria pedirle que defienda en el
      // tablero un error inventado por el sistema.
      const items = [item(1), item(2, { is_canary: 1 }), item(3)];
      const answers = new Map([answer(1, true), answer(2, true), answer(3, true)]);

      const probes = pickProbeItems(items, answers, new Set(), 3);
      assert.ok(!probes.some((p) => p.questionId === 2));
    });

    test("prefiere los parametricos", () => {
      const items = [item(1), item(2, { type: "parametric", seed: "s" }), item(3)];
      const answers = new Map([answer(1, true), answer(2, true), answer(3, true)]);

      const probes = pickProbeItems(items, answers, new Set(), 1);
      assert.equal(probes[0].questionId, 2);
      assert.equal(probes[0].parametric, true);
    });

    test("prioriza los que la analitica senalo", () => {
      const items = [item(1), item(2), item(3)];
      const answers = new Map([answer(1, true), answer(2, true), answer(3, true)]);

      const probes = pickProbeItems(items, answers, new Set([3]), 1);
      assert.equal(probes[0].questionId, 3);
      assert.equal(probes[0].suspicious, true);
    });

    test("sin ninguna correcta no propone nada", () => {
      // Quien no acerto nada no necesita demostrar que el trabajo es suyo.
      const items = [item(1), item(2)];
      const answers = new Map([answer(1, false), answer(2, false)]);

      assert.deepEqual(pickProbeItems(items, answers), []);
    });

    test("incluye lo que respondio, para poder contrastarlo", () => {
      const items = [item(1)];
      const answers = new Map([answer(1, true)]);

      const probes = pickProbeItems(items, answers);
      assert.equal(probes[0].studentAnswer, "A");
      assert.equal(probes[0].latencyMs, 5000);
    });
  });

  /* ================= Politicas ================= */

  describe("politica de confirmacion", () => {
    test("confirmar deja firme la nota del quiz", () => {
      const r = resolveDefense({ provisionalGrade: 4.7, outcome: "confirmed" });
      assert.equal(r.finalGrade, 4.7);
    });

    test("NUNCA sube la nota", () => {
      // Verificar autoria confirma lo que ya obtuvo. No es una segunda
      // oportunidad de mejorarla; para eso esta la politica ponderada.
      for (const nota of [0, 1.5, 3, 4.9, 5]) {
        for (const outcome of ["confirmed", "partial", "not_confirmed"]) {
          const r = resolveDefense({ provisionalGrade: nota, outcome });
          assert.ok(r.finalGrade <= nota, `${outcome} sobre ${nota} no puede subir`);
        }
      }
    });

    test("parcial aplica el factor", () => {
      const r = resolveDefense({ provisionalGrade: 4, outcome: "partial", partialFactor: 0.7 });
      assert.equal(r.finalGrade, 2.8);
    });

    test("no confirmar da la nota de la sustentacion", () => {
      const r = resolveDefense({ provisionalGrade: 5, outcome: "not_confirmed" });
      assert.equal(r.finalGrade, 0);
    });

    test("AUSENTE no es lo mismo que NO CONFIRMA", () => {
      // Poner un cero automatico convertiria una inasistencia en una sancion
      // por fraude, que es una acusacion que nada sostiene.
      const r = resolveDefense({ provisionalGrade: 4.7, outcome: "absent" });
      assert.equal(r.finalGrade, null);
      assert.equal(r.pending, true);
      assert.match(r.explanation, /no se asigna un cero automatico/i);
    });
  });

  describe("politica ponderada", () => {
    test("aplica 20 % quiz + 80 % sustentacion", () => {
      const r = resolveDefense({
        provisionalGrade: 5,
        outcome: "confirmed",
        policy: "weighted",
        defenseGrade: 2.5
      });
      assert.equal(r.finalGrade, 3);
    });

    test("aqui SI puede subir la nota, y es a proposito", () => {
      const r = resolveDefense({
        provisionalGrade: 2,
        outcome: "confirmed",
        policy: "weighted",
        defenseGrade: 5
      });
      assert.ok(r.finalGrade > 2);
    });

    test("exige la nota de la sustentacion", () => {
      assert.throws(
        () =>
          resolveDefense({
            provisionalGrade: 4,
            outcome: "confirmed",
            policy: "weighted",
            defenseGrade: null
          }),
        /necesita la nota/i
      );
    });

    test("nunca pasa del maximo de la escala", () => {
      const r = resolveDefense({
        provisionalGrade: 5,
        outcome: "confirmed",
        policy: "weighted",
        defenseGrade: 20,
        scaleMax: 5
      });
      assert.equal(r.finalGrade, 5);
    });

    test("la ausencia manda sobre la politica", () => {
      const r = resolveDefense({
        provisionalGrade: 4,
        outcome: "absent",
        policy: "weighted",
        defenseGrade: 5
      });
      assert.equal(r.finalGrade, null);
    });
  });

  describe("entradas invalidas", () => {
    test("rechaza un resultado desconocido", () => {
      assert.throws(
        () => resolveDefense({ provisionalGrade: 4, outcome: "aprobado" }),
        /desconocido/i
      );
    });

    test("rechaza una nota provisional que no es numero", () => {
      assert.throws(
        () => resolveDefense({ provisionalGrade: null, outcome: "confirmed" }),
        /no es un numero/i
      );
    });
  });
});
