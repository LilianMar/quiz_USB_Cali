"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const { detectDomain, subtopicsFor, normalize } = require("../../src/services/diagnostic/domains");
const { generateDiagnostic, TYPES } = require("../../src/services/diagnostic/generate");
const T = require("../../src/services/diagnostic/templates");

/**
 * Generacion de diagnosticos (Fase 4, Modulo 2).
 *
 * Lo que se prueba con mas insistencia:
 *
 *  1. Que la generacion sea REPRODUCIBLE. Sin eso, "regenerame el diagnostico
 *     de la semana pasada" no tiene respuesta.
 *  2. Que el camino matematico produzca EJERCICIOS y no plantillas. Es la
 *     diferencia entre un diagnostico util y un cuestionario de apariencia.
 *  3. Que verdadero/falso quede equilibrado. Si no, responder "verdadero" a
 *     todo acierta la mitad por construccion y el reporte no mide nada.
 */
describe("generacion de diagnosticos", () => {
  /* ================= Deteccion de dominio ================= */

  describe("deteccion de dominio", () => {
    test("reconoce matematicas por varias vias", () => {
      for (const texto of [
        ["Dominar el algebra", "Fundamentos"],
        ["Repasar operaciones", "Matemáticas"],
        ["Prepararse", "Cálculo diferencial"],
        ["Razonamiento cuantitativo", "Ingreso"]
      ]) {
        assert.equal(detectDomain(texto[0], texto[1]), "matematicas", texto.join(" / "));
      }
    });

    test("no se confunde con tildes ni mayusculas", () => {
      assert.equal(detectDomain("ESTADÍSTICA descriptiva", ""), "estadistica");
      assert.equal(normalize("Cálculo"), "calculo");
    });

    test("devuelve null si no reconoce nada", () => {
      // El null es informacion util: la interfaz avisa de que los items
      // saldran genericos y hay que revisarlos con mas cuidado.
      assert.equal(detectDomain("Historia del arte barroco", "Renacimiento"), null);
    });

    test("los dominios reconocidos tienen banco de subtemas", () => {
      for (const domain of ["estadistica", "programacion", "fisica", "lengua"]) {
        const subtopics = subtopicsFor(domain);
        assert.ok(Array.isArray(subtopics) && subtopics.length >= 6, domain);
      }
    });

    test("matematicas NO usa banco de subtemas", () => {
      // Va por el camino de los generadores parametricos, que es mejor.
      assert.equal(subtopicsFor("matematicas"), null);
    });
  });

  /* ================= Reproducibilidad ================= */

  describe("reproducibilidad", () => {
    const base = { objetivo: "Dominar fundamentos", tema: "Matemáticas", count: 6 };

    test("misma semilla, mismo diagnostico", () => {
      const a = generateDiagnostic({ ...base, seed: "abc" });
      const b = generateDiagnostic({ ...base, seed: "abc" });
      assert.deepEqual(a.items, b.items);
    });

    test("otra semilla, otro diagnostico", () => {
      const a = generateDiagnostic({ ...base, seed: "abc" });
      const b = generateDiagnostic({ ...base, seed: "xyz" });
      assert.notDeepEqual(a.items, b.items);
    });

    test("no usa Math.random", () => {
      // Se fuerza a que Math.random reviente: si la generacion dependiera de
      // el, esta prueba fallaria.
      const original = Math.random;
      Math.random = () => {
        throw new Error("La generacion no puede depender de Math.random.");
      };

      try {
        generateDiagnostic({ ...base, seed: "sin-random" });
        generateDiagnostic({ objetivo: "X", tema: "Historia", count: 4, seed: "s" });
      } finally {
        Math.random = original;
      }
    });
  });

  /* ================= Camino matematico ================= */

  describe("camino matematico", () => {
    const diag = generateDiagnostic({
      objetivo: "Repasar operaciones antes de cálculo",
      tema: "Matemáticas fundamentales",
      count: 12,
      seed: "mate"
    });

    test("se marca como generado, no como plantilla", () => {
      assert.equal(diag.domain, "matematicas");
      assert.equal(diag.quality, "generated");
    });

    test("produce ejercicios de verdad, no frases sobre conceptos", () => {
      // Las plantillas genericas hablan de "aplicar correctamente el
      // concepto"; un ejercicio real tiene numeros y una respuesta.
      for (const item of diag.items) {
        assert.ok(
          !item.stem.includes("aplica correctamente el concepto"),
          `parece una plantilla: ${item.stem}`
        );
      }
    });

    test("cada item tiene exactamente una correcta", () => {
      for (const item of diag.items) {
        assert.ok(item.correctIndex >= 0, "debe haber una correcta");
        assert.ok(item.correctIndex < item.options.length, "el indice debe existir");
      }
    });

    test("las opciones no se repiten dentro de un item", () => {
      for (const item of diag.items) {
        assert.equal(
          new Set(item.options).size,
          item.options.length,
          `opciones repetidas: ${item.stem}`
        );
      }
    });

    test("cada item lleva su tema, que es lo que agrupa el reporte", () => {
      for (const item of diag.items) {
        assert.ok(item.topic && item.topic.length > 0);
      }
    });
  });

  /* ================= Camino por plantillas ================= */

  describe("camino por plantillas", () => {
    test("usa el banco de subtemas del dominio", () => {
      const diag = generateDiagnostic({
        objetivo: "Comprender la probabilidad",
        tema: "Estadística descriptiva",
        count: 5,
        seed: "est"
      });

      assert.equal(diag.domain, "estadistica");
      assert.equal(diag.quality, "templated");

      const subtopics = subtopicsFor("estadistica");
      for (const item of diag.items) {
        assert.ok(subtopics.includes(item.topic), `tema fuera del banco: ${item.topic}`);
      }
    });

    test("sin dominio recurre a aspectos genericos", () => {
      const diag = generateDiagnostic({
        objetivo: "Analizar obras del barroco",
        tema: "Historia del arte",
        count: 4,
        seed: "arte"
      });

      assert.equal(diag.domain, null);
      assert.equal(diag.items.length, 4);
      for (const item of diag.items) assert.ok(item.stem.includes("Historia del arte"));
    });

    test("verdadero/falso queda equilibrado", () => {
      // Si no lo estuviera, responder "verdadero" a todo acertaria la mitad
      // por construccion y el reporte no mediria nada.
      for (const seed of ["a", "b", "c", "d"]) {
        const diag = generateDiagnostic({
          objetivo: "X",
          tema: "Estadística",
          type: "vf",
          count: 10,
          seed
        });

        const verdaderas = diag.items.filter((i) => i.correctIndex === 0).length;
        assert.equal(verdaderas, 5, `semilla ${seed}: ${verdaderas} verdaderas de 10`);
      }
    });

    test("numera las variantes cuando se repite un concepto", () => {
      // Con bancos cortos y muchos items, el ciclado vuelve a pasar por el
      // mismo concepto. Numerarlas evita que parezca un error de generacion.
      const diag = generateDiagnostic({
        objetivo: "X",
        tema: "Historia del arte",
        count: 20,
        seed: "rep"
      });

      assert.equal(
        new Set(diag.items.map((i) => i.stem)).size,
        diag.items.length,
        "no puede haber dos enunciados identicos"
      );
    });
  });

  /* ================= Entradas y limites ================= */

  describe("entradas y limites", () => {
    test("acepta los tres tipos", () => {
      for (const type of TYPES) {
        const diag = generateDiagnostic({
          objetivo: "X",
          tema: "Estadística",
          type,
          count: 4,
          seed: "t"
        });
        assert.equal(diag.items.length, 4, type);
      }
    });

    test("rechaza un tipo desconocido", () => {
      assert.throws(
        () => generateDiagnostic({ objetivo: "X", tema: "Y", type: "ensayo", seed: "s" }),
        /desconocido/i
      );
    });

    test("acota la cantidad", () => {
      const muchos = generateDiagnostic({ objetivo: "X", tema: "Y", count: 999, seed: "s" });
      assert.ok(muchos.items.length <= 40);

      const ninguno = generateDiagnostic({ objetivo: "X", tema: "Y", count: 0, seed: "s" });
      assert.ok(ninguno.items.length >= 1, "siempre al menos uno");
    });

    test("el gamificado trae narrativa y el de opcion multiple, caso", () => {
      const gam = generateDiagnostic({
        objetivo: "X",
        tema: "Y",
        type: "gamificado",
        count: 3,
        seed: "g"
      });
      const mc = generateDiagnostic({ objetivo: "X", tema: "Y", type: "mc", count: 3, seed: "g" });

      assert.ok(gam.intro && gam.intro.length > 20);
      assert.ok(mc.intro && mc.intro.length > 20);
      assert.notEqual(gam.intro, mc.intro);
    });
  });

  /* ================= Plantillas ================= */

  describe("plantillas", () => {
    test("fill sustituye los marcadores", () => {
      assert.equal(
        T.fill("El {concepto} en {tema}", { concepto: "límite", tema: "cálculo" }),
        "El límite en cálculo"
      );
    });

    test("un marcador sin valor se deja tal cual", () => {
      // Mejor un {objetivo} visible en pantalla que un "undefined": el
      // primero se ve y se corrige, el segundo parece texto.
      assert.equal(T.fill("Falta {objetivo}", {}), "Falta {objetivo}");
    });

    test("hay suficientes distractores para tres por item", () => {
      assert.ok(T.MC_DISTRACTOR_TPLS.length >= 4);
    });
  });
});
