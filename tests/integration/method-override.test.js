"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");
const { HEADER } = require("../../src/middleware/methodOverride");

/**
 * El firewall que hay delante del dominio de produccion bloquea PUT/DELETE
 * y responde 200 con una pagina propia: la app nunca se entera. El cliente
 * (public/js/api.js) manda esos verbos como POST + esta cabecera; aqui se
 * comprueba, contra la app real y sin mockear nada, que el servidor los trata
 * exactamente igual que el verbo autentico.
 */
describe("sobreescritura de metodo, de punta a punta", () => {
  let ctx;
  let client;
  let course;

  before(async () => {
    ctx = await createTestApp();
    client = createClient(ctx.app);
    await client.login({ email: ADMIN.email, password: ADMIN.password });

    const term = ctx.factory.createTerm();
    const created = await client.post("/api/v1/courses", {
      termId: term.id,
      code: "MAT-101",
      name: "Nombre original",
      gradeScaleMin: 0,
      gradeScaleMax: 5,
      passingGrade: 3
    });
    course = created.body;
  });

  after(() => ctx.close());

  test("POST + X-HTTP-Method-Override: PUT edita igual que un PUT autentico", async () => {
    const csrf = (await client.get("/api/v1/auth/csrf")).body.csrfToken;

    const response = await client.agent
      .post(`/api/v1/courses/${course.id}`)
      .set("X-CSRF-Token", csrf)
      .set(HEADER, "PUT")
      .send({
        code: course.code,
        name: "Nombre editado por POST disfrazado",
        description: "",
        gradeScaleMin: 0,
        gradeScaleMax: 5,
        passingGrade: 3
      });

    assert.equal(response.status, 200);
    assert.equal(response.body.name, "Nombre editado por POST disfrazado");

    const fetched = await client.get(`/api/v1/courses/${course.id}`);
    assert.equal(fetched.body.name, "Nombre editado por POST disfrazado");
  });

  test("un PUT autentico (como usan las pruebas de siempre) sigue funcionando", async () => {
    const response = await client.put(`/api/v1/courses/${course.id}`, {
      code: course.code,
      name: "Editado por PUT de verdad",
      description: "",
      gradeScaleMin: 0,
      gradeScaleMax: 5,
      passingGrade: 3
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.name, "Editado por PUT de verdad");
  });

  test("un POST normal (sin la cabecera) no se confunde con una edicion", async () => {
    // POST /courses crea una materia; si el override se disparara sin la
    // cabecera, esto fallaria de formas raras en vez de crear una materia.
    const term = ctx.factory.createTerm({ code: "otro-periodo" });
    const response = await client.post("/api/v1/courses", {
      termId: term.id,
      code: "OTRA-1",
      name: "Otra materia",
      gradeScaleMin: 0,
      gradeScaleMax: 5,
      passingGrade: 3
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.name, "Otra materia");
  });
});
