"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Inyeccion: CSV, SQL y XSS almacenado.
 *
 * Estas pruebas se escribieron originalmente contra /api/submit,
 * /api/register-arrival y /api/check-approval. Esos endpoints se retiraron
 * (H-029), pero las defensas que verificaban siguen vivas y son las mismas
 * —csvSafe, sentencias preparadas, validacion con Zod, CSP—, asi que se
 * portaron al motor nuevo en vez de borrarse.
 *
 * Portar y no borrar importa: la cobertura no debe desaparecer porque cambie
 * la puerta de entrada. Lo que se protege es el dato, no la ruta.
 */
describe("seguridad: inyeccion", () => {
  let ctx;
  let admin;
  let group;

  before(async () => {
    ctx = await createTestApp();
    admin = createClient(ctx.app);
    await admin.login({ email: ADMIN.email, password: ADMIN.password });

    const teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);
    group = ctx.factory.createCourseWithGroup({ teacherId: teacher.id }).group;
  });

  after(() => ctx.close());

  /* ================= CSV ================= */

  describe("inyeccion de formulas en CSV", () => {
    test("un nombre con = sale escapado en la exportacion", async () => {
      // La fila se crea por el repositorio: el endpoint que la creaba ya no
      // existe, pero la exportacion —que es donde vive el riesgo— si.
      ctx.repos.legacyRepo.saveResult({
        submittedAt: new Date().toISOString(),
        studentName: '=cmd|"/c calc"!A1',
        totalQuestions: 10,
        correctAnswers: 7,
        grade: 3.5,
        violations: 0,
        events: []
      });

      const csv = await admin.get("/api/results.csv");
      assert.equal(csv.status, 200);
      assert.ok(csv.text.includes("'=cmd"), "el prefijo peligroso debe llevar apostrofo");
      assert.ok(!/(^|,)=cmd/.test(csv.text), "no debe quedar ninguna celda que empiece por =");
    });

    test("tambien escapa los otros tres prefijos peligrosos", async () => {
      // Excel y LibreOffice evaluan =, +, - y @. Cubrir solo = deja tres puertas.
      for (const prefix of ["+", "-", "@"]) {
        ctx.repos.legacyRepo.saveResult({
          submittedAt: new Date().toISOString(),
          studentName: `${prefix}HYPERLINK("http://evil.co")`,
          totalQuestions: 10,
          correctAnswers: 5,
          grade: 2.5,
          violations: 0,
          events: []
        });
      }

      const csv = await admin.get("/api/results.csv");
      for (const prefix of ["+", "-", "@"]) {
        assert.ok(
          !new RegExp(`(^|,)\\${prefix}HYPERLINK`).test(csv.text),
          `una celda no puede empezar por ${prefix}`
        );
      }
    });
  });

  /* ================= SQL ================= */

  describe("inyeccion SQL", () => {
    const payloads = [
      "Robert'); DROP TABLE users;--",
      "' OR '1'='1",
      "admin'--"
    ];

    for (const payload of payloads) {
      test(`sentencias preparadas neutralizan: ${payload.slice(0, 20)}`, async () => {
        const client = createClient(ctx.app);

        // El codigo de matricula viaja a una consulta por igualdad. Si se
        // concatenara, "' OR '1'='1" devolveria un grupo cualquiera.
        const response = await client.post("/api/v1/auth/register", {
          email: `sql${Math.random().toString(36).slice(2)}@prueba.co`,
          password: STUDENT_PASSWORD,
          fullName: "Estudiante Prueba",
          enrollCode: payload
        });

        assert.ok(response.status >= 400, "un codigo inventado no puede matricular");

        // Las tablas deben seguir existiendo y con sus filas.
        const users = ctx.db.prepare("SELECT COUNT(*) AS n FROM users").get();
        assert.ok(users.n >= 1, "la tabla users debe sobrevivir");
      });
    }

    test("el payload en el correo no abre sesion", async () => {
      const client = createClient(ctx.app);
      const response = await client.login({
        email: "' OR '1'='1",
        password: "lo-que-sea-123"
      });

      assert.ok(response.status >= 400, "no debe autenticar a nadie");
      assert.ok(ctx.db.prepare("SELECT COUNT(*) AS n FROM users").get().n >= 1);
    });
  });

  /* ================= XSS ================= */

  describe("XSS almacenado", () => {
    test("el payload se guarda como texto, sin interpretarse", async () => {
      const payload = "<img src=x onerror=alert(1)>";
      const client = createClient(ctx.app);

      const created = await client.post("/api/v1/auth/register", {
        email: "xss@prueba.co",
        password: STUDENT_PASSWORD,
        fullName: payload,
        enrollCode: group.enroll_code
      });
      assert.equal(created.status, 201);

      const list = await admin.get(`/api/v1/groups/${group.id}/students`);
      const found = list.body.students.find((s) => s.fullName === payload);

      assert.ok(found, "debe guardarse tal cual, sin escapar en la base");
      // La defensa esta en el render: el panel usa textContent, nunca innerHTML.
      // Aqui se verifica que la API no lo convierte en HTML por su cuenta.
      assert.equal(found.fullName, payload);
    });

    test("la CSP prohibe scripts en linea", async () => {
      const response = await createClient(ctx.app).get("/healthz");
      const csp = response.headers["content-security-policy"];

      assert.ok(csp, "debe haber CSP");
      assert.match(csp, /script-src 'self'/);
      assert.ok(!/script-src[^;]*unsafe-inline/.test(csp), "script-src no debe permitir unsafe-inline");
      assert.ok(!/script-src[^;]*unsafe-eval/.test(csp), "script-src no debe permitir unsafe-eval");
    });
  });

  /* ================= Validacion de entrada ================= */

  describe("validacion de entrada", () => {
    test("rechaza un nombre vacio", async () => {
      const client = createClient(ctx.app);
      const response = await client.post("/api/v1/auth/register", {
        email: "vacio@prueba.co",
        password: STUDENT_PASSWORD,
        fullName: "  ",
        enrollCode: group.enroll_code
      });

      assert.equal(response.status, 400);
      assert.equal(response.body.error.code, "VALIDATION_ERROR");
    });

    test("rechaza un nombre de 500 caracteres", async () => {
      const client = createClient(ctx.app);
      const response = await client.post("/api/v1/auth/register", {
        email: "largo@prueba.co",
        password: STUDENT_PASSWORD,
        fullName: "A".repeat(500),
        enrollCode: group.enroll_code
      });

      assert.equal(response.status, 400);
    });

    test("rechaza un correo que no lo es", async () => {
      const client = createClient(ctx.app);
      const response = await client.post("/api/v1/auth/register", {
        email: "no-es-un-correo",
        password: STUDENT_PASSWORD,
        fullName: "Estudiante Prueba",
        enrollCode: group.enroll_code
      });

      assert.equal(response.status, 400);
    });

    test("rechaza un cuerpo JSON malformado", async () => {
      const client = createClient(ctx.app);
      await client.refreshCsrf();
      const response = await client.agent
        .post("/api/v1/auth/register")
        .set("X-CSRF-Token", client.csrfToken)
        .set("Content-Type", "application/json")
        .send("{esto no es json");

      assert.equal(response.status, 400);
    });
  });
});
