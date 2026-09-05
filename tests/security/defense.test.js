"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, OTHER_TEACHER, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Sustentacion en clase, de extremo a extremo (Fase 2E).
 *
 * Lo que se verifica aqui y no en las unitarias:
 *
 *  - Que la nota provisional NO se filtre. Todo el diseno se cae si el
 *    estudiante ve el numero antes de sustentar: sabria si le conviene
 *    presentarse.
 *  - Que las fichas —que contienen "marcado por..."— no sean accesibles ni al
 *    estudiante ni a otra docente.
 *  - Que resolver dos veces no rompa nada.
 */
describe("seguridad: sustentacion en clase", () => {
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

    for (let i = 0; i < 8; i += 1) {
      const student = await ctx.factory.createStudent({
        email: `sust${i}@prueba.co`,
        fullName: `Estudiante Sust ${i}`
      });
      ctx.factory.enroll(group.id, student.id);
      students.push(student);
    }
  });

  after(() => ctx.close());

  /** Evaluacion con sustentacion, presentada por los ocho estudiantes. */
  async function applied(overrides = {}) {
    const bank = ctx.repos.questionRepo.createBank({
      courseId: course.id,
      name: `Banco ${Math.random()}`
    });

    const questions = Array.from({ length: 5 }, (_, i) =>
      ctx.repos.questionRepo.createQuestion({
        bankId: bank.id,
        type: "multiple_choice",
        stem: `Pregunta ${i + 1}: resuelve el ejercicio planteado y elige la opcion correcta`,
        points: 1,
        options: ["A", "B", "C", "D"].map((label, k) => ({
          label: `${label}${i}`,
          isCorrect: k === 0
        }))
      })
    );

    const assessment = ctx.repos.assessmentRepo.create({
      courseId: course.id,
      title: "Quiz con sustentacion",
      status: "open",
      durationMinutes: 60,
      shuffleQuestions: false,
      createdBy: teacher.id,
      requiresDefense: true,
      requireDeclaration: false,
      defenseSamplePct: 25,
      ...overrides
    });

    ctx.repos.assessmentRepo.setQuestions(
      assessment.id,
      questions.map((q) => ({ questionId: q.id, points: null }))
    );

    for (const student of students) {
      const client = createClient(ctx.app);
      await client.login({ email: student.email, password: STUDENT_PASSWORD });

      const started = await client.startAttempt(assessment.id);

      // Sin esta comprobacion, un fallo al iniciar se manifiesta veinte lineas
      // mas abajo como "Cannot read properties of undefined", que no dice nada
      // de lo que paso. Ver PLAN.md §15, H-040.
      assert.ok(
        started.body.attempt,
        `no se pudo iniciar el intento de ${student.email}: ` +
          `HTTP ${started.status} ${JSON.stringify(started.body)}`
      );

      const attemptId = started.body.attempt.id;

      for (let i = 0; i < 5; i += 1) {
        const state = await client.get(`/api/v1/attempts/${attemptId}`);
        if (state.body.finished) break;

        assert.ok(
          state.body.attempt,
          `no se pudo leer el intento ${attemptId}: HTTP ${state.status} ${JSON.stringify(state.body)}`
        );
        if (!state.body.attempt.item) break;

        const item = state.body.attempt.item;
        await client.post(`/api/v1/attempts/${attemptId}/answers`, {
          questionId: item.questionId,
          answerKey: item.options[0].key
        });
      }

      await client.post(`/api/v1/attempts/${attemptId}/submit`);
    }

    return assessment;
  }

  async function teacherClient() {
    const client = createClient(ctx.app);
    await client.login({ email: ADMIN.email, password: ADMIN.password });
    return client;
  }

  /* ================= Estado provisional ================= */

  describe("estado provisional", () => {
    test("las entregas quedan provisionales, no cerradas", async () => {
      const assessment = await applied();

      const rows = ctx.db
        .prepare("SELECT status, COUNT(*) AS n FROM attempts WHERE assessment_id = ? GROUP BY status")
        .all(assessment.id);

      assert.deepEqual(rows, [{ status: "provisional", n: 8 }]);
    });

    test("el estudiante NO ve la nota antes de sustentar", async () => {
      // Es el centro del diseno: si la viera, sabria si le conviene presentarse.
      const assessment = await applied({ showFeedback: "immediate" });

      const client = createClient(ctx.app);
      await client.login({ email: students[0].email, password: STUDENT_PASSWORD });

      const attempt = ctx.db
        .prepare("SELECT id FROM attempts WHERE assessment_id = ? AND student_id = ?")
        .get(assessment.id, students[0].id);

      const response = await client.get(`/api/v1/attempts/${attempt.id}`);
      const result = response.body.result || response.body;

      assert.ok(
        !JSON.stringify(result).includes('"grade"'),
        "la nota no puede aparecer en la respuesta"
      );
      assert.match(JSON.stringify(result), /pendiente de la sustentacion/i);
    });
  });

  /* ================= Muestreo ================= */

  describe("muestreo", () => {
    test("la vista previa no crea nada", async () => {
      const assessment = await applied();
      const client = await teacherClient();

      const response = await client.get(
        `/api/v1/assessments/${assessment.id}/sustentacion/muestreo`
      );

      assert.equal(response.status, 200);
      assert.ok(response.body.summary.selected > 0);

      const creadas = ctx.db
        .prepare(
          "SELECT COUNT(*) AS n FROM defenses d JOIN attempts t ON t.id = d.attempt_id WHERE t.assessment_id = ?"
        )
        .get(assessment.id).n;
      assert.equal(creadas, 0, "la vista previa no debe crear fichas");
    });

    test("crear las fichas es idempotente", async () => {
      const assessment = await applied();
      const client = await teacherClient();

      const primera = await client.post(
        `/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`,
        {}
      );
      assert.equal(primera.status, 201);

      const antes = ctx.db
        .prepare(
          "SELECT COUNT(*) AS n FROM defenses d JOIN attempts t ON t.id = d.attempt_id WHERE t.assessment_id = ?"
        )
        .get(assessment.id).n;

      await client.post(`/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`, {});

      const despues = ctx.db
        .prepare(
          "SELECT COUNT(*) AS n FROM defenses d JOIN attempts t ON t.id = d.attempt_id WHERE t.assessment_id = ?"
        )
        .get(assessment.id).n;

      assert.equal(despues, antes, "repetir el sorteo no puede duplicar fichas");
    });

    test("rechaza el muestreo si la evaluacion no exige sustentacion", async () => {
      const assessment = await applied({ requiresDefense: false });
      const client = await teacherClient();

      const response = await client.post(
        `/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`,
        {}
      );
      assert.equal(response.status, 400);
    });

    test("la ficha guarda POR QUE se seleccionó a cada quien", async () => {
      const assessment = await applied();
      const client = await teacherClient();
      await client.post(`/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`, {});

      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/sustentacion`);

      for (const d of body.defenses) {
        assert.ok(["flagged", "random", "manual"].includes(d.selection));
      }
    });
  });

  /* ================= Aislamiento ================= */

  describe("aislamiento", () => {
    test("un estudiante no puede ver las fichas", async () => {
      const assessment = await applied();
      const client = createClient(ctx.app);
      await client.login({ email: students[0].email, password: STUDENT_PASSWORD });

      const response = await client.get(`/api/v1/assessments/${assessment.id}/sustentacion`);
      assert.equal(response.status, 403);
    });

    test("otra docente no puede ver las fichas", async () => {
      const assessment = await applied();

      const other = await ctx.factory.createTeacher({
        ...OTHER_TEACHER,
        email: `otra-sust-${Math.random()}@prueba.co`
      });
      const client = createClient(ctx.app);
      await client.login({ email: other.email, password: OTHER_TEACHER.password });

      const response = await client.get(`/api/v1/assessments/${assessment.id}/sustentacion`);
      assert.equal(response.status, 404, "404 y no 403: no se confirma que exista");
    });

    test("otra docente no puede resolver una ficha ajena", async () => {
      const assessment = await applied();
      const mine = await teacherClient();
      await mine.post(`/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`, {});

      const { body } = await mine.get(`/api/v1/assessments/${assessment.id}/sustentacion`);
      const defenseId = body.defenses[0].id;

      const other = await ctx.factory.createTeacher({
        ...OTHER_TEACHER,
        email: `otra-resolver-${Math.random()}@prueba.co`
      });
      const client = createClient(ctx.app);
      await client.login({ email: other.email, password: OTHER_TEACHER.password });

      const response = await client.post(`/api/v1/sustentacion/${defenseId}`, {
        outcome: "not_confirmed"
      });
      assert.equal(response.status, 404);
    });
  });

  /* ================= Resolucion ================= */

  describe("resolucion", () => {
    test("confirmar cierra el intento y deja la nota firme", async () => {
      const assessment = await applied();
      const client = await teacherClient();
      await client.post(`/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`, {});

      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/sustentacion`);
      const defense = body.defenses[0];

      const response = await client.post(`/api/v1/sustentacion/${defense.id}`, {
        outcome: "confirmed",
        observation: "Resolvio el ejercicio 2 en el tablero sin dificultad."
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.defense.finalGrade, defense.provisionalGrade);

      const attempt = ctx.db
        .prepare("SELECT status, answer_grade FROM attempts WHERE id = ?")
        .get(defense.attemptId);

      assert.equal(attempt.status, "submitted", "el intento debe quedar cerrado");
      assert.equal(
        attempt.answer_grade,
        defense.provisionalGrade,
        "answer_grade conserva lo que saco el quiz"
      );
    });

    test("no confirmar deja la nota en cero", async () => {
      const assessment = await applied();
      const client = await teacherClient();
      await client.post(`/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`, {});

      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/sustentacion`);
      const defense = body.defenses[0];

      const response = await client.post(`/api/v1/sustentacion/${defense.id}`, {
        outcome: "not_confirmed",
        observation: "No supo explicar el procedimiento."
      });

      assert.equal(response.body.defense.finalGrade, 0);
    });

    test("la ausencia NO cierra el intento", async () => {
      // Faltar no es lo mismo que no sustentar: la nota queda en suspenso y la
      // decide la docente, no un cero automatico.
      const assessment = await applied();
      const client = await teacherClient();
      await client.post(`/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`, {});

      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/sustentacion`);
      const defense = body.defenses[0];

      const response = await client.post(`/api/v1/sustentacion/${defense.id}`, {
        outcome: "absent"
      });

      assert.equal(response.body.pending, true);
      assert.equal(response.body.defense.finalGrade, null);

      const attempt = ctx.db
        .prepare("SELECT status FROM attempts WHERE id = ?")
        .get(defense.attemptId);
      assert.equal(attempt.status, "provisional", "sigue pendiente a proposito");
    });

    test("resolver dos veces no reabre el intento", async () => {
      const assessment = await applied();
      const client = await teacherClient();
      await client.post(`/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`, {});

      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/sustentacion`);
      const defense = body.defenses[0];

      await client.post(`/api/v1/sustentacion/${defense.id}`, { outcome: "confirmed" });
      await client.post(`/api/v1/sustentacion/${defense.id}`, { outcome: "not_confirmed" });

      const attempt = ctx.db
        .prepare("SELECT status FROM attempts WHERE id = ?")
        .get(defense.attemptId);
      assert.equal(attempt.status, "submitted");
    });

    test("queda registrado en la auditoria", async () => {
      const assessment = await applied();
      const client = await teacherClient();
      await client.post(`/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`, {});

      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/sustentacion`);
      await client.post(`/api/v1/sustentacion/${body.defenses[0].id}`, {
        outcome: "confirmed"
      });

      const row = ctx.db
        .prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'defense.resolved'")
        .get();
      assert.ok(row.n > 0, "cambiar una nota debe quedar registrado");
    });

    test("usa la politica CONGELADA en la ficha, no la vigente", async () => {
      // Si la evaluacion cambia de politica a mitad de las sustentaciones, las
      // ya hechas no pueden recalcularse con otra regla.
      const assessment = await applied({ defensePolicy: "confirm" });
      const client = await teacherClient();
      await client.post(`/api/v1/assessments/${assessment.id}/sustentacion/seleccionar`, {});

      ctx.db
        .prepare("UPDATE assessments SET defense_policy = 'weighted' WHERE id = ?")
        .run(assessment.id);

      const { body } = await client.get(`/api/v1/assessments/${assessment.id}/sustentacion`);
      const defense = body.defenses[0];

      // Sin defenseGrade: con la politica ponderada fallaria. Con la congelada
      // ('confirm') debe resolver sin problema.
      const response = await client.post(`/api/v1/sustentacion/${defense.id}`, {
        outcome: "confirmed"
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.defense.finalGrade, defense.provisionalGrade);
    });
  });
});
