"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const {
  createTestApp,
  ADMIN,
  OTHER_TEACHER,
  STUDENT_PASSWORD
} = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Analitica de deteccion (Fase 2C).
 *
 * Dos cosas que verificar y no confundir:
 *
 *  1. Que la analitica NO se filtre. Expone quien acerto que, latencias y
 *     telemetria: es material sensible tanto para otro docente como para un
 *     estudiante.
 *  2. Que los indicadores funcionen sobre datos reales, no solo en las pruebas
 *     unitarias con datos sinteticos.
 */
describe("analitica de deteccion", () => {
  let ctx;
  let teacher;
  let course;
  let group;
  let assessment;
  let students = [];

  before(async () => {
    ctx = await createTestApp();
    teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);

    const created = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });
    course = created.course;
    group = created.group;

    const bank = ctx.repos.questionRepo.createBank({ courseId: course.id, name: "Banco" });

    const questions = [
      { stem: "¿Cuanto es 2 + 2?", options: ["3", "4", "5", "6"], correct: 1 },
      { stem: "¿Cuanto es 3 x 3?", options: ["6", "9", "12", "15"], correct: 1 },
      { stem: "¿Cuanto es 10 / 2?", options: ["2", "4", "5", "10"], correct: 2 }
    ].map((q) =>
      ctx.repos.questionRepo.createQuestion({
        bankId: bank.id,
        type: "multiple_choice",
        stem: q.stem,
        points: 1,
        options: q.options.map((label, i) => ({ label, isCorrect: i === q.correct }))
      })
    );

    assessment = ctx.repos.assessmentRepo.create({
      courseId: course.id,
      title: "Quiz analizado",
      status: "open",
      durationMinutes: 30,
      shuffleQuestions: false,
      createdBy: teacher.id
    });

    ctx.repos.assessmentRepo.setQuestions(
      assessment.id,
      questions.map((q) => ({ questionId: q.id, points: null }))
    );

    for (const name of ["Ana Perez", "Luis Diaz", "Carla Soto"]) {
      const email = `${name.toLowerCase().replace(" ", ".")}@analitica.co`;
      const student = await ctx.factory.createStudent({ email, fullName: name });
      ctx.factory.enroll(group.id, student.id);
      students.push(student);
    }

    // Cada estudiante presenta y responde las tres preguntas.
    for (const student of students) {
      const client = createClient(ctx.app);
      await client.login({ email: student.email, password: STUDENT_PASSWORD });

      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      for (let i = 0; i < 3; i += 1) {
        const state = await client.get(`/api/v1/attempts/${attemptId}`);
        if (state.body.finished || !state.body.attempt.item) break;

        const item = state.body.attempt.item;
        await client.post(`/api/v1/attempts/${attemptId}/answers`, {
          questionId: item.questionId,
          answerKey: item.options[0].key
        });
      }

      await client.post(`/api/v1/attempts/${attemptId}/submit`);
    }
  });

  after(() => ctx.close());

  async function teacherClient() {
    const client = createClient(ctx.app);
    await client.login({ email: ADMIN.email, password: ADMIN.password });
    return client;
  }

  /* ================= Aislamiento ================= */

  describe("aislamiento", () => {
    test("un estudiante no puede ver la analitica", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: students[0].email, password: STUDENT_PASSWORD });

      const response = await client.get(`/api/v1/assessments/${assessment.id}/analytics`);
      assert.equal(response.status, 403);
    });

    test("otra docente no puede ver la analitica de esta evaluacion", async () => {
      const other = await ctx.factory.createTeacher(OTHER_TEACHER);
      const client = createClient(ctx.app);
      await client.login({ email: other.email, password: OTHER_TEACHER.password });

      const response = await client.get(`/api/v1/assessments/${assessment.id}/analytics`);
      assert.equal(response.status, 404, "404 y no 403: no se confirma que exista");
    });

    test("sin sesion responde 401", async () => {
      const response = await createClient(ctx.app).get(
        `/api/v1/assessments/${assessment.id}/analytics`
      );
      assert.equal(response.status, 401);
    });

    test("el reporte por item tambien esta protegido", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: students[0].email, password: STUDENT_PASSWORD });

      const response = await client.get(`/api/v1/assessments/${assessment.id}/item-stats`);
      assert.equal(response.status, 403);
    });
  });

  /* ================= Contenido ================= */

  describe("panel de anomalias", () => {
    test("devuelve un intento por estudiante que entrego", async () => {
      const client = await teacherClient();
      const response = await client.get(`/api/v1/assessments/${assessment.id}/analytics`);

      assert.equal(response.status, 200);
      assert.equal(response.body.attempts.length, 3);
      assert.equal(response.body.summary.attempts, 3);
    });

    test("cada intento trae nivel y razones legibles", async () => {
      const client = await teacherClient();
      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/analytics`);

      for (const attempt of body.attempts) {
        assert.ok(["alta", "media", "baja", "ninguna"].includes(attempt.level));
        assert.ok(Array.isArray(attempt.reasons));
        assert.ok(attempt.studentName);
      }
    });

    test("viene ordenado por gravedad", async () => {
      const client = await teacherClient();
      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/analytics`);

      const scores = body.attempts.map((a) => a.score);
      assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
    });

    test("la respuesta incluye la advertencia de uso", async () => {
      const client = await teacherClient();
      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/analytics`);

      assert.ok(body.disclaimer, "la API debe recordar que esto no es prueba de fraude");
      assert.match(body.disclaimer, /No son prueba/i);
    });

    test("detecta a quien respondio mas rapido de lo que se puede leer", async () => {
      const client = await teacherClient();
      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/analytics`);

      // Las respuestas de la prueba se dan en milisegundos, mucho mas rapido
      // que el tiempo de lectura: los tres deben salir marcados.
      const withSignals = body.attempts.filter((a) => a.signals.tooFast.length > 0);
      assert.equal(withSignals.length, 3, "las tres entregas fueron instantaneas");
    });

    test("registra la consulta en la auditoria", async () => {
      const client = await teacherClient();
      await client.get(`/api/v1/assessments/${assessment.id}/analytics`);

      const row = ctx.db
        .prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'analytics.viewed'")
        .get();
      assert.ok(row.n > 0, "consultar quien es sospechoso debe quedar registrado");
    });
  });

  /* ================= Reporte por item ================= */

  describe("reporte por item", () => {
    test("agrega el acierto por pregunta y por tema", async () => {
      const client = await teacherClient();
      const response = await client.get(`/api/v1/assessments/${assessment.id}/item-stats`);

      assert.equal(response.status, 200);
      assert.equal(response.body.items.length, 3);
      assert.ok(Array.isArray(response.body.byTopic));

      for (const item of response.body.items) {
        assert.ok(item.accuracy === null || (item.accuracy >= 0 && item.accuracy <= 100));
      }
    });

    test("ordena los temas de menor a mayor acierto", async () => {
      const client = await teacherClient();
      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/item-stats`);

      const values = body.byTopic.map((t) => t.accuracy ?? 100);
      assert.deepEqual(values, [...values].sort((a, b) => a - b));
    });
  });

  /* ================= Contraste ================= */

  describe("contraste entre evaluaciones", () => {
    test("rechaza comparar una evaluacion consigo misma", async () => {
      const client = await teacherClient();
      const response = await client.get(
        `/api/v1/assessments/${assessment.id}/contrast/${assessment.id}`
      );
      assert.equal(response.status, 400);
    });

    test("rechaza comparar con una evaluacion de otra materia", async () => {
      const otherCourse = ctx.factory.createCourseWithGroup({
        teacherId: teacher.id,
        code: "OTRA-1",
        name: "Otra materia"
      });

      const foreign = ctx.repos.assessmentRepo.create({
        courseId: otherCourse.course.id,
        title: "De otra materia",
        status: "open",
        durationMinutes: 20,
        createdBy: teacher.id
      });

      const client = await teacherClient();
      const response = await client.get(
        `/api/v1/assessments/${assessment.id}/contrast/${foreign.id}`
      );
      assert.equal(response.status, 400);
    });

    test("no concluye con muy pocos datos", async () => {
      const second = ctx.repos.assessmentRepo.create({
        courseId: course.id,
        title: "Segunda evaluacion",
        status: "open",
        durationMinutes: 20,
        createdBy: teacher.id
      });

      const client = await teacherClient();
      const response = await client.get(
        `/api/v1/assessments/${assessment.id}/contrast/${second.id}`
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.flagged.length, 0);
      assert.ok(response.body.note, "debe explicar por que no concluye");
    });
  });
});
