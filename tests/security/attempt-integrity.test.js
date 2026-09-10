"use strict";

const { test, describe, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * CIERRE DE C1 Y C2
 *
 * Estas son las pruebas que justifican decir que los quices ya son confiables
 * como calificacion. Cada bloque corresponde a un ataque concreto que antes
 * funcionaba:
 *
 *   C1 — abrir /questions.js y leer las respuestas.
 *   C2 — pegar un fetch en la consola y obtener 5.0.
 *
 * Ver PLAN.md §2.2 y EVALUACION_ANTITRAMPAS.md §2.
 */
describe("integridad del intento (C1 y C2)", () => {
  let ctx;
  let teacher;
  let course;
  let group;
  let assessment;
  let student;

  /** Monta una evaluacion abierta de 3 preguntas y un estudiante matriculado. */
  async function setupScenario(overrides = {}) {
    const bank = ctx.repos.questionRepo.createBank({
      courseId: course.id,
      name: `Banco ${Date.now()}${Math.random()}`
    });

    const questions = [
      { stem: "¿Cuanto es 2 + 2?", options: ["3", "4", "5", "6"], correct: 1 },
      { stem: "¿Cuanto es 3 x 3?", options: ["6", "9", "12", "15"], correct: 1 },
      { stem: "¿Cuanto es 10 / 2?", options: ["2", "4", "5", "10"], correct: 2 }
    ].map((q) =>
      ctx.repos.questionRepo.createQuestion({
        bankId: bank.id,
        type: "multiple_choice",
        stem: q.stem,
        explanation: `La respuesta correcta es ${q.options[q.correct]}.`,
        points: 1,
        options: q.options.map((label, i) => ({ label, isCorrect: i === q.correct }))
      })
    );

    const created = ctx.repos.assessmentRepo.create({
      courseId: course.id,
      title: "Quiz de prueba",
      kind: "quiz",
      status: "open",
      durationMinutes: 30,
      maxAttempts: 1,
      showFeedback: "after_close",
      createdBy: teacher.id,
      ...overrides
    });

    ctx.repos.assessmentRepo.setQuestions(
      created.id,
      questions.map((q) => ({ questionId: q.id, points: null }))
    );

    return { bank, questions, assessment: created };
  }

  before(async () => {
    ctx = await createTestApp();
    teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);

    const created = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });
    course = created.course;
    group = created.group;

    student = await ctx.factory.createStudent({
      email: "estudiante@prueba.edu.co",
      fullName: "Estudiante Prueba"
    });
    ctx.factory.enroll(group.id, student.id);
  });

  after(() => ctx.close());

  beforeEach(async () => {
    const scenario = await setupScenario();
    assessment = scenario.assessment;
  });

  async function studentClient() {
    const client = createClient(ctx.app);
    await client.login({ email: student.email, password: STUDENT_PASSWORD });
    return client;
  }

  /* ================================================================
     C1 — la clave de respuestas nunca sale al cliente
     ================================================================ */

  describe("C1: el cliente nunca recibe la respuesta correcta", () => {
    test("el intento servido no contiene correct_key ni is_correct", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);

      assert.equal(started.status, 201);

      const payload = JSON.stringify(started.body);
      for (const forbidden of ["correct_key", "correctKey", "is_correct", "isCorrect"]) {
        assert.ok(!payload.includes(forbidden), `la respuesta filtro "${forbidden}"`);
      }
    });

    test("las opciones servidas solo traen clave y etiqueta", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);

      const options = started.body.attempt.item.options;
      assert.ok(Array.isArray(options) && options.length === 4);

      for (const option of options) {
        assert.deepEqual(
          Object.keys(option).sort(),
          ["key", "label"],
          "una opcion trajo campos de mas"
        );
      }
    });

    test("la explicacion no viaja antes de responder", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);

      assert.ok(
        !JSON.stringify(started.body).includes("La respuesta correcta es"),
        "la explicacion se filtro con el enunciado"
      );
    });

    test("consultar el intento en curso tampoco filtra la clave", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      const fetched = await client.get(`/api/v1/attempts/${attemptId}`);
      const payload = JSON.stringify(fetched.body);

      assert.ok(!payload.includes("correct"), "la vista del intento filtro la clave");
    });

    test("con show_feedback='after_close' el resultado no revela nada hasta cerrar", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      const submitted = await client.post(`/api/v1/attempts/${attemptId}/submit`);

      assert.equal(submitted.body.result.gradeAvailable, false);
      assert.equal(submitted.body.result.grade, undefined, "no debe viajar la nota");
      assert.equal(submitted.body.result.detail, undefined, "no debe viajar el detalle");
    });

    /**
     * Cerrar y publicar son acciones SEPARADAS.
     *
     * Antes, cerrar la evaluacion revelaba las notas de inmediato. La docente
     * necesita poder cerrar —que nadie mas entregue— y revisar antes de que el
     * grupo vea nada. Con `show_feedback = 'after_close'`, lo que abre el
     * resultado es `results_published_at`, no el estado.
     */
    test("cerrar la evaluacion NO publica el detalle por si solo", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;
      await client.post(`/api/v1/attempts/${attemptId}/submit`);

      ctx.repos.assessmentRepo.setStatus(assessment.id, "closed");

      const result = await client.get(`/api/v1/attempts/${attemptId}/result`);

      assert.equal(result.body.gradeAvailable, false, "cerrada pero sin publicar: nada aun");
      assert.equal(result.body.detail, undefined, "el detalle tampoco viaja");
    });

    test("al publicar los resultados si se revela el detalle", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;
      await client.post(`/api/v1/attempts/${attemptId}/submit`);

      ctx.repos.assessmentRepo.setStatus(assessment.id, "closed");
      ctx.repos.assessmentRepo.publishResults(assessment.id);

      const result = await client.get(`/api/v1/attempts/${attemptId}/result`);

      assert.equal(result.body.gradeAvailable, true);
      assert.ok(Array.isArray(result.body.detail));
      assert.ok(result.body.detail[0].correctAnswer, "ahora si debe indicar la correcta");
    });

    test("un estudiante no puede leer las preguntas por la API docente", async () => {
      const client = await studentClient();
      const bank = ctx.repos.questionRepo.listBanks(course.id)[0];

      const response = await client.get(`/api/v1/banks/${bank.id}/questions`);
      assert.equal(response.status, 403);
    });
  });

  /* ================================================================
     C2 — la nota la calcula el servidor
     ================================================================ */

  describe("C2: el cliente no puede fijar su propia nota", () => {
    test("enviar correctAnswers en el cuerpo no tiene ningun efecto", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      // Este era exactamente el ataque que antes daba 5.0.
      const submitted = await client.post(`/api/v1/attempts/${attemptId}/submit`, {
        correctAnswers: 3,
        totalQuestions: 3,
        grade: 5,
        answerGrade: 5,
        rawScore: 3
      });

      assert.equal(submitted.status, 200);

      const stored = ctx.repos.attemptRepo.findById(attemptId);
      assert.equal(stored.answer_grade, 0, "sin responder nada, la nota debe ser 0");
      assert.equal(stored.raw_score, 0);
    });

    test("la nota corresponde a las respuestas realmente guardadas", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      // Responde las 3 preguntas, todas correctas, consultando el servidor.
      for (let i = 0; i < 3; i += 1) {
        const state = await client.get(`/api/v1/attempts/${attemptId}`);
        const item = state.body.attempt.item;
        if (!item) break;

        const stored = ctx.repos.attemptRepo
          .listItemsWithAnswers(attemptId)
          .find((it) => it.question_id === item.questionId);

        await client.post(`/api/v1/attempts/${attemptId}/answers`, {
          questionId: item.questionId,
          answerKey: stored.correct_key
        });
      }

      await client.post(`/api/v1/attempts/${attemptId}/submit`);

      const final = ctx.repos.attemptRepo.findById(attemptId);
      assert.equal(final.answer_grade, 5, "3 de 3 correctas = 5.0");
      assert.equal(final.raw_score, 3);
    });

    test("una clave de opcion inventada se rechaza", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;
      const item = started.body.attempt.item;

      const response = await client.post(`/api/v1/attempts/${attemptId}/answers`, {
        questionId: item.questionId,
        answerKey: "999999"
      });

      assert.equal(response.status, 400);
    });

    test("no se puede responder una pregunta de otro intento", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      const response = await client.post(`/api/v1/attempts/${attemptId}/answers`, {
        questionId: 999999,
        answerKey: "1"
      });

      assert.equal(response.status, 400);
    });

    test("volver a enviar no cambia la nota ya calculada", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      await client.post(`/api/v1/attempts/${attemptId}/submit`);
      const first = ctx.repos.attemptRepo.findById(attemptId).answer_grade;

      await client.post(`/api/v1/attempts/${attemptId}/submit`, { grade: 5 });
      const second = ctx.repos.attemptRepo.findById(attemptId).answer_grade;

      assert.equal(first, second);
    });
  });

  /* ================================================================
     Reroll: recargar no vuelve a sortear
     ================================================================ */

  describe("persistencia del intento (elimina el reroll)", () => {
    test("volver a iniciar devuelve el MISMO intento", async () => {
      const client = await studentClient();

      const first = await client.startAttempt(assessment.id);
      const second = await client.startAttempt(assessment.id);

      assert.equal(second.status, 200);
      assert.equal(second.body.resumed, true);
      assert.equal(second.body.attempt.id, first.body.attempt.id);
    });

    test("las preguntas no cambian al reanudar", async () => {
      const client = await studentClient();

      const first = await client.startAttempt(assessment.id);
      const second = await client.startAttempt(assessment.id);

      assert.equal(second.body.attempt.item.stem, first.body.attempt.item.stem);
      assert.deepEqual(second.body.attempt.item.options, first.body.attempt.item.options);
    });

    test("el reloj no se reinicia al reanudar", async () => {
      const client = await studentClient();

      const first = await client.startAttempt(assessment.id);
      const before = ctx.repos.attemptRepo.findById(first.body.attempt.id).deadline_at;

      await client.startAttempt(assessment.id);
      const after = ctx.repos.attemptRepo.findById(first.body.attempt.id).deadline_at;

      assert.equal(before, after, "el plazo debe seguir siendo el original");
    });

    test("agotado el intento unico, no se puede empezar otro", async () => {
      const client = await studentClient();

      const started = await client.startAttempt(assessment.id);
      await client.post(`/api/v1/attempts/${started.body.attempt.id}/submit`);

      const again = await client.startAttempt(assessment.id);
      assert.equal(again.status, 409);
    });
  });

  /* ================================================================
     Reloj del servidor
     ================================================================ */

  describe("autoridad temporal", () => {
    test("el plazo lo fija el servidor con la duracion configurada", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);

      const remaining = started.body.attempt.remainingSeconds;
      assert.ok(
        remaining > 29 * 60 && remaining <= 30 * 60,
        `esperaba ~30 min, fueron ${remaining} s`
      );
    });

    test("un plazo vencido cierra el intento y rechaza respuestas", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;
      const item = started.body.attempt.item;

      // Se simula el vencimiento moviendo el plazo al pasado.
      ctx.db
        .prepare("UPDATE attempts SET deadline_at = datetime('now', '-1 minute') WHERE id = ?")
        .run(attemptId);

      const late = await client.post(`/api/v1/attempts/${attemptId}/answers`, {
        questionId: item.questionId,
        answerKey: item.options[0].key
      });

      assert.equal(late.status, 409);
      assert.equal(
        ctx.repos.attemptRepo.findById(attemptId).status,
        "auto_submitted",
        "debe cerrarse solo"
      );
    });

    test("la respuesta incluye la hora del servidor para detectar desvios", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);

      assert.ok(started.body.attempt.serverTime, "debe venir serverTime");
      const drift = Math.abs(Date.now() - new Date(started.body.attempt.serverTime).getTime());
      assert.ok(drift < 5000);
    });
  });

  /* ================================================================
     Entrega escalonada
     ================================================================ */

  describe("entrega de un item a la vez", () => {
    test("solo se sirve una pregunta, no el examen completo", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);

      assert.ok(started.body.attempt.item, "debe venir un item");
      assert.equal(started.body.attempt.progress.total, 3);
      assert.equal(
        JSON.stringify(started.body).match(/¿Cuanto es/g).length,
        1,
        "solo debe aparecer un enunciado"
      );
    });

    test("avanza a la siguiente al responder", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;
      const first = started.body.attempt.item;

      const after = await client.post(`/api/v1/attempts/${attemptId}/answers`, {
        questionId: first.questionId,
        answerKey: first.options[0].key
      });

      assert.equal(after.body.attempt.progress.position, 1);
      assert.notEqual(after.body.attempt.item.questionId, first.questionId);
    });

    test("sin retroceso, no se puede cambiar una respuesta ya dada", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;
      const first = started.body.attempt.item;

      await client.post(`/api/v1/attempts/${attemptId}/answers`, {
        questionId: first.questionId,
        answerKey: first.options[0].key
      });

      const retry = await client.post(`/api/v1/attempts/${attemptId}/answers`, {
        questionId: first.questionId,
        answerKey: first.options[1].key
      });

      assert.equal(retry.status, 409);
    });
  });

  /* ================================================================
     Aislamiento entre estudiantes
     ================================================================ */

  describe("aislamiento", () => {
    test("un estudiante no puede abrir el intento de otro", async () => {
      const other = await ctx.factory.createStudent({
        email: `otro-${Date.now()}@prueba.edu.co`,
        fullName: "Otro Estudiante"
      });
      ctx.factory.enroll(group.id, other.id);

      const victim = await studentClient();
      const started = await victim.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      const attacker = createClient(ctx.app);
      await attacker.login({ email: other.email, password: STUDENT_PASSWORD });

      assert.equal((await attacker.get(`/api/v1/attempts/${attemptId}`)).status, 404);
      assert.equal(
        (await attacker.post(`/api/v1/attempts/${attemptId}/submit`)).status,
        404
      );
    });

    test("un estudiante de otra materia no puede iniciar el intento", async () => {
      const outsider = await ctx.factory.createStudent({
        email: `fuera-${Date.now()}@prueba.edu.co`,
        fullName: "Estudiante Externo"
      });

      const client = createClient(ctx.app);
      await client.login({ email: outsider.email, password: STUDENT_PASSWORD });

      const response = await client.startAttempt(assessment.id);
      assert.equal(response.status, 404);
    });

    test("una docente no puede presentar la evaluacion", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const response = await client.startAttempt(assessment.id);
      assert.equal(response.status, 403);
    });
  });

  /* ================================================================
     Telemetria
     ================================================================ */

  describe("telemetria", () => {
    test("deduplica blur y visibility_hidden simultaneos", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      const now = new Date().toISOString();
      await client.post(`/api/v1/attempts/${attemptId}/heartbeat`, {
        seq: 1,
        clientTime: now,
        events: [
          { type: "window_blur", occurredAt: now, elapsedSeconds: 10 },
          { type: "visibility_hidden", occurredAt: now, elapsedSeconds: 10 }
        ]
      });

      const attempt = ctx.repos.attemptRepo.findById(attemptId);
      assert.equal(
        attempt.violations,
        1,
        "un solo cambio de pestana debe contar 1, no 2 (hallazgo §4.3)"
      );
    });

    /**
     * UNA infraccion por latido, no una por evento.
     *
     * Un solo cambio de pestana dispara `window_blur` y `visibility_hidden`
     * casi a la vez, y ambos viajan en el mismo latido. Contandolos por
     * separado, el estudiante perdia DOS vidas por salirse UNA vez —lo que se
     * reporto en la prueba piloto.
     *
     * La deduplicacion por marca de tiempo no bastaba: dos eventos separados
     * cinco segundos seguian siendo el mismo episodio si llegaron juntos.
     */
    test("varios eventos correlacionados en un latido cuestan UNA sola vida", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      const t1 = new Date().toISOString();
      const t2 = new Date(Date.now() + 5000).toISOString();

      await client.post(`/api/v1/attempts/${attemptId}/heartbeat`, {
        seq: 1,
        events: [
          { type: "window_blur", occurredAt: t1, elapsedSeconds: 5 },
          { type: "visibility_hidden", occurredAt: t1, elapsedSeconds: 5 },
          { type: "window_blur", occurredAt: t2, elapsedSeconds: 10 }
        ]
      });

      assert.equal(ctx.repos.attemptRepo.findById(attemptId).violations, 1);
    });

    test("latidos distintos si suman infracciones distintas", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      // Dos salidas de verdad, reportadas por separado: el limite debe seguir
      // funcionando o agotar las vidas seria imposible.
      for (const seq of [1, 2]) {
        await client.post(`/api/v1/attempts/${attemptId}/heartbeat`, {
          seq,
          events: [{ type: "window_blur", occurredAt: new Date().toISOString(), elapsedSeconds: 5 }]
        });
      }

      assert.equal(ctx.repos.attemptRepo.findById(attemptId).violations, 2);
    });

    test("avisa en cada vida perdida, sin cerrar el intento", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      const response = await client.post(`/api/v1/attempts/${attemptId}/heartbeat`, {
        seq: 1,
        events: [{ type: "window_blur", occurredAt: new Date().toISOString(), elapsedSeconds: 5 }]
      });

      assert.equal(response.body.lifeLost, true, "debe avisar de la vida perdida");
      assert.equal(response.body.livesRemaining, 4, "de 5 vidas queda 4");
      assert.equal(response.body.gameOver, false);
      assert.equal(ctx.repos.attemptRepo.findById(attemptId).status, "in_progress");
    });

    test("agotar las vidas cierra el intento (game over)", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      let last;
      for (let i = 0; i < 5; i += 1) {
        last = await client.post(`/api/v1/attempts/${attemptId}/heartbeat`, {
          seq: i + 1,
          events: [
            {
              type: "window_blur",
              occurredAt: new Date(Date.now() + i * 5000).toISOString(),
              elapsedSeconds: i * 5
            }
          ]
        });
      }

      assert.equal(last.body.gameOver, true);
      assert.equal(last.body.livesRemaining, 0);

      const attempt = ctx.repos.attemptRepo.findById(attemptId);
      assert.equal(attempt.status, "auto_submitted", "el intento debe cerrarse");
      assert.equal(attempt.flagged, 1, "y quedar marcado para la docente");
    });

    test("el game over conserva y califica lo ya respondido", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;
      const item = started.body.attempt.item;

      // Responde bien la primera antes de quedarse sin vidas.
      const stored = ctx.repos.attemptRepo
        .listItemsWithAnswers(attemptId)
        .find((it) => it.question_id === item.questionId);

      await client.post(`/api/v1/attempts/${attemptId}/answers`, {
        questionId: item.questionId,
        answerKey: stored.correct_key
      });

      for (let i = 0; i < 5; i += 1) {
        await client.post(`/api/v1/attempts/${attemptId}/heartbeat`, {
          seq: i + 1,
          events: [
            {
              type: "window_blur",
              occurredAt: new Date(Date.now() + i * 5000).toISOString(),
              elapsedSeconds: i * 5
            }
          ]
        });
      }

      const attempt = ctx.repos.attemptRepo.findById(attemptId);
      assert.equal(attempt.status, "auto_submitted");
      assert.equal(attempt.raw_score, 1, "el acierto previo no se descarta");
      assert.equal(attempt.max_score, 3, "el denominador sigue siendo el examen completo");
    });

    test("fallar una pregunta no cuesta vidas", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;
      const item = started.body.attempt.item;

      const wrongKey = item.options.find(
        (o) =>
          o.key !==
          ctx.repos.attemptRepo
            .listItemsWithAnswers(attemptId)
            .find((it) => it.question_id === item.questionId).correct_key
      ).key;

      await client.post(`/api/v1/attempts/${attemptId}/answers`, {
        questionId: item.questionId,
        answerKey: wrongKey
      });

      assert.equal(
        ctx.repos.attemptRepo.findById(attemptId).violations,
        0,
        "las vidas son por salir de la evaluacion, no por fallar"
      );
    });

    test("detecta un reloj de cliente desviado", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      const response = await client.post(`/api/v1/attempts/${attemptId}/heartbeat`, {
        seq: 1,
        clientTime: new Date(Date.now() + 10 * 60_000).toISOString(),
        events: []
      });

      assert.equal(response.body.flagged, true);
      const reasons = JSON.parse(ctx.repos.attemptRepo.findById(attemptId).flag_reasons);
      assert.ok(reasons.some((r) => r.startsWith("reloj_desviado")));
    });

    test("los eventos quedan persistidos, no solo contados", async () => {
      const client = await studentClient();
      const started = await client.startAttempt(assessment.id);
      const attemptId = started.body.attempt.id;

      await client.post(`/api/v1/attempts/${attemptId}/heartbeat`, {
        seq: 1,
        events: [{ type: "fullscreen_exit", occurredAt: new Date().toISOString(), elapsedSeconds: 3 }]
      });

      assert.equal(ctx.repos.attemptRepo.countEvents(attemptId), 1);
    });
  });
});
