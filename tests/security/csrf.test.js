"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/** Hallazgo A2: mutaciones sin token CSRF. */
describe("seguridad: CSRF", () => {
  let ctx;

  before(async () => {
    ctx = await createTestApp();
  });

  after(() => ctx.close());

  const mutations = [
    ["/api/v1/auth/login", { email: "quien@sea.com", password: "lo-que-sea" }],
    ["/api/v1/auth/register", { email: "quien@sea.com", password: "lo-que-sea-123", fullName: "Quien Sea", enrollCode: "ABCD1234" }],
    ["/api/v1/auth/logout", {}],
    ["/api/approve-student", { id: 1 }]
  ];

  for (const [url, body] of mutations) {
    test(`POST ${url} sin token responde 403`, async () => {
      const response = await createClient(ctx.app).postWithoutCsrf(url, body);
      assert.equal(response.status, 403);
      assert.equal(response.body.error.code, "FORBIDDEN");
    });
  }

  test("el token se exige antes de saber si la ruta existe", async () => {
    // Una ruta retirada devuelve 403 sin token y 404 con el —nunca al reves—.
    // Si contestara 404 primero, un formulario ajeno podria sondear que rutas
    // hay sin tener token, y la baja de H-029 seria comprobable desde fuera.
    const sinToken = await createClient(ctx.app).postWithoutCsrf("/api/submit", {
      name: "Quien Sea",
      totalQuestions: 10,
      correctAnswers: 5
    });
    assert.equal(sinToken.status, 403);
  });

  test("un token de otra sesion no sirve", async () => {
    const victim = createClient(ctx.app);
    const attacker = createClient(ctx.app);

    await victim.refreshCsrf();
    const stolenToken = victim.csrfToken;

    // El atacante usa su propia cookie con el token de la victima.
    await attacker.refreshCsrf();
    const response = await attacker.agent
      .post("/api/v1/auth/login")
      .set("X-CSRF-Token", stolenToken)
      .send({ email: ADMIN.email, password: ADMIN.password });

    assert.equal(response.status, 403);
  });

  test("con token valido la mutacion pasa", async () => {
    const client = createClient(ctx.app);
    const response = await client.login({ email: ADMIN.email, password: ADMIN.password });
    assert.equal(response.status, 200);
  });

  test("las lecturas no exigen token", async () => {
    const response = await createClient(ctx.app).get("/healthz");
    assert.equal(response.status, 200);
  });

  test("el token cambia al iniciar sesion (regeneracion de sesion)", async () => {
    const client = createClient(ctx.app);

    await client.refreshCsrf();
    const before = client.csrfToken;

    await client.login({ email: ADMIN.email, password: ADMIN.password });
    const after = client.csrfToken;

    assert.notEqual(before, after, "regenerar la sesion debe renovar el token");
  });
});
