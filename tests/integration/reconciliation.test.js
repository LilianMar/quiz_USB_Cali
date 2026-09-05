"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, OTHER_TEACHER, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Reconciliacion de resultados heredados (Fase 1).
 *
 * Se escribe en la revision general del proyecto: este flujo tenia un 35 % de
 * cobertura, y era ademas el unico archivo de rutas que preparaba su propio SQL.
 * Al moverlo al repositorio hacia falta una red que demostrara que seguia
 * funcionando; refactorizar codigo sin pruebas es cambiarlo a ciegas.
 *
 * Lo que verifica: la docente puede asociar un resultado del quiz anterior a una
 * cuenta real, deshacerlo, y nadie mas puede tocarlo.
 */
describe("integracion: reconciliacion de resultados heredados", () => {
  let ctx;
  let teacher;
  let group;
  let student;

  before(async () => {
    ctx = await createTestApp();
    teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);

    const created = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });
    group = created.group;

    student = await ctx.factory.createStudent({
      email: "alejandro@prueba.co",
      fullName: "Alejandro Ramirez Lara"
    });
    ctx.factory.enroll(group.id, student.id);

    const insert = ctx.db.prepare(`
      INSERT INTO legacy_results
        (external_id, submitted_at, student_name, total_questions, correct_answers,
         grade, violations)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    // Uno nombra a una persona; el otro a tres. Es el caso real de los 26
    // registros importados: 13 no corresponden a un solo estudiante (H-007).
    insert.run("1", "2026-05-26T13:26:48Z", "Alejandro Ramirez Lara", 15, 7, 2.33, 0);
    insert.run("2", "2026-05-26T14:00:00Z", "Lau,sam y yosh", 15, 11, 3.67, 0);
  });

  after(() => ctx.close());

  async function teacherClient() {
    const client = createClient(ctx.app);
    await client.login({ email: ADMIN.email, password: ADMIN.password });
    return client;
  }

  test("lista los resultados y senala los que nombran a un grupo", async () => {
    const client = await teacherClient();
    const { body, status } = await client.get("/api/v1/legacy/results");

    assert.equal(status, 200);
    assert.equal(body.results.length, 2);
    assert.equal(body.stats.total, 2);

    const grupal = body.results.find((r) => r.studentName === "Lau,sam y yosh");
    assert.equal(grupal.looksLikeGroup, true, "una coma delata que son varios");

    const individual = body.results.find((r) => r.studentName === "Alejandro Ramirez Lara");
    assert.equal(individual.looksLikeGroup, false);
  });

  test("asocia un resultado a una cuenta real", async () => {
    const client = await teacherClient();
    const { body } = await client.get("/api/v1/legacy/results");
    const individual = body.results.find((r) => !r.looksLikeGroup);

    const response = await client.post("/api/v1/legacy/reconcile", {
      resultId: individual.id,
      studentId: student.id,
      groupId: group.id
    });

    assert.equal(response.status, 200);

    const row = ctx.db
      .prepare("SELECT reconciled_user_id, reconciled_at FROM legacy_results WHERE id = ?")
      .get(individual.id);

    assert.equal(row.reconciled_user_id, student.id);
    assert.ok(row.reconciled_at, "debe quedar cuando se asocio");
  });

  test("el recuento refleja lo asignado", async () => {
    const client = await teacherClient();
    const { body } = await client.get("/api/v1/legacy/results");
    assert.equal(body.stats.assigned, 1);
  });

  test("se puede deshacer", async () => {
    // Asociar mal un resultado a una cuenta es facil —13 de los 26 nombran a
    // varias personas— asi que deshacerlo tiene que ser igual de facil.
    const client = await teacherClient();
    const { body } = await client.get("/api/v1/legacy/results");
    const asignado = body.results.find((r) => r.reconciledName);

    const response = await client.post(`/api/v1/legacy/reconcile/${asignado.id}/clear`);
    assert.equal(response.status, 200);

    const despues = await client.get("/api/v1/legacy/results");
    assert.equal(despues.body.stats.assigned, 0);
  });

  test("un estudiante no puede ver los resultados heredados", async () => {
    const client = createClient(ctx.app);
    await client.login({ email: student.email, password: STUDENT_PASSWORD });

    const response = await client.get("/api/v1/legacy/results");
    assert.equal(response.status, 403);
  });

  test("un estudiante no puede reconciliar", async () => {
    const client = createClient(ctx.app);
    await client.login({ email: student.email, password: STUDENT_PASSWORD });

    const response = await client.post("/api/v1/legacy/reconcile", {
      resultId: 1,
      studentId: student.id
    });
    assert.equal(response.status, 403);
  });

  test("rechaza un resultado que no existe", async () => {
    const client = await teacherClient();
    const response = await client.post("/api/v1/legacy/reconcile", {
      resultId: 99999,
      studentId: student.id
    });
    assert.equal(response.status, 404);
  });

  test("no se puede asociar a una cuenta de otra docente", async () => {
    const otherTeacher = await ctx.factory.createTeacher({
      ...OTHER_TEACHER,
      email: `otra-recon-${Math.random()}@prueba.co`
    });
    const ajeno = await ctx.factory.createStudent({
      email: `ajeno-${Math.random()}@prueba.co`,
      fullName: "Estudiante Ajeno"
    });

    const otro = ctx.factory.createCourseWithGroup({
      teacherId: otherTeacher.id,
      code: `AJENA-${Math.floor(Math.random() * 1000)}`,
      name: "Materia ajena"
    });
    ctx.factory.enroll(otro.group.id, ajeno.id);

    const client = await teacherClient();
    const { body } = await client.get("/api/v1/legacy/results");

    const response = await client.post("/api/v1/legacy/reconcile", {
      resultId: body.results[0].id,
      studentId: ajeno.id,
      groupId: otro.group.id
    });

    assert.ok(
      response.status >= 400,
      "un grupo de otra docente no puede recibir resultados de este curso"
    );
  });
});
