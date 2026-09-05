"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Cierre automatico de intentos vencidos.
 *
 * Se escribe al revisar el despliegue: `closeExpiredAttempts` existia, estaba
 * exportada, funcionaba... y NADIE la llamaba. Ni el servidor ni una prueba.
 *
 * El efecto en un examen real: quien cierra el portatil y se va deja su intento
 * en 'in_progress' para siempre. Sin nota, y apareciendo como "presentando" en
 * el monitor. Pasa el primer dia que alguien se marcha antes de tiempo.
 */
describe("integracion: cierre de intentos vencidos", () => {
  let ctx;
  let assessment;
  let student;
  let grupoId;

  before(async () => {
    ctx = await createTestApp();
    const teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);
    const { course, group } = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });

    const bank = ctx.repos.questionRepo.createBank({ courseId: course.id, name: "Banco" });
    const questions = [1, 2, 3].map((n) =>
      ctx.repos.questionRepo.createQuestion({
        bankId: bank.id,
        type: "multiple_choice",
        stem: `Pregunta ${n}: resuelve el ejercicio planteado y elige una opcion`,
        points: 1,
        options: ["A", "B", "C", "D"].map((label, i) => ({ label: `${label}${n}`, isCorrect: i === 0 }))
      })
    );

    assessment = ctx.repos.assessmentRepo.create({
      courseId: course.id,
      title: "Quiz con plazo",
      status: "open",
      durationMinutes: 30,
      createdBy: teacher.id,
      requireDeclaration: false
    });
    ctx.repos.assessmentRepo.setQuestions(
      assessment.id,
      questions.map((q) => ({ questionId: q.id, points: null }))
    );

    student = await ctx.factory.createStudent({
      email: "abandona@prueba.co",
      fullName: "Estudiante Que Se Va"
    });
    ctx.factory.enroll(group.id, student.id);
    grupoId = group.id;
  });

  after(() => ctx.close());

  /**
   * Empieza un intento, responde una y "se va". Luego vence el plazo.
   *
   * Cada llamada usa un estudiante NUEVO: con un solo intento permitido,
   * reutilizar el mismo haria que la segunda llamada recibiera el intento ya
   * cerrado en vez de uno nuevo.
   */
  async function intentoAbandonado() {
    const alumno = await ctx.factory.createStudent({
      email: `abandona-${Math.random()}@prueba.co`,
      fullName: "Estudiante Que Se Va"
    });
    ctx.factory.enroll(grupoId, alumno.id);

    const client = createClient(ctx.app);
    await client.login({ email: alumno.email, password: STUDENT_PASSWORD });

    const started = await client.startAttempt(assessment.id);
    const attemptId = started.body.attempt.id;

    const state = await client.get(`/api/v1/attempts/${attemptId}`);
    const item = state.body.attempt.item;

    // Se responde con la clave correcta REAL, leida de la base. Las opciones
    // van barajadas, asi que dar por hecho que la primera es la correcta haria
    // que el puntaje esperado dependiera del azar.
    const guardado = ctx.repos.attemptRepo
      .listItemsWithAnswers(attemptId)
      .find((i) => i.question_id === item.questionId);

    await client.post(`/api/v1/attempts/${attemptId}/answers`, {
      questionId: item.questionId,
      answerKey: guardado.correct_key
    });

    // El plazo pasa. Se mueve la fecha en la base porque esperar 30 minutos en
    // una prueba no es una opcion.
    ctx.db
      .prepare("UPDATE attempts SET deadline_at = datetime('now', '-1 minute') WHERE id = ?")
      .run(attemptId);

    return attemptId;
  }

  test("un intento abandonado queda 'in_progress' hasta que alguien barre", async () => {
    const attemptId = await intentoAbandonado();

    const antes = ctx.db.prepare("SELECT status, answer_grade FROM attempts WHERE id = ?").get(attemptId);
    assert.equal(antes.status, "in_progress", "sigue abierto: nadie lo ha tocado");
    assert.equal(antes.answer_grade, null, "y sin nota");
  });

  test("el barrido lo cierra y lo califica", async () => {
    const attemptId = await intentoAbandonado();

    const cerrados = ctx.services.attemptService.closeExpiredAttempts();
    assert.ok(cerrados >= 1, "debe cerrar al menos el abandonado");

    const despues = ctx.db.prepare("SELECT status, answer_grade FROM attempts WHERE id = ?").get(attemptId);
    assert.equal(despues.status, "auto_submitted");
    assert.notEqual(despues.answer_grade, null, "debe quedar calificado con lo que respondio");
  });

  test("califica solo lo respondido, no lo que quedo en blanco", async () => {
    const attemptId = await intentoAbandonado();
    ctx.services.attemptService.closeExpiredAttempts();

    const row = ctx.db
      .prepare("SELECT raw_score, max_score FROM attempts WHERE id = ?")
      .get(attemptId);

    assert.equal(row.max_score, 3, "las tres preguntas cuentan en el maximo");
    assert.equal(row.raw_score, 1, "solo acerto la que alcanzo a responder");
  });

  test("no toca los intentos todavia en plazo", async () => {
    const client = createClient(ctx.app);
    const otro = await ctx.factory.createStudent({
      email: `enplazo-${Math.random()}@prueba.co`,
      fullName: "Estudiante En Plazo"
    });
    ctx.factory.enroll(grupoId, otro.id);

    await client.login({ email: otro.email, password: STUDENT_PASSWORD });
    const started = await client.startAttempt(assessment.id);

    ctx.services.attemptService.closeExpiredAttempts();

    const row = ctx.db
      .prepare("SELECT status FROM attempts WHERE id = ?")
      .get(started.body.attempt.id);
    assert.equal(row.status, "in_progress", "a este le queda tiempo");
  });

  test("barrer dos veces no cambia nada", async () => {
    // Es lo que permite ejecutarlo cada minuto sin miedo.
    const attemptId = await intentoAbandonado();

    ctx.services.attemptService.closeExpiredAttempts();
    const primera = ctx.db.prepare("SELECT * FROM attempts WHERE id = ?").get(attemptId);

    ctx.services.attemptService.closeExpiredAttempts();
    const segunda = ctx.db.prepare("SELECT * FROM attempts WHERE id = ?").get(attemptId);

    assert.deepEqual(segunda, primera, "el segundo barrido debe ser inocuo");
  });
});
