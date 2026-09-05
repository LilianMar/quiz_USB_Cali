"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, OTHER_TEACHER, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Reinicio de la evaluacion de un estudiante.
 *
 * Para cuando el examen se corta por algo ajeno al estudiante: se cayo la red,
 * se apago el equipo. Se descarta el intento y empieza de cero.
 *
 * EL FALLO QUE ESTAS PRUEBAS FIJAN (H-058): anular liberaba el intento para el
 * limite pero el nuevo se numeraba a partir del RECUENTO, que salta los
 * anulados. Resultado: reusaba `attempt_number = 1`, chocaba con el UNIQUE y el
 * estudiante recibia un 500 al volver a entrar. La funcion de reinicio no habia
 * funcionado nunca.
 */
describe("seguridad: reinicio de intentos", () => {
  let ctx;
  let teacher;
  let group;
  let assessment;

  before(async () => {
    ctx = await createTestApp();
    teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);

    const created = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });
    group = created.group;

    const bank = ctx.repos.questionRepo.createBank({
      courseId: created.course.id,
      name: "Banco"
    });
    const questions = [1, 2, 3, 4].map((n) =>
      ctx.repos.questionRepo.createQuestion({
        bankId: bank.id,
        type: "multiple_choice",
        stem: `Pregunta ${n}: resuelve el ejercicio y elige la opcion correcta`,
        points: 1,
        options: ["A", "B", "C", "D"].map((l, i) => ({ label: `${l}${n}`, isCorrect: i === 0 }))
      })
    );

    assessment = ctx.repos.assessmentRepo.create({
      courseId: created.course.id,
      courseGroupId: group.id,
      title: "Parcial",
      status: "open",
      durationMinutes: 60,
      maxAttempts: 1,
      createdBy: teacher.id,
      requireDeclaration: false
    });
    ctx.repos.assessmentRepo.setQuestions(
      assessment.id,
      questions.map((q) => ({ questionId: q.id, points: null }))
    );
  });

  after(() => ctx.close());

  async function teacherClient() {
    const client = createClient(ctx.app);
    await client.login({ email: ADMIN.email, password: ADMIN.password });
    return client;
  }

  /** Un estudiante nuevo que empieza y responde `n` preguntas. */
  async function empezando(n = 2) {
    const student = await ctx.factory.createStudent({
      email: `reset-${Math.random()}@prueba.co`,
      fullName: "Estudiante Cortado"
    });
    ctx.factory.enroll(group.id, student.id);

    const client = createClient(ctx.app);
    await client.login({ email: student.email, password: STUDENT_PASSWORD });

    const started = await client.startAttempt(assessment.id);
    const attemptId = started.body.attempt.id;

    for (let i = 0; i < n; i += 1) {
      const state = await client.get(`/api/v1/attempts/${attemptId}`);
      if (state.body.finished || !state.body.attempt.item) break;
      const item = state.body.attempt.item;
      await client.post(`/api/v1/attempts/${attemptId}/answers`, {
        questionId: item.questionId,
        answerKey: item.options[0].key
      });
    }

    return { student, client, attemptId };
  }

  /* ================= El caso que importa ================= */

  test("tras reiniciar, el estudiante PUEDE volver a entrar", async () => {
    // Es la prueba de H-058: antes devolvia 500.
    const { client, attemptId } = await empezando();
    const teacherCli = await teacherClient();

    const reset = await teacherCli.post(`/api/v1/attempts/${attemptId}/reiniciar`, {
      reason: "Se cayo la red del salon"
    });
    assert.equal(reset.status, 200);
    assert.equal(reset.body.canRetake, true);

    const again = await client.startAttempt(assessment.id);
    assert.equal(again.status, 201, "debe poder empezar un intento NUEVO");
    assert.notEqual(again.body.attempt.id, attemptId);
  });

  test("el intento nuevo empieza limpio", async () => {
    const { client, attemptId } = await empezando(3);
    const teacherCli = await teacherClient();

    await teacherCli.post(`/api/v1/attempts/${attemptId}/reiniciar`, {
      reason: "Se apago el equipo"
    });

    const again = await client.startAttempt(assessment.id);
    const nuevo = again.body.attempt.id;

    assert.equal(
      ctx.repos.attemptRepo.listAnswers(nuevo).length,
      0,
      "no puede heredar respuestas del intento anterior"
    );
    assert.equal(again.body.attempt.progress.answered, 0);
  });

  test("el intento anterior NO se borra", async () => {
    // Borrarlo destruiria la evidencia de lo que si alcanzo a hacer.
    const { attemptId } = await empezando(2);
    const teacherCli = await teacherClient();

    await teacherCli.post(`/api/v1/attempts/${attemptId}/reiniciar`, { reason: "Se corto la luz" });

    const row = ctx.db.prepare("SELECT status, voided_reason FROM attempts WHERE id = ?").get(attemptId);
    assert.equal(row.status, "voided");
    assert.match(row.voided_reason, /Reinicio:/);

    assert.equal(
      ctx.repos.attemptRepo.listAnswers(attemptId).length,
      2,
      "sus respuestas siguen ahi"
    );
  });

  test("queda en auditoria como 'reset', no como 'voided'", async () => {
    // La intencion es lo que hay que poder demostrar meses despues.
    const { attemptId } = await empezando(1);
    const teacherCli = await teacherClient();

    await teacherCli.post(`/api/v1/attempts/${attemptId}/reiniciar`, {
      reason: "Se cerro el navegador"
    });

    const row = ctx.db
      .prepare("SELECT action, old_value, new_value FROM audit_log WHERE entity_id = ? AND action = 'attempt.reset'")
      .get(attemptId);

    assert.ok(row, "debe registrarse como reinicio");
    assert.match(row.new_value, /Se cerro el navegador/);
    assert.match(row.old_value, /answered/, "debe guardar cuanto llevaba respondido");
  });

  /* ================= Guardas ================= */

  test("exige un motivo con sustancia", async () => {
    const { attemptId } = await empezando(1);
    const teacherCli = await teacherClient();

    for (const reason of ["", "x", "  "]) {
      const response = await teacherCli.post(`/api/v1/attempts/${attemptId}/reiniciar`, { reason });
      assert.equal(response.status, 400, `motivo "${reason}" deberia rechazarse`);
    }
  });

  test("reiniciar dos veces no crea intentos de regalo", async () => {
    const { attemptId } = await empezando(1);
    const teacherCli = await teacherClient();

    await teacherCli.post(`/api/v1/attempts/${attemptId}/reiniciar`, { reason: "Se cayo la red" });
    const segunda = await teacherCli.post(`/api/v1/attempts/${attemptId}/reiniciar`, {
      reason: "Se cayo otra vez"
    });

    assert.equal(segunda.status, 409);
  });

  test("un estudiante no puede reiniciarse a si mismo", async () => {
    // Seria un intento infinito con solo pulsar un boton.
    const { client, attemptId } = await empezando(1);

    const response = await client.post(`/api/v1/attempts/${attemptId}/reiniciar`, {
      reason: "quiero volver a empezar"
    });
    assert.equal(response.status, 403);
  });

  test("otra docente no puede reiniciar intentos ajenos", async () => {
    const { attemptId } = await empezando(1);

    const other = await ctx.factory.createTeacher({
      ...OTHER_TEACHER,
      email: `otra-reset-${Math.random()}@prueba.co`
    });
    const client = createClient(ctx.app);
    await client.login({ email: other.email, password: OTHER_TEACHER.password });

    const response = await client.post(`/api/v1/attempts/${attemptId}/reiniciar`, {
      reason: "un motivo cualquiera"
    });
    assert.equal(response.status, 404, "404 y no 403: no se confirma que exista");
  });

  test("avisa si la evaluacion esta cerrada", async () => {
    // La trampa: reiniciar con la evaluacion cerrada deja al estudiante sin el
    // intento viejo y sin poder hacer uno nuevo.
    const { attemptId } = await empezando(1);
    const teacherCli = await teacherClient();

    ctx.repos.assessmentRepo.setStatus(assessment.id, "closed");

    const response = await teacherCli.post(`/api/v1/attempts/${attemptId}/reiniciar`, {
      reason: "Se corto la conexion"
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.canRetake, false);
    assert.match(response.body.warning, /no esta abierta/i);

    ctx.repos.assessmentRepo.setStatus(assessment.id, "open");
  });
});
