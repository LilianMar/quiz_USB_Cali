"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const {
  computeFinal,
  checkWeights,
  buildGradebook
} = require("../../src/services/gradebook/weighting");
const { summarizeGroup } = require("../../src/services/gradebook/stats");
const { escapeCell, toCsv } = require("../../src/lib/csvSafe");

/**
 * Libro de calificaciones (Fase 5, Modulo 4).
 *
 * La distincion que mas se prueba es entre ACTUAL y PROYECTADA. A mitad de
 * semestre son numeros muy distintos y confundirlos es la forma mas facil de
 * alarmar a un estudiante sin motivo.
 */
describe("libro de calificaciones", () => {
  /* ================= Nota ponderada ================= */

  describe("nota ponderada", () => {
    test("todo cursado: actual y proyectada coinciden", () => {
      const r = computeFinal([
        { weight: 50, grade: 4, published: true },
        { weight: 50, grade: 3, published: true }
      ]);

      assert.equal(r.current, 3.5);
      assert.equal(r.projected, 3.5);
      assert.equal(r.coverage, 100);
    });

    test("a mitad de semestre, actual y proyectada se separan", () => {
      // Es el caso central del modulo: 5,0 en lo cursado no es un 2,5.
      const r = computeFinal([
        { weight: 20, grade: 5, published: true },
        { weight: 30, grade: 5, published: true },
        { weight: 20, grade: null },
        { weight: 30, grade: null }
      ]);

      assert.equal(r.current, 5, "con lo cursado va perfecto");
      assert.equal(r.projected, 2.5, "si no presentara nada mas");
      assert.equal(r.coverage, 50);
      assert.equal(r.missing, 2);
    });

    test("pondera de verdad, no promedia", () => {
      // 5,0 en algo que vale 10 % y 2,0 en algo que vale 90 %.
      const r = computeFinal([
        { weight: 10, grade: 5, published: true },
        { weight: 90, grade: 2, published: true }
      ]);

      assert.equal(r.current, 2.3, "el peso manda sobre el promedio simple");
    });

    test("una nota SIN publicar no cuenta", () => {
      // Todavia puede cambiar: meterla mostraria un numero que se mueve solo
      // al publicar, sin que nadie haya tocado nada.
      const r = computeFinal([
        { weight: 50, grade: 5, published: true },
        { weight: 50, grade: 1, published: false }
      ]);

      assert.equal(r.current, 5);
      assert.equal(r.coverage, 50);
    });

    test("sin ninguna nota devuelve null, no cero", () => {
      const r = computeFinal([{ weight: 100, grade: null }]);
      assert.equal(r.current, null, "un curso sin evaluar no tiene promedio cero");
    });

    test("distingue la ausencia del cero", () => {
      const ausente = computeFinal([{ weight: 100, grade: null, published: true }]);
      const cero = computeFinal([{ weight: 100, grade: 0, published: true }]);

      assert.equal(ausente.current, null);
      assert.equal(cero.current, 0, "un cero real si cuenta");
    });

    test("ignora las evaluaciones sin peso", () => {
      // Un diagnostico con peso 0 no puede mover la definitiva.
      const r = computeFinal([
        { weight: 100, grade: 4, published: true },
        { weight: 0, grade: 1, published: true }
      ]);

      assert.equal(r.current, 4);
    });

    test("la proyectada nunca pasa del maximo", () => {
      const r = computeFinal([{ weight: 50, grade: 5, published: true }], { scaleMax: 5 });
      assert.ok(r.projected <= 5);
    });
  });

  /* ================= Suma de pesos ================= */

  describe("validacion de pesos", () => {
    test("acepta una suma de 100", () => {
      const w = checkWeights([{ weight: 30 }, { weight: 30 }, { weight: 40 }]);
      assert.equal(w.ok, true);
      assert.equal(w.warning, null);
    });

    test("avisa si faltan puntos", () => {
      const w = checkWeights([{ weight: 30 }, { weight: 30 }]);
      assert.equal(w.ok, false);
      assert.match(w.warning, /Faltan 40/);
    });

    test("avisa si sobran", () => {
      const w = checkWeights([{ weight: 60 }, { weight: 60 }]);
      assert.equal(w.ok, false);
      assert.match(w.warning, /más de 100/i);
    });

    test("tolera el redondeo de decimales", () => {
      // 33,33 x 3 = 99,99. No puede saltar la alarma por eso.
      const w = checkWeights([{ weight: 33.33 }, { weight: 33.33 }, { weight: 33.34 }]);
      assert.equal(w.ok, true);
    });
  });

  /* ================= Matriz ================= */

  describe("matriz completa", () => {
    const assessments = [
      { id: 1, title: "Quiz 1", weight: 40 },
      { id: 2, title: "Parcial", weight: 60 }
    ];

    const students = [
      { id: 10, name: "Ana" },
      { id: 11, name: "Luis" }
    ];

    test("arma una celda por estudiante y evaluacion", () => {
      const grades = new Map([
        [10, new Map([[1, { grade: 4, published: true }], [2, { grade: 5, published: true }]])],
        [11, new Map([[1, { grade: 3, published: true }]])]
      ]);

      const { rows } = buildGradebook({ students, assessments, gradesByStudent: grades });

      assert.equal(rows.length, 2);
      assert.equal(rows[0].cells.length, 2);
      assert.equal(rows[0].current, 4.6);
      assert.equal(rows[1].current, 3, "Luis solo tiene una de dos");
    });

    test("distingue 'no presento' de 'sin publicar'", () => {
      // La primera es del estudiante; la segunda es de la docente. Mostrarlas
      // igual haria que la docente buscara al estudiante equivocado.
      const grades = new Map([
        [10, new Map([[1, { grade: 4, published: false }]])],
        [11, new Map()]
      ]);

      const { rows } = buildGradebook({ students, assessments, gradesByStudent: grades });

      assert.equal(rows[0].cells[0].status, "unpublished");
      assert.equal(rows[1].cells[0].status, "missing");
    });

    test("marca quien no alcanza la nota de aprobacion", () => {
      const grades = new Map([
        [10, new Map([[1, { grade: 5, published: true }], [2, { grade: 5, published: true }]])],
        [11, new Map([[1, { grade: 1, published: true }], [2, { grade: 1, published: true }]])]
      ]);

      const { rows } = buildGradebook({
        students,
        assessments,
        gradesByStudent: grades,
        passing: 3
      });

      assert.equal(rows[0].passing, true);
      assert.equal(rows[1].passing, false);
    });

    test("sin notas, aprobar es null y no false", () => {
      // "Todavia no se sabe" no es "no aprueba".
      const { rows } = buildGradebook({
        students,
        assessments,
        gradesByStudent: new Map()
      });

      assert.equal(rows[0].passing, null);
    });
  });

  /* ================= Estadisticas ================= */

  describe("estadisticas del grupo", () => {
    test("calcula los percentiles bien", () => {
      // Con `percentile` esperando fracciones, pasarle 25 devolvia el maximo
      // y p25 salia igual a p75 (H-047).
      const s = summarizeGroup([5, 5, 3.75, 4.5, 2.5, 1.25]);

      assert.ok(s.p25 < s.median, "el percentil 25 debe estar por debajo de la mediana");
      assert.ok(s.p75 > s.p25);
      assert.equal(s.median, 4.13);
    });

    test("avisa cuando promedio y mediana se separan", () => {
      // Dos personas que no presentaron arrastran el promedio lo suficiente
      // como para esconder que el resto va bien.
      const s = summarizeGroup([5, 5, 5, 5, 0, 0]);
      assert.ok(s.note, "esa distancia es en si misma la informacion");
    });

    test("un grupo homogeneo no dispara el aviso", () => {
      const s = summarizeGroup([4, 4.1, 3.9, 4.2, 4]);
      assert.equal(s.note, null);
    });

    test("sin notas no hay promedio cero", () => {
      const s = summarizeGroup([]);
      assert.equal(s.average, null);
      assert.equal(s.count, 0);
      assert.ok(s.note);
    });

    test("la distribucion cubre todas las notas", () => {
      const grades = [0, 1, 2, 3, 4, 5, 5, 4.99];
      const s = summarizeGroup(grades);

      const total = s.distribution.reduce((sum, b) => sum + b.count, 0);
      assert.equal(total, grades.length, "ninguna nota puede quedarse fuera");
    });

    test("un 5,0 exacto cae en la ultima franja", () => {
      const s = summarizeGroup([5]);
      assert.equal(s.distribution[4].count, 1);
    });

    test("cuenta bien quienes aprueban", () => {
      const s = summarizeGroup([1, 2, 3, 4, 5], { passing: 3 });
      assert.equal(s.passingCount, 3);
      assert.equal(s.passing, 60);
    });
  });

  /* ================= Exportacion ================= */

  describe("exportacion CSV", () => {
    test("neutraliza una formula en el nombre", () => {
      // Es el criterio de aceptacion de la fase: un nombre que empieza por =
      // no puede ejecutar nada al abrir el archivo en Excel.
      const cell = escapeCell('=HYPERLINK("http://malo","Reclama tu nota")');
      assert.ok(cell.includes("'="), "debe llevar apostrofo delante");
      assert.ok(!cell.startsWith("="), "no puede empezar por =");
    });

    test("neutraliza los otros prefijos peligrosos", () => {
      for (const prefix of ["=", "+", "-", "@", "\t", "\r"]) {
        const cell = escapeCell(`${prefix}CMD()`);
        assert.ok(cell.startsWith("'") || cell.startsWith('"'), `sin proteger: ${prefix}`);
      }
    });

    test("un nombre normal no se toca", () => {
      assert.equal(escapeCell("Ana Pérez"), "Ana Pérez");
    });

    test("escapa comas y comillas sin romper el formato", () => {
      const csv = toCsv(["Nombre"], [['Ruiz, Ana "la mayor"']]);
      assert.ok(csv.includes('"Ruiz, Ana ""la mayor"""'));
    });

    test("lleva BOM para que Excel no rompa las tildes", () => {
      assert.ok(toCsv(["A"], [["á"]]).startsWith("﻿"));
    });
  });
});
