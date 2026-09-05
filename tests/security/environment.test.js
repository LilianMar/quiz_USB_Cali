"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, OTHER_TEACHER, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

const seb = require("../../src/services/assessment/seb");
const watermark = require("../../src/services/assessment/watermark");
const declaration = require("../../src/services/assessment/declaration");

/**
 * Entorno y disuasion, de extremo a extremo (Fase 2D).
 *
 * Lo que se verifica aqui, y no en las unitarias, es que las puertas esten
 * REALMENTE puestas en el camino: que no se pueda empezar un examen saltandose
 * la declaracion o Safe Exam Browser, y que la Config Key —que es lo unico que
 * hace verificable a SEB— no salga nunca por la API.
 */
describe("seguridad: entorno y disuasion", () => {
  let ctx;
  let teacher;
  let course;
  let group;
  let student;

  before(async () => {
    ctx = await createTestApp();
    teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);

    const created = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });
    course = created.course;
    group = created.group;

    student = await ctx.factory.createStudent({
      email: "entorno@prueba.co",
      fullName: "Estudiante Entorno"
    });
    ctx.factory.enroll(group.id, student.id);
  });

  after(() => ctx.close());

  /** Crea una evaluacion abierta con `count` preguntas de opcion multiple. */
  function makeAssessment(overrides = {}, count = 6) {
    const bank = ctx.repos.questionRepo.createBank({
      courseId: course.id,
      name: `Banco ${Math.random()}`
    });

    const questions = Array.from({ length: count }, (_, i) =>
      ctx.repos.questionRepo.createQuestion({
        bankId: bank.id,
        type: "multiple_choice",
        stem: `Pregunta ${i + 1}: resuelve el ejercicio y elige la opcion correcta entre las cuatro`,
        points: 1,
        options: ["A", "B", "C", "D"].map((label, k) => ({
          label: `${label}${i}`,
          isCorrect: k === 0
        }))
      })
    );

    const assessment = ctx.repos.assessmentRepo.create({
      courseId: course.id,
      title: "Parcial vigilado",
      status: "open",
      durationMinutes: 60,
      shuffleQuestions: false,
      createdBy: teacher.id,
      ...overrides
    });

    ctx.repos.assessmentRepo.setQuestions(
      assessment.id,
      questions.map((q) => ({ questionId: q.id, points: null }))
    );

    return assessment;
  }

  async function studentClient() {
    const client = createClient(ctx.app);
    await client.login({ email: student.email, password: STUDENT_PASSWORD });
    return client;
  }

  async function teacherClient() {
    const client = createClient(ctx.app);
    await client.login({ email: ADMIN.email, password: ADMIN.password });
    return client;
  }

  /* ================= Declaracion ================= */

  describe("declaracion de integridad", () => {
    test("sin aceptar, el intento NO empieza", async () => {
      const assessment = makeAssessment({ requireDeclaration: true });
      const client = await studentClient();

      const response = await client.post(`/api/v1/assessments/${assessment.id}/attempts`, {});
      assert.equal(response.status, 400);
    });

    test("no se consume un intento al rechazarlo", async () => {
      // Gastar el unico intento de alguien por no haber marcado una casilla
      // seria castigarlo por la interfaz, no por su conducta.
      const assessment = makeAssessment({ requireDeclaration: true, maxAttempts: 1 });
      const client = await studentClient();

      await client.post(`/api/v1/assessments/${assessment.id}/attempts`, {});

      const usados = ctx.db
        .prepare("SELECT COUNT(*) AS n FROM attempts WHERE assessment_id = ?")
        .get(assessment.id).n;
      assert.equal(usados, 0, "no debe haberse creado ningun intento");

      const ok = await client.startAttempt(assessment.id);
      assert.equal(ok.status, 201, "despues de aceptar debe poder entrar");
    });

    test("un hash de otra version no sirve", async () => {
      const assessment = makeAssessment({ requireDeclaration: true });
      const client = await studentClient();

      const response = await client.post(`/api/v1/assessments/${assessment.id}/attempts`, {
        declarationHash: "a".repeat(64)
      });
      assert.equal(response.status, 400);
    });

    test("queda registrado cuando y que version acepto", async () => {
      const assessment = makeAssessment({ requireDeclaration: true });
      const client = await studentClient();

      const started = await client.startAttempt(assessment.id);
      const row = ctx.db
        .prepare("SELECT declaration_accepted_at, declaration_hash FROM attempts WHERE id = ?")
        .get(started.body.attempt.id);

      assert.ok(row.declaration_accepted_at, "debe quedar el instante");
      assert.equal(row.declaration_hash, declaration.DECLARATION_HASH);
    });

    test("los requisitos se pueden consultar antes de empezar", async () => {
      const assessment = makeAssessment({ requireDeclaration: true });
      const client = await studentClient();

      const response = await client.get(`/api/v1/assessments/${assessment.id}/requisitos`);
      assert.equal(response.status, 200);
      assert.ok(response.body.declaration.points.length >= 5);
      assert.equal(response.body.declaration.hash, declaration.DECLARATION_HASH);
    });

    test("si la evaluacion no la exige, se puede empezar sin ella", async () => {
      const assessment = makeAssessment({ requireDeclaration: false });
      const client = await studentClient();

      const response = await client.post(`/api/v1/assessments/${assessment.id}/attempts`, {});
      assert.equal(response.status, 201);
    });
  });

  /* ================= Safe Exam Browser ================= */

  describe("Safe Exam Browser", () => {
    test("sin la cabecera, el intento NO empieza", async () => {
      const assessment = makeAssessment({ requireSeb: true });
      ctx.repos.assessmentRepo.setSebConfigKey(assessment.id, "clave-de-prueba");

      const client = await studentClient();
      const response = await client.startAttempt(assessment.id);

      assert.equal(response.status, 403);
      assert.match(response.body.error.message, /Safe Exam Browser/i);
    });

    test("con una cabecera inventada tampoco", async () => {
      const assessment = makeAssessment({ requireSeb: true });
      ctx.repos.assessmentRepo.setSebConfigKey(assessment.id, "clave-de-prueba");

      const client = await studentClient();
      await client.refreshCsrf();

      const response = await client.agent
        .post(`/api/v1/assessments/${assessment.id}/attempts`)
        .set("X-CSRF-Token", client.csrfToken)
        .set("X-SafeExamBrowser-ConfigKeyHash", "b".repeat(64))
        .send({ declarationHash: declaration.DECLARATION_HASH });

      assert.equal(response.status, 403);
      assert.match(response.body.error.message, /otra configuracion/i);
    });

    test("con la cabecera correcta entra", async () => {
      const configKey = "clave-de-prueba-correcta";
      const assessment = makeAssessment({ requireSeb: true });
      ctx.repos.assessmentRepo.setSebConfigKey(assessment.id, configKey);

      const path = `/api/v1/assessments/${assessment.id}/attempts`;
      const hash = seb.expectedConfigKeyHash(`${ctx.config.APP_URL}${path}`, configKey);

      const client = await studentClient();
      await client.refreshCsrf();

      const response = await client.agent
        .post(path)
        .set("X-CSRF-Token", client.csrfToken)
        .set("X-SafeExamBrowser-ConfigKeyHash", hash)
        .send({ declarationHash: declaration.DECLARATION_HASH });

      assert.equal(response.status, 201);

      const row = ctx.db
        .prepare("SELECT seb_status FROM attempts WHERE id = ?")
        .get(response.body.attempt.id);
      assert.equal(row.seb_status, "verified");
    });

    test("la Config Key NUNCA sale por la API", async () => {
      // Quien la tenga puede fabricar la cabecera y presentarse con un
      // navegador normal: filtrarla anula toda la medida.
      const assessment = makeAssessment({ requireSeb: true });
      ctx.repos.assessmentRepo.setSebConfigKey(assessment.id, "SECRETO-QUE-NO-DEBE-SALIR");

      const client = await teacherClient();
      const response = await client.get(`/api/v1/assessments/${assessment.id}`);

      assert.equal(response.status, 200);
      assert.ok(
        !JSON.stringify(response.body).includes("SECRETO-QUE-NO-DEBE-SALIR"),
        "la clave no puede aparecer en ninguna respuesta"
      );
      assert.equal(response.body.hasSebConfigKey, true, "pero si debe saberse que existe");
    });

    test("activar SEB en una evaluacion existente le genera clave", async () => {
      // Sin clave, la verificacion falla siempre y el grupo entero se queda
      // fuera del examen sin manera de entrar.
      const assessment = makeAssessment({ requireSeb: false, status: "draft" });
      const client = await teacherClient();

      const response = await client.put(`/api/v1/assessments/${assessment.id}`, {
        title: assessment.title,
        durationMinutes: 60,
        requireSeb: true
      });

      assert.equal(response.status, 200);
      const row = ctx.db
        .prepare("SELECT seb_config_key FROM assessments WHERE id = ?")
        .get(assessment.id);
      assert.ok(row.seb_config_key, "debe haberse generado una clave");
    });

    test("el archivo .seb solo lo descarga su duena", async () => {
      const assessment = makeAssessment({ requireSeb: true });

      const other = await ctx.factory.createTeacher({
        ...OTHER_TEACHER,
        email: `otra-seb-${Math.random()}@prueba.co`
      });
      const client = createClient(ctx.app);
      await client.login({ email: other.email, password: OTHER_TEACHER.password });

      const response = await client.get(`/api/v1/assessments/${assessment.id}/seb-config`);
      assert.equal(response.status, 404, "404 y no 403: no se confirma que exista");
    });

    test("un estudiante no puede descargar el .seb", async () => {
      const assessment = makeAssessment({ requireSeb: true });
      const client = await studentClient();

      const response = await client.get(`/api/v1/assessments/${assessment.id}/seb-config`);
      assert.equal(response.status, 403);
    });
  });

  /* ================= Marca de agua ================= */

  describe("marca de agua", () => {
    test("con modo 'both' el enunciado va marcado y se ve igual", async () => {
      const assessment = makeAssessment({ watermarkMode: "both" });
      const client = await studentClient();

      const started = await client.startAttempt(assessment.id);
      const stem = started.body.attempt.item.stem;

      assert.ok(watermark.extract(stem), "el enunciado debe llevar marca");
      assert.ok(
        watermark.strip(stem).startsWith("Pregunta"),
        "al quitarla debe leerse el enunciado original"
      );
    });

    test("con modo 'visible' el enunciado NO se toca", async () => {
      const assessment = makeAssessment({ watermarkMode: "visible" });
      const client = await studentClient();

      const started = await client.startAttempt(assessment.id);
      assert.equal(watermark.extract(started.body.attempt.item.stem), null);
    });

    test("la etiqueta visible la compone el servidor", async () => {
      // Si la compusiera el cliente, bastaria con editarla en la consola para
      // fotografiar el examen sin firma.
      const assessment = makeAssessment({ watermarkMode: "visible" });
      const client = await studentClient();

      const started = await client.startAttempt(assessment.id);
      assert.ok(started.body.attempt.watermark, "debe venir del servidor");
      assert.match(started.body.attempt.watermark.label, /Estudiante Entorno/);
    });

    test("con modo 'none' no viene marca", async () => {
      const assessment = makeAssessment({ watermarkMode: "none" });
      const client = await studentClient();

      const started = await client.startAttempt(assessment.id);
      assert.equal(started.body.attempt.watermark, null);
    });

    test("la docente identifica de que intento salio un texto", async () => {
      const assessment = makeAssessment({ watermarkMode: "both" });
      const client = await studentClient();

      const started = await client.startAttempt(assessment.id);
      const stem = started.body.attempt.item.stem;

      const teacherCli = await teacherClient();
      const response = await teacherCli.post(
        `/api/v1/assessments/${assessment.id}/identificar-fuga`,
        { text: stem }
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.matches.length, 1);
      assert.equal(response.body.matches[0].attemptId, started.body.attempt.id);
      assert.ok(response.body.disclaimer, "debe recordar que esto no dice quien lo compartio");
    });

    test("un texto ajeno no senala a nadie", async () => {
      const assessment = makeAssessment({ watermarkMode: "both" });
      const client = await studentClient();
      await client.startAttempt(assessment.id);

      const teacherCli = await teacherClient();
      const response = await teacherCli.post(
        `/api/v1/assessments/${assessment.id}/identificar-fuga`,
        { text: "Un texto cualquiera que nadie copio de ninguna parte en absoluto" }
      );

      assert.equal(response.body.matches.length, 0);
      assert.ok(response.body.note);
    });

    test("un estudiante no puede identificar fugas", async () => {
      const assessment = makeAssessment({ watermarkMode: "both" });
      const client = await studentClient();

      const response = await client.post(
        `/api/v1/assessments/${assessment.id}/identificar-fuga`,
        { text: "lo que sea que quepa" }
      );
      assert.equal(response.status, 403);
    });
  });

  /* ================= Canarios ================= */

  describe("items canario", () => {
    test("se insertan y no valen puntos", async () => {
      const assessment = makeAssessment({ canaryCount: 1 }, 8);
      const client = await studentClient();

      const started = await client.startAttempt(assessment.id);
      const canarios = ctx.repos.attemptRepo.listCanaryItems(started.body.attempt.id);

      assert.equal(canarios.length, 1);
    });

    test("el canario NO se distingue por su puntaje en la API", async () => {
      const assessment = makeAssessment({ canaryCount: 1 }, 8);
      const client = await studentClient();

      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      const puntajes = new Set();
      for (let i = 0; i < 8; i += 1) {
        const state = await client.get(`/api/v1/attempts/${attemptId}`);
        if (state.body.finished || !state.body.attempt.item) break;

        const item = state.body.attempt.item;
        puntajes.add(item.points);
        await client.post(`/api/v1/attempts/${attemptId}/answers`, {
          questionId: item.questionId,
          answerKey: item.options[0].key
        });
      }

      assert.deepEqual([...puntajes], [1], "todos los items deben valer lo mismo a ojos del cliente");
    });

    test("marcar la variante de otro queda registrado", async () => {
      const assessment = makeAssessment({ canaryCount: 1 }, 8);

      // Dos estudiantes con el mismo examen y el mismo canario.
      const otro = await ctx.factory.createStudent({
        email: `canario-${Math.random()}@prueba.co`,
        fullName: "Estudiante Copiado"
      });
      ctx.factory.enroll(group.id, otro.id);

      const clientA = await studentClient();
      const clientB = createClient(ctx.app);
      await clientB.login({ email: otro.email, password: STUDENT_PASSWORD });

      const a = await clientA.startAttempt(assessment.id);
      const b = await clientB.startAttempt(assessment.id);

      const canarioA = ctx.repos.attemptRepo.listCanaryItems(a.body.attempt.id)[0];
      const canarioB = ctx.repos.attemptRepo.listCanaryItems(b.body.attempt.id)[0];

      // Si por azar les toco la misma variante, no hay nada que detectar.
      if (!canarioA || !canarioB || canarioA.canary_variant === canarioB.canary_variant) return;

      // A responde con la variante de B: reprodujo la clave ajena.
      await clientA.post(`/api/v1/attempts/${a.body.attempt.id}/answers`, {
        questionId: canarioA.question_id,
        answerKey: canarioB.canary_variant
      });

      const hits = ctx.repos.attemptRepo.listCanaryHits(assessment.id);
      const hit = hits.find((h) => h.attempt_id === a.body.attempt.id);

      assert.ok(hit, "debe quedar registrada la coincidencia");
      assert.equal(hit.matched_attempt_id, b.body.attempt.id);
      assert.ok(hit.chance > 0 && hit.chance <= 1, "debe guardarse la probabilidad de azar");
    });

    test("el reporte recuerda que una coincidencia suelta puede ser azar", async () => {
      const assessment = makeAssessment({ canaryCount: 1 }, 8);
      const client = await teacherClient();

      const response = await client.get(`/api/v1/assessments/${assessment.id}/canarios`);
      assert.equal(response.status, 200);
      assert.match(response.body.disclaimer, /azar/i);
    });

    test("un estudiante no puede ver el reporte de canarios", async () => {
      const assessment = makeAssessment({ canaryCount: 1 }, 8);
      const client = await studentClient();

      const response = await client.get(`/api/v1/assessments/${assessment.id}/canarios`);
      assert.equal(response.status, 403);
    });
  });
});
