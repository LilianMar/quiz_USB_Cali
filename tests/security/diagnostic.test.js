"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, OTHER_TEACHER, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Modulo diagnostico, de extremo a extremo (Fase 4).
 *
 * Lo que se verifica aqui:
 *
 *  - Que la generacion ocurra en el SERVIDOR y las respuestas correctas no
 *    lleguen al navegador antes de tiempo. La herramienta original generaba en
 *    el cliente; portarla mal habria reintroducido el hallazgo C1.
 *  - Que NADA sin revisar llegue a un examen. Es el paso que este modulo añade.
 *  - Que el reporte sea de la docente y solo de ella.
 */
describe("seguridad: diagnostico", () => {
  let ctx;
  let teacher;
  let course;
  let group;
  let students = [];

  before(async () => {
    ctx = await createTestApp();
    teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);

    const created = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });
    course = created.course;
    group = created.group;

    for (let i = 0; i < 4; i += 1) {
      const student = await ctx.factory.createStudent({
        email: `diag${i}@prueba.co`,
        fullName: `Estudiante Diag ${i}`
      });
      ctx.factory.enroll(group.id, student.id);
      students.push(student);
    }
  });

  after(() => ctx.close());

  async function teacherClient() {
    const client = createClient(ctx.app);
    await client.login({ email: ADMIN.email, password: ADMIN.password });
    return client;
  }

  async function generar(overrides = {}) {
    const client = await teacherClient();
    const response = await client.post(`/api/v1/courses/${course.id}/diagnosticos`, {
      objetivo: "Repasar operaciones antes de cálculo diferencial",
      tema: "Matemáticas fundamentales",
      type: "mc",
      count: 6,
      ...overrides
    });
    return { client, ...response.body };
  }

  /* ================= Generacion ================= */

  describe("generacion", () => {
    test("crea un banco marcado como diagnostico", async () => {
      const { bankId } = await generar();

      const bank = ctx.db.prepare("SELECT * FROM question_banks WHERE id = ?").get(bankId);
      assert.equal(bank.is_diagnostic, 1);
      assert.equal(bank.course_id, course.id);
    });

    test("las preguntas nacen INACTIVAS y sin revisar", async () => {
      // Un borrador sin revisar no puede colarse en una evaluacion por
      // descuido: es el motivo de existir de todo el paso de revision.
      const { bankId } = await generar();

      const rows = ctx.db
        .prepare("SELECT is_active, reviewed_at FROM questions WHERE bank_id = ?")
        .all(bankId);

      assert.equal(rows.length, 6);
      for (const row of rows) {
        assert.equal(row.is_active, 0);
        assert.equal(row.reviewed_at, null);
      }
    });

    test("un estudiante no puede generar diagnosticos", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: students[0].email, password: STUDENT_PASSWORD });

      const response = await client.post(`/api/v1/courses/${course.id}/diagnosticos`, {
        objetivo: "Lo que sea que quepa aqui",
        tema: "Matemáticas"
      });
      assert.equal(response.status, 403);
    });

    test("otra docente no puede generar en esta materia", async () => {
      const other = await ctx.factory.createTeacher({
        ...OTHER_TEACHER,
        email: `otra-diag-${Math.random()}@prueba.co`
      });
      const client = createClient(ctx.app);
      await client.login({ email: other.email, password: OTHER_TEACHER.password });

      const response = await client.post(`/api/v1/courses/${course.id}/diagnosticos`, {
        objetivo: "Lo que sea que quepa aqui",
        tema: "Matemáticas"
      });
      assert.equal(response.status, 404);
    });

    test("avisa cuando los items salen de plantillas", async () => {
      const { warning, quality } = await generar({
        objetivo: "Analizar obras del barroco español",
        tema: "Historia del arte"
      });

      assert.equal(quality, "templated");
      assert.match(warning, /plantillas/i);
    });
  });

  /* ================= Revision ================= */

  describe("revision", () => {
    test("no se publica nada sin revisar", async () => {
      const { bankId, client } = await generar();

      const response = await client.post(`/api/v1/diagnosticos/${bankId}/publicar`, {
        title: "Diagnóstico de entrada"
      });

      assert.equal(response.status, 400);
      assert.match(response.body.error.message, /revisadas/i);
    });

    test("revisar activa la pregunta", async () => {
      const { bankId, client } = await generar();
      const { body } = await client.get(`/api/v1/diagnosticos/${bankId}`);

      const question = body.questions[0];
      assert.equal(question.reviewed, false);
      assert.equal(question.isActive, false);

      const response = await client.post(
        `/api/v1/diagnosticos/preguntas/${question.id}/revisar`,
        {}
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.reviewed, true);
      assert.equal(response.body.isActive, true);
    });

    test("se puede editar al revisar", async () => {
      const { bankId, client } = await generar();
      const { body } = await client.get(`/api/v1/diagnosticos/${bankId}`);
      const question = body.questions[0];

      const response = await client.post(
        `/api/v1/diagnosticos/preguntas/${question.id}/revisar`,
        {
          stem: "¿Cuánto es 2 + 2?",
          topic: "Aritmética",
          options: [
            { label: "3", isCorrect: false },
            { label: "4", isCorrect: true },
            { label: "5", isCorrect: false }
          ]
        }
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.stem, "¿Cuánto es 2 + 2?");
      assert.equal(response.body.topic, "Aritmética");
      assert.equal(response.body.options.find((o) => o.isCorrect).label, "4");
    });

    test("rechaza una edicion sin opcion correcta", async () => {
      // Dejaria una pregunta que nadie puede acertar.
      const { bankId, client } = await generar();
      const { body } = await client.get(`/api/v1/diagnosticos/${bankId}`);

      const response = await client.post(
        `/api/v1/diagnosticos/preguntas/${body.questions[0].id}/revisar`,
        {
          options: [
            { label: "A", isCorrect: false },
            { label: "B", isCorrect: false }
          ]
        }
      );

      assert.equal(response.status, 400);
      assert.match(response.body.error.message, /correcta/i);
    });

    test("rechaza una edicion con dos correctas", async () => {
      const { bankId, client } = await generar();
      const { body } = await client.get(`/api/v1/diagnosticos/${bankId}`);

      const response = await client.post(
        `/api/v1/diagnosticos/preguntas/${body.questions[0].id}/revisar`,
        {
          options: [
            { label: "A", isCorrect: true },
            { label: "B", isCorrect: true }
          ]
        }
      );

      assert.equal(response.status, 400);
    });

    test("otra docente no puede revisar preguntas ajenas", async () => {
      const { bankId } = await generar();
      const mine = await teacherClient();
      const { body } = await mine.get(`/api/v1/diagnosticos/${bankId}`);

      const other = await ctx.factory.createTeacher({
        ...OTHER_TEACHER,
        email: `otra-rev-${Math.random()}@prueba.co`
      });
      const client = createClient(ctx.app);
      await client.login({ email: other.email, password: OTHER_TEACHER.password });

      const response = await client.post(
        `/api/v1/diagnosticos/preguntas/${body.questions[0].id}/revisar`,
        {}
      );
      assert.equal(response.status, 404);
    });

    test("un estudiante no puede ver el borrador", async () => {
      const { bankId } = await generar();

      const client = createClient(ctx.app);
      await client.login({ email: students[0].email, password: STUDENT_PASSWORD });

      const response = await client.get(`/api/v1/diagnosticos/${bankId}`);
      assert.equal(response.status, 403);
    });
  });

  /* ================= Publicacion ================= */

  describe("publicacion", () => {
    async function publicado() {
      const { bankId, client } = await generar();
      const { body } = await client.get(`/api/v1/diagnosticos/${bankId}`);

      for (const q of body.questions) {
        await client.post(`/api/v1/diagnosticos/preguntas/${q.id}/revisar`, {});
      }

      const response = await client.post(`/api/v1/diagnosticos/${bankId}/publicar`, {
        title: "Diagnóstico de entrada",
        courseGroupId: group.id
      });

      return { client, bankId, ...response.body };
    }

    test("solo publica lo revisado, y lo dice", async () => {
      const { bankId, client } = await generar();
      const { body } = await client.get(`/api/v1/diagnosticos/${bankId}`);

      // Se revisan 2 de 6.
      await client.post(`/api/v1/diagnosticos/preguntas/${body.questions[0].id}/revisar`, {});
      await client.post(`/api/v1/diagnosticos/preguntas/${body.questions[1].id}/revisar`, {});

      const response = await client.post(`/api/v1/diagnosticos/${bankId}/publicar`, {
        title: "Parcial diagnóstico"
      });

      assert.equal(response.body.published, 2);
      assert.equal(response.body.skipped, 4);
      assert.match(response.body.note, /quedaron fuera/i);
    });

    test("la evaluacion nace sin peso en el curso", async () => {
      // Un diagnostico mide de donde parte el grupo; ponerle nota castiga por
      // no saber todavia lo que el curso viene a enseñar.
      const { assessmentId } = await publicado();

      const row = ctx.db
        .prepare("SELECT kind, weight_in_course, status FROM assessments WHERE id = ?")
        .get(assessmentId);

      assert.equal(row.kind, "diagnostic");
      assert.equal(row.weight_in_course, 0);
      assert.equal(row.status, "draft", "nace en borrador: la abre la docente");
    });

    test("la clave correcta NO llega al navegador del estudiante", async () => {
      // Es lo que el port tenia que preservar: en la herramienta original la
      // generacion ocurria en el cliente y las respuestas viajaban con el.
      const { assessmentId } = await publicado();
      ctx.repos.assessmentRepo.setStatus(assessmentId, "open");

      const client = createClient(ctx.app);
      await client.login({ email: students[0].email, password: STUDENT_PASSWORD });

      const started = await client.startAttempt(assessmentId);
      const payload = JSON.stringify(started.body);

      assert.ok(!payload.includes("correct_key"), "no puede viajar la clave");
      assert.ok(!payload.includes("isCorrect"), "ni marcar cual es la correcta");
    });
  });

  /* ================= Reporte ================= */

  describe("reporte", () => {
    async function aplicado() {
      const { bankId, client } = await generar({ count: 4 });
      const { body } = await client.get(`/api/v1/diagnosticos/${bankId}`);

      for (const q of body.questions) {
        await client.post(`/api/v1/diagnosticos/preguntas/${q.id}/revisar`, {});
      }

      const pub = await client.post(`/api/v1/diagnosticos/${bankId}/publicar`, {
        title: "Diagnóstico aplicado",
        courseGroupId: group.id
      });

      const assessmentId = pub.body.assessmentId;
      ctx.repos.assessmentRepo.setStatus(assessmentId, "open");

      for (const student of students) {
        const cs = createClient(ctx.app);
        await cs.login({ email: student.email, password: STUDENT_PASSWORD });

        const started = await cs.startAttempt(assessmentId);
        if (!started.body.attempt) continue;
        const attemptId = started.body.attempt.id;

        for (let i = 0; i < 4; i += 1) {
          const state = await cs.get(`/api/v1/attempts/${attemptId}`);
          if (state.body.finished || !state.body.attempt?.item) break;

          const item = state.body.attempt.item;
          await cs.post(`/api/v1/attempts/${attemptId}/answers`, {
            questionId: item.questionId,
            answerKey: item.options[0].key
          });
        }

        await cs.post(`/api/v1/attempts/${attemptId}/submit`);
      }

      return { client, assessmentId };
    }

    test("agrega por tema, de peor a mejor", async () => {
      const { client, assessmentId } = await aplicado();
      const { body, status } = await client.get(`/api/v1/assessments/${assessmentId}/diagnostico`);

      assert.equal(status, 200);
      assert.ok(body.byTopic.length > 0);

      const accuracies = body.byTopic.map((t) => t.accuracy ?? 0);
      assert.deepEqual(
        accuracies,
        [...accuracies].sort((a, b) => a - b),
        "lo primero que se lee debe ser lo que hay que reforzar"
      );
    });

    test("informa la cobertura, no solo el acierto", async () => {
      // Un 80 % de acierto sobre 6 de 30 estudiantes no dice nada del grupo.
      const { client, assessmentId } = await aplicado();
      const { body } = await client.get(`/api/v1/assessments/${assessmentId}/diagnostico`);

      assert.equal(body.participation.enrolled, students.length);
      assert.ok(body.participation.coverage !== null);
    });

    test("el mapa de calor trae una fila por estudiante", async () => {
      const { client, assessmentId } = await aplicado();
      const { body } = await client.get(`/api/v1/assessments/${assessmentId}/diagnostico`);

      assert.equal(body.heatmap.students.length, students.length);
    });

    test("recuerda que el diagnostico no lleva nota", async () => {
      const { client, assessmentId } = await aplicado();
      const { body } = await client.get(`/api/v1/assessments/${assessmentId}/diagnostico`);

      assert.match(body.note, /No lleva nota/i);
    });

    test("un quiz normal no tiene reporte diagnostico", async () => {
      const assessment = ctx.repos.assessmentRepo.create({
        courseId: course.id,
        title: "Quiz normal",
        kind: "quiz",
        status: "open",
        createdBy: teacher.id
      });

      const client = await teacherClient();
      const response = await client.get(`/api/v1/assessments/${assessment.id}/diagnostico`);
      assert.equal(response.status, 400);
    });

    test("un estudiante no puede ver el reporte del grupo", async () => {
      const { assessmentId } = await aplicado();

      const client = createClient(ctx.app);
      await client.login({ email: students[0].email, password: STUDENT_PASSWORD });

      const response = await client.get(`/api/v1/assessments/${assessmentId}/diagnostico`);
      assert.equal(response.status, 403);
    });

    test("otra docente no puede ver el reporte", async () => {
      const { assessmentId } = await aplicado();

      const other = await ctx.factory.createTeacher({
        ...OTHER_TEACHER,
        email: `otra-rep-${Math.random()}@prueba.co`
      });
      const client = createClient(ctx.app);
      await client.login({ email: other.email, password: OTHER_TEACHER.password });

      const response = await client.get(`/api/v1/assessments/${assessmentId}/diagnostico`);
      assert.equal(response.status, 404);
    });
  });
});
