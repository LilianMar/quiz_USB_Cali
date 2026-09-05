"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const seb = require("../../src/services/assessment/seb");
const watermark = require("../../src/services/assessment/watermark");
const canary = require("../../src/services/assessment/canary");
const declaration = require("../../src/services/assessment/declaration");
const { gradeAttempt } = require("../../src/services/assessment/grading");

/**
 * Entorno y disuasion (Fase 2D).
 *
 * Estas tres piezas comparten una propiedad incomoda: su salida se lee como
 * una acusacion. "De aqui salio el examen filtrado", "este marco la clave del
 * companero". Por eso las pruebas insisten mas en los FALSOS POSITIVOS que en
 * los aciertos: un detector que nunca falla en positivo pero acusa a un
 * inocente es peor que no tener detector.
 */
describe("entorno y disuasion", () => {
  /* ================= Safe Exam Browser ================= */

  describe("verificacion de Safe Exam Browser", () => {
    const configKey = "clave-de-configuracion-de-prueba";
    const url = "https://plataforma.usb.co/api/v1/assessments/7/attempts";

    test("acepta la cabecera correcta", () => {
      const hash = seb.expectedConfigKeyHash(url, configKey);
      const status = seb.verifyRequest({
        headers: { [seb.CONFIG_KEY_HEADER]: hash },
        absoluteUrl: url,
        configKey
      });
      assert.equal(status, "verified");
    });

    test("sin cabecera responde 'missing', no 'mismatch'", () => {
      // La diferencia importa: "no usas SEB" y "tu SEB esta mal configurado"
      // se resuelven distinto, y confundirlas hace perder el examen depurando
      // lo que no es.
      const status = seb.verifyRequest({ headers: {}, absoluteUrl: url, configKey });
      assert.equal(status, "missing");
    });

    test("una cabecera inventada responde 'mismatch'", () => {
      const status = seb.verifyRequest({
        headers: { [seb.CONFIG_KEY_HEADER]: "a".repeat(64) },
        absoluteUrl: url,
        configKey
      });
      assert.equal(status, "mismatch");
    });

    test("el hash de OTRA url no sirve", () => {
      // Sin esto, capturar una cabecera valida en cualquier peticion permitiria
      // reusarla en todas las demas.
      const hash = seb.expectedConfigKeyHash("https://plataforma.usb.co/otra", configKey);
      const status = seb.verifyRequest({
        headers: { [seb.CONFIG_KEY_HEADER]: hash },
        absoluteUrl: url,
        configKey
      });
      assert.equal(status, "mismatch");
    });

    test("sin Config Key configurada nunca verifica", () => {
      const status = seb.verifyRequest({
        headers: { [seb.CONFIG_KEY_HEADER]: "loquesea" },
        absoluteUrl: url,
        configKey: null
      });
      assert.equal(status, "missing");
    });

    test("dos claves generadas no coinciden", () => {
      const claves = new Set(Array.from({ length: 50 }, () => seb.generateConfigKey()));
      assert.equal(claves.size, 50);
      assert.ok(seb.generateConfigKey().length >= 40, "debe ser larga, no adivinable");
    });

    test("el archivo .seb bloquea lo que dice bloquear", () => {
      const xml = seb.buildSebConfig({ startUrl: "https://plataforma.usb.co/evaluacion?evaluacion=7" });

      for (const clave of ["enableAltTab", "enablePrintScreen", "allowSwitchToApplications"]) {
        const index = xml.indexOf(`<key>${clave}</key>`);
        assert.ok(index > 0, `debe declarar ${clave}`);
        assert.match(xml.slice(index, index + 80), /<false\/>/, `${clave} debe ir en false`);
      }

      assert.match(xml, /<key>whitelistURLFilter<\/key>/);
      assert.match(xml, /plataforma\.usb\.co/);
    });

    test("el .seb escapa el XML de la url", () => {
      const xml = seb.buildSebConfig({
        startUrl: "https://x.co/?a=1&b=2",
        title: "Parcial <script>"
      });
      assert.ok(!xml.includes("<script>"), "no puede inyectarse marcado en el plist");
      assert.ok(xml.includes("&amp;"), "el & debe ir escapado");
    });

    test("la url absoluta se arma con APP_URL, no con la cabecera Host", () => {
      // Confiar en Host permitiria elegir el dominio y fabricar el hash.
      const req = { originalUrl: "/api/v1/assessments/7/attempts" };
      assert.equal(
        seb.absoluteUrlFor(req, "https://plataforma.usb.co/"),
        "https://plataforma.usb.co/api/v1/assessments/7/attempts"
      );
    });
  });

  /* ================= Marca de agua ================= */

  describe("marca de agua invisible", () => {
    const seed = "semilla-de-prueba";
    const texto =
      "Desde un punto situado a veintiseis metros de la base de una torre se observa " +
      "la parte superior con un angulo de elevacion de treinta grados";

    test("el texto visible no cambia", () => {
      const marcado = watermark.embed(texto, 101, seed);
      assert.notEqual(marcado, texto, "debe insertar algo");
      assert.equal(watermark.strip(marcado), texto, "al quitar la marca debe quedar igual");
    });

    test("dos intentos reciben marcas distintas", () => {
      assert.notEqual(watermark.markFor(101, seed), watermark.markFor(102, seed));
    });

    test("la marca no es predecible sin la semilla", () => {
      // Si se derivara solo del id, conocer un enunciado permitiria fabricar la
      // marca de otro y atribuirle una filtracion que no hizo.
      assert.notEqual(watermark.markFor(101, seed), watermark.markFor(101, "otra-semilla"));
    });

    test("identifica de que intento salio el texto", () => {
      const attempts = Array.from({ length: 40 }, (_, i) => ({
        id: 100 + i,
        watermarkSeed: seed,
        studentName: `Estudiante ${i}`
      }));

      const marcado = watermark.embed(texto, 117, seed);
      const { matches } = watermark.identify(marcado, attempts);

      assert.equal(matches.length, 1);
      assert.equal(matches[0].attemptId, 117);
    });

    test("un tercio del texto basta para identificar", () => {
      const attempts = [{ id: 101, watermarkSeed: seed, studentName: "Ana" }];
      const marcado = watermark.embed(texto, 101, seed);
      const recorte = marcado.slice(0, Math.floor(marcado.length / 3));

      assert.equal(watermark.identify(recorte, attempts).matches.length, 1);
    });

    test("NO acusa a nadie con un texto sin marca", () => {
      const attempts = Array.from({ length: 40 }, (_, i) => ({
        id: 100 + i,
        watermarkSeed: seed,
        studentName: `Estudiante ${i}`
      }));

      const { matches, note } = watermark.identify(texto, attempts);
      assert.equal(matches.length, 0);
      assert.ok(note, "debe explicar por que no concluye");
    });

    test("NO acusa a nadie con una marca truncada", () => {
      // Es el caso peligroso: unos pocos bits coinciden con cualquiera.
      const attempts = Array.from({ length: 40 }, (_, i) => ({
        id: 100 + i,
        watermarkSeed: seed,
        studentName: `Estudiante ${i}`
      }));

      const marcado = watermark.embed(texto, 117, seed);
      const migaja = marcado.slice(0, 20);

      const { matches } = watermark.identify(migaja, attempts);
      assert.equal(matches.length, 0, "con media marca no se senala a nadie");
    });

    test("cero falsos positivos entre 40 estudiantes", () => {
      const attempts = Array.from({ length: 40 }, (_, i) => ({
        id: 100 + i,
        watermarkSeed: seed,
        studentName: `Estudiante ${i}`
      }));

      for (const attempt of attempts) {
        const marcado = watermark.embed(texto, attempt.id, seed);
        const { matches } = watermark.identify(marcado, attempts);
        assert.equal(matches.length, 1, `el intento ${attempt.id} debe senalar a uno solo`);
        assert.equal(matches[0].attemptId, attempt.id);
      }
    });

    test("un enunciado de una sola palabra tambien lleva marca completa", () => {
      const attempts = [{ id: 5, watermarkSeed: seed, studentName: "Ana" }];
      const marcado = watermark.embed("Simplifica", 5, seed);
      assert.equal(watermark.identify(marcado, attempts).matches.length, 1);
    });
  });

  /* ================= Canarios ================= */

  describe("items canario", () => {
    const seed = "semilla-canario";

    const item = {
      question_id: 42,
      position: 3,
      points: 1,
      correct_key: "b",
      options_json: JSON.stringify([
        { key: "a", label: "A" },
        { key: "b", label: "B" },
        { key: "c", label: "C" },
        { key: "d", label: "D" }
      ])
    };

    test("la variante es deterministica", () => {
      const args = { attemptId: 7, questionId: 42, seed, optionCount: 4 };
      assert.equal(canary.variantFor(args), canary.variantFor(args));
    });

    test("intentos distintos reciben variantes distintas", () => {
      const variantes = new Set(
        Array.from({ length: 60 }, (_, i) =>
          canary.variantFor({ attemptId: i, questionId: 42, seed, optionCount: 4 })
        )
      );
      assert.ok(variantes.size >= 3, "las cuatro variantes deben repartirse, no colapsar en una");
    });

    test("el canario NO se delata por valer cero", () => {
      // Un item que vale 0 entre otros que valen 1 se distingue a simple vista
      // en la respuesta de la API. Que no puntue lo decide el calificador.
      const marcado = canary.makeCanary(item, { attemptId: 7, seed });
      assert.equal(marcado.points, 1, "el puntaje visible no cambia");
      assert.equal(marcado.is_canary, 1);
      assert.equal(marcado.correct_key, marcado.canary_variant);
    });

    test("no convierte en canario un item sin opciones", () => {
      const numerico = { ...item, options_json: null };
      assert.equal(canary.makeCanary(numerico, { attemptId: 7, seed }), null);
    });

    test("TODOS los estudiantes comparten la misma pregunta canario", () => {
      // Es la condicion sin la cual el canario no puede detectar nada: la
      // deteccion consiste en que dos personas respondan la MISMA pregunta.
      const preguntas = [11, 12, 13, 14, 15, 16, 17, 18];
      const primera = canary.pickCanaryQuestions(preguntas, 1, "evaluacion:9");

      for (let n = 0; n < 20; n += 1) {
        const otra = canary.pickCanaryQuestions(preguntas, 1, "evaluacion:9");
        assert.deepEqual([...otra], [...primera]);
      }
    });

    test("dos evaluaciones distintas eligen preguntas distintas", () => {
      const preguntas = Array.from({ length: 20 }, (_, i) => 100 + i);
      const elegidas = new Set();
      for (let id = 1; id <= 12; id += 1) {
        elegidas.add([...canary.pickCanaryQuestions(preguntas, 1, `evaluacion:${id}`)][0]);
      }
      assert.ok(elegidas.size > 1, "no puede caer siempre en la misma pregunta");
    });

    test("no elige la misma pregunta dos veces", () => {
      const elegidas = canary.pickCanaryQuestions([1, 2, 3, 4, 5, 6], 2, "evaluacion:3");
      assert.equal(elegidas.size, 2);
    });

    test("no pone canarios en un examen demasiado corto", () => {
      assert.equal(canary.pickCanaryQuestions([1, 2, 3], 1, "evaluacion:1").size, 0);
    });

    test("responder la variante propia no es hallazgo", () => {
      const match = canary.findMatch({
        chosenKey: "b",
        ownVariant: "b",
        otherAttempts: [],
        questionId: 42,
        seed,
        optionCount: 4
      });
      assert.equal(match, null);
    });

    test("el canario no suma ni resta nota", () => {
      const items = [
        { question_id: 1, position: 0, points: 1, correct_key: "x", is_canary: 0 },
        { question_id: 2, position: 1, points: 1, correct_key: "y", is_canary: 1 },
        { question_id: 3, position: 2, points: 1, correct_key: "z", is_canary: 0 }
      ];
      const answers = [
        { question_id: 1, answer_key: "x" },
        { question_id: 2, answer_key: "NO-ES-LA-SUYA" },
        { question_id: 3, answer_key: "z" }
      ];
      const tipos = new Map([[1, "multiple_choice"], [2, "multiple_choice"], [3, "multiple_choice"]]);

      const result = gradeAttempt({ items, answers, typeByQuestion: tipos, scaleMax: 5 });

      assert.equal(result.maxScore, 2, "el canario no entra en el maximo");
      assert.equal(result.answerGrade, 5, "acertar las dos reales debe dar la nota completa");
      assert.equal(result.totalItems, 2, "el total que ve el estudiante no lo incluye");
    });

    test("fallar el canario no baja la nota", () => {
      const items = [
        { question_id: 1, position: 0, points: 1, correct_key: "x", is_canary: 0 },
        { question_id: 2, position: 1, points: 1, correct_key: "y", is_canary: 1 }
      ];
      const tipos = new Map([[1, "multiple_choice"], [2, "multiple_choice"]]);

      const acierta = gradeAttempt({
        items,
        answers: [{ question_id: 1, answer_key: "x" }, { question_id: 2, answer_key: "y" }],
        typeByQuestion: tipos
      });
      const falla = gradeAttempt({
        items,
        answers: [{ question_id: 1, answer_key: "x" }, { question_id: 2, answer_key: "otra" }],
        typeByQuestion: tipos
      });

      assert.equal(acierta.answerGrade, falla.answerGrade, "el canario no puede mover la nota");
    });
  });

  /* ================= Declaracion ================= */

  describe("declaracion de integridad", () => {
    test("acepta el hash vigente", () => {
      assert.ok(declaration.accepts(declaration.DECLARATION_HASH));
    });

    test("rechaza un hash de otra version", () => {
      // Si el texto cambia a mitad de semestre, una pestana abierta con la
      // version anterior no puede dar por aceptado lo que el estudiante no vio.
      assert.equal(declaration.accepts("hash-de-otra-version"), false);
    });

    test("rechaza un 'true' pelado", () => {
      assert.equal(declaration.accepts(true), false);
      assert.equal(declaration.accepts("true"), false);
      assert.equal(declaration.accepts(null), false);
      assert.equal(declaration.accepts(undefined), false);
    });

    test("el texto informa del monitoreo, que es lo que lo hace licito", () => {
      // Ley 1581 de 2012: monitorear sin avisar es una infraccion.
      assert.match(declaration.DECLARATION_TEXT, /tiempo de respuesta/i);
      assert.match(declaration.DECLARATION_TEXT, /cambios de ventana/i);
      assert.match(declaration.DECLARATION_TEXT, /se conservan/i);
    });

    test("los puntos sueltos cubren el texto completo", () => {
      assert.ok(declaration.DECLARATION_POINTS.length >= 5);
      for (const punto of declaration.DECLARATION_POINTS) {
        assert.ok(declaration.DECLARATION_TEXT.includes(punto));
      }
    });
  });
});
