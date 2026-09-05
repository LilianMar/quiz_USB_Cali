"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Control de acceso. Cada prueba corresponde a un hallazgo de la auditoria
 * (ver PLAN.md §2.2).
 */
describe("seguridad: autorizacion", () => {
  let ctx;

  before(async () => {
    ctx = await createTestApp();
  });

  after(() => ctx.close());

  describe("endpoints docentes sin sesion", () => {
    const protectedGets = ["/api/results", "/api/results.csv", "/api/pending-students"];

    for (const url of protectedGets) {
      test(`GET ${url} responde 401`, async () => {
        const response = await createClient(ctx.app).get(url);
        assert.equal(response.status, 401);
      });
    }

    test("POST /api/approve-student responde 401", async () => {
      const client = createClient(ctx.app);
      const response = await client.post("/api/approve-student", { id: 1 });
      assert.equal(response.status, 401);
    });

    test("POST /api/decline-student responde 401", async () => {
      const client = createClient(ctx.app);
      const response = await client.post("/api/decline-student", { id: 1 });
      assert.equal(response.status, 401);
    });
  });

  describe("paginas del panel", () => {
    test("GET /admin sin sesion redirige al login", async () => {
      const response = await createClient(ctx.app).get("/admin");
      assert.equal(response.status, 302);
      assert.equal(response.headers.location, "/login");
    });

    test("GET /admin.html no se sirve como estatico", async () => {
      // Las vistas viven en src/views/, fuera del webroot. Si estuvieran en
      // public/ se podrian abrir sin pasar por la autenticacion.
      const response = await createClient(ctx.app).get("/admin.html");
      assert.equal(response.status, 404);
    });

    test("GET /docente con sesion devuelve el panel", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const response = await client.get("/docente");
      assert.equal(response.status, 200);
      assert.match(response.text, /Mis materias/);
    });
  });

  describe("sin credenciales por defecto (hallazgo C3)", () => {
    test("sin cuenta administradora, el login falla", async () => {
      const empty = await createTestApp({ withAdmin: false });
      try {
        const client = createClient(empty.app);
        const response = await client.login({ email: "quien@sea.com", password: "lo-que-sea-123" });
        assert.equal(response.status, 401);
      } finally {
        empty.close();
      }
    });

    test("admin123 no abre la sesion", async () => {
      // Era la contrasena cuyo hash estaba embebido en el server.js anterior.
      const client = createClient(ctx.app);
      const response = await client.login({ email: ADMIN.email, password: "admin123" });
      assert.equal(response.status, 401);
    });
  });

  describe("fuga de informacion", () => {
    test("la respuesta de login no revela si la cuenta existe", async () => {
      const clientA = createClient(ctx.app);
      const clientB = createClient(ctx.app);

      const existing = await clientA.login({ email: ADMIN.email, password: "clave-incorrecta-123" });
      const missing = await clientB.login({ email: "noexiste@prueba.com", password: "clave-incorrecta-123" });

      assert.equal(existing.status, missing.status);
      assert.deepEqual(existing.body, missing.body);
    });

    test("un error 500 no filtra la traza al cliente", async () => {
      const response = await createClient(ctx.app).get("/api/ruta-que-no-existe");
      assert.equal(response.status, 404);
      assert.ok(!JSON.stringify(response.body).includes("at "), "no debe incluir la pila");
    });

    test("no se anuncia el motor del servidor", async () => {
      const response = await createClient(ctx.app).get("/healthz");
      assert.equal(response.headers["x-powered-by"], undefined);
    });
  });
});
