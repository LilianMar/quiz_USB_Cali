"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Escritura concurrente: un salon entero entregando a la vez (hallazgo A4).
 *
 * Con los JSON del sistema anterior, leer-mutar-escribir en paralelo perdia
 * registros: dos entregas simultaneas leian el mismo archivo y la segunda
 * pisaba a la primera. Esa prueba vivia sobre /api/submit, que se retiro
 * (H-029), asi que se porto al motor de intentos —que es donde ahora se
 * escriben las notas de verdad—.
 *
 * Lo que se verifica es lo mismo de siempre y sigue siendo lo que importa:
 * que ninguna entrega se pierda, y que el limite de tasa no confunda a un
 * curso completo detras de un mismo NAT con un ataque (H-002).
 */
describe("integracion: entregas simultaneas", () => {
  const TOTAL = 25;

  let ctx;
  let assessment;
  let clients = [];

  before(async () => {
    ctx = await createTestApp();
    const teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);
    const { course, group } = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });

    const bank = ctx.repos.questionRepo.createBank({ courseId: course.id, name: "Banco" });
    const questions = [1, 2, 3].map((n) =>
      ctx.repos.questionRepo.createQuestion({
        bankId: bank.id,
        type: "multiple_choice",
        stem: `Pregunta ${n}: resuelve y elige la opcion correcta.`,
        points: 1,
        options: ["A", "B", "C", "D"].map((label, i) => ({
          label: `${label}${n}`,
          isCorrect: i === 0
        }))
      })
    );

    assessment = ctx.repos.assessmentRepo.create({
      courseId: course.id,
      title: "Parcial simultaneo",
      status: "open",
      durationMinutes: 60,
      createdBy: teacher.id
    });
    ctx.repos.assessmentRepo.setQuestions(
      assessment.id,
      questions.map((q) => ({ questionId: q.id, points: null }))
    );

    // Las cuentas se crean en serie a proposito: lo que se mide es la
    // concurrencia de la ENTREGA, no la del registro.
    for (let i = 0; i < TOTAL; i += 1) {
      const student = await ctx.factory.createStudent({
        email: `simultaneo${i}@prueba.co`,
        fullName: `Estudiante Simultaneo ${i}`
      });
      ctx.factory.enroll(group.id, student.id);

      const client = createClient(ctx.app);
      await client.login({ email: student.email, password: STUDENT_PASSWORD });
      clients.push(client);
    }
  });

  after(() => ctx.close());

  test(`${TOTAL} estudiantes entregan a la vez sin perder ninguna`, async () => {
    const antes = ctx.db.prepare("SELECT COUNT(*) AS n FROM attempts").get().n;

    const responses = await Promise.all(
      clients.map(async (client) => {
        const started = await client.startAttempt(assessment.id);
        if (started.status !== 201 && started.status !== 200) return started;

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
        return client.post(`/api/v1/attempts/${attemptId}/submit`);
      })
    );

    const rechazados = responses.filter((r) => r.status === 429);
    assert.equal(
      rechazados.length,
      0,
      "un curso entero detras del mismo NAT no puede toparse con el limite de tasa"
    );

    const fallidos = responses.filter((r) => r.status >= 400);
    assert.equal(fallidos.length, 0, `ninguna entrega debe fallar (${fallidos.length} fallaron)`);

    const despues = ctx.db.prepare("SELECT COUNT(*) AS n FROM attempts").get().n;
    assert.equal(despues - antes, TOTAL, "ningun intento simultaneo debe perderse");
  });

  test("cada estudiante conserva sus propias respuestas", async () => {
    // Perder filas es un fallo evidente; mezclarlas entre estudiantes es peor,
    // porque produce notas que parecen validas y son de otra persona.
    const filas = ctx.db
      .prepare(
        `SELECT a.student_id, COUNT(aa.id) AS respuestas
           FROM attempts a
           LEFT JOIN attempt_answers aa ON aa.attempt_id = a.id
          WHERE a.assessment_id = ?
          GROUP BY a.student_id`
      )
      .all(assessment.id);

    assert.equal(filas.length, TOTAL, "un intento por estudiante");
    for (const fila of filas) {
      assert.equal(fila.respuestas, 3, `el estudiante ${fila.student_id} debe tener sus 3 respuestas`);
    }
  });

  test("las notas quedan calculadas y ninguna es nula", async () => {
    const filas = ctx.db
      .prepare("SELECT answer_grade FROM attempts WHERE assessment_id = ?")
      .all(assessment.id);

    assert.equal(filas.length, TOTAL);
    for (const fila of filas) {
      assert.notEqual(fila.answer_grade, null, "una nota nula es una entrega a medio guardar");
    }
  });
});
