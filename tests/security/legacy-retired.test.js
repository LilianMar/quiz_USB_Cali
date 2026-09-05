"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * El quiz anterior quedo dado de baja (H-029).
 *
 * Una ruta retirada tiende a volver: alguien restaura un archivo, alguien
 * reactiva un router "por compatibilidad". Estas pruebas fallan si eso pasa.
 *
 * Lo que se verifica no es que el codigo no exista —eso no lo puede ver una
 * prueba— sino que no haya NINGUNA forma de escribir un resultado ni de crear
 * una identidad sin autenticarse.
 */
describe("seguridad: el quiz anterior esta dado de baja", () => {
  let ctx;

  before(async () => {
    ctx = await createTestApp();
  });

  after(() => ctx.close());

  /* ================= Las tres vias de escritura ================= */

  describe("endpoints sin autenticar retirados", () => {
    const retirados = [
      ["/api/submit", { name: "Quien Sea", totalQuestions: 10, correctAnswers: 10, violations: 0, events: [] }],
      ["/api/register-arrival", { name: "Quien Sea" }],
      ["/api/check-approval", { name: "Quien Sea" }]
    ];

    for (const [url, body] of retirados) {
      test(`POST ${url} ya no existe`, async () => {
        const response = await createClient(ctx.app).post(url, body);
        assert.equal(response.status, 404, "debe responder 404, no procesar la peticion");
      });

      test(`POST ${url} tampoco existe con sesion docente`, async () => {
        // No es que falte permiso: es que la ruta no esta. Si respondiera 401
        // o 403 significaria que sigue montada.
        const client = createClient(ctx.app);
        await client.login({ email: ADMIN.email, password: ADMIN.password });

        const response = await client.post(url, body);
        assert.equal(response.status, 404);
      });
    }

    test("no se puede crear un resultado nuevo por ninguna via publica", async () => {
      const antes = ctx.db.prepare("SELECT COUNT(*) AS n FROM legacy_results").get().n;

      const client = createClient(ctx.app);
      for (const url of ["/api/submit", "/api/v1/submit", "/api/legacy/submit"]) {
        await client.post(url, {
          name: "Intruso",
          totalQuestions: 10,
          correctAnswers: 10,
          violations: 0,
          events: []
        });
      }

      const despues = ctx.db.prepare("SELECT COUNT(*) AS n FROM legacy_results").get().n;
      assert.equal(despues, antes, "ninguna ruta debe haber escrito una fila");
    });
  });

  /* ================= El cliente ================= */

  describe("el cliente heredado ya no se sirve", () => {
    const archivos = ["/index.html", "/app.js", "/questions.js", "/styles.css"];

    for (const url of archivos) {
      test(`GET ${url} responde 404`, async () => {
        const response = await createClient(ctx.app).get(url);
        assert.equal(response.status, 404);
      });
    }

    test("questions.js no expone las respuestas correctas (hallazgo C1)", async () => {
      // Era el hallazgo original: answerIndex viajaba al navegador.
      const response = await createClient(ctx.app).get("/questions.js");
      assert.equal(response.status, 404);
      assert.ok(!/answerIndex/.test(response.text || ""), "no debe quedar rastro del banco");
    });
  });

  /* ================= La raiz ================= */

  describe("la raiz redirige segun quien llegue", () => {
    test("sin sesion va al login", async () => {
      const response = await createClient(ctx.app).get("/");
      assert.equal(response.status, 302);
      assert.equal(response.headers.location, "/login");
    });

    test("con sesion docente va al panel", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const response = await client.get("/");
      assert.equal(response.status, 302);
      assert.equal(response.headers.location, "/docente");
    });

    test("con sesion de estudiante va a su panel, no al login", async () => {
      // Mandar al login a alguien ya autenticado es un bucle: entra, se
      // autentica y vuelve a caer donde estaba.
      const student = await ctx.factory.createStudent({
        email: "raiz@prueba.co",
        fullName: "Estudiante Raiz"
      });

      const client = createClient(ctx.app);
      await client.login({ email: student.email, password: STUDENT_PASSWORD });

      const response = await client.get("/");
      assert.equal(response.status, 302);
      assert.equal(response.headers.location, "/estudiante");
    });

    test("la raiz no devuelve HTML del quiz anterior", async () => {
      const response = await createClient(ctx.app).get("/");
      assert.ok(!/Quiz de/i.test(response.text || ""), "no debe servir la portada vieja");
    });
  });

  /* ================= El historico se conserva ================= */

  describe("el historico sigue consultable", () => {
    test("los resultados anteriores no se borraron", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const response = await client.get("/api/results");
      assert.equal(response.status, 200, "dar de baja la escritura no toca la lectura");
      assert.ok(Array.isArray(response.body));
    });

    test("la exportacion a CSV sigue disponible para la docente", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const response = await client.get("/api/results.csv");
      assert.equal(response.status, 200);
      assert.match(response.headers["content-type"], /text\/csv/);
    });

    test("las tablas del historico siguen existiendo", async () => {
      const tablas = ctx.db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'legacy_%'")
        .all()
        .map((t) => t.name);

      assert.ok(tablas.includes("legacy_results"));
      assert.ok(tablas.includes("legacy_approvals"));
      assert.ok(tablas.includes("legacy_result_events"));
    });
  });
});
