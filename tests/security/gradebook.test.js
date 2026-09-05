"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, OTHER_TEACHER, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Libro de calificaciones, de extremo a extremo (Fase 5).
 *
 * Es la pantalla que reune TODAS las notas del curso, asi que es tambien la que
 * mas dano hace si se filtra. Lo que se verifica:
 *
 *  - Un estudiante ve solo lo suyo, y solo lo publicado.
 *  - Otra docente no ve nada.
 *  - La exportacion no ejecuta formulas al abrirse en Excel.
 *  - Una nota sin publicar no entra en la definitiva.
 */
describe("seguridad: libro de calificaciones", () => {
  let ctx;
  let teacher;
  let course;
  let group;
  let students = [];
  let assessmentIds = {};

  before(async () => {
    ctx = await createTestApp();
    teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);

    const created = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });
    course = created.course;
    group = created.group;

    const bank = ctx.repos.questionRepo.createBank({ courseId: course.id, name: "Banco" });
    const questions = Array.from({ length: 4 }, (_, i) =>
      ctx.repos.questionRepo.createQuestion({
        bankId: bank.id,
        type: "multiple_choice",
        stem: `Pregunta ${i + 1}: resuelve el ejercicio planteado y elige la opcion`,
        points: 1,
        options: ["A", "B", "C", "D"].map((label, k) => ({
          label: `${label}${i}`,
          isCorrect: k === 0
        }))
      })
    );

    // Dos evaluaciones con peso: 40 y 60.
    for (const [title, weight] of [
      ["Quiz 1", 40],
      ["Parcial", 60]
    ]) {
      const assessment = ctx.repos.assessmentRepo.create({
        courseId: course.id,
        title,
        status: "open",
        durationMinutes: 30,
        shuffleQuestions: false,
        createdBy: teacher.id,
        weightInCourse: weight,
        requireDeclaration: false
      });
      ctx.repos.assessmentRepo.setQuestions(
        assessment.id,
        questions.map((q) => ({ questionId: q.id, points: null }))
      );
      assessmentIds[title] = assessment.id;
    }

    // Un nombre que intenta inyectar una formula en la exportacion.
    for (const name of ["Ana Perez", '=HYPERLINK("http://malo","Reclama")']) {
      const student = await ctx.factory.createStudent({
        email: `libro${students.length}@prueba.co`,
        fullName: name
      });
      ctx.factory.enroll(group.id, student.id);
      students.push(student);
    }

    // Ambos presentan el Quiz 1; solo Ana presenta el Parcial.
    for (const [index, student] of students.entries()) {
      const client = createClient(ctx.app);
      await client.login({ email: student.email, password: STUDENT_PASSWORD });

      const evaluaciones = index === 0 ? ["Quiz 1", "Parcial"] : ["Quiz 1"];

      for (const title of evaluaciones) {
        const started = await client.startAttempt(assessmentIds[title]);
        if (!started.body.attempt) continue;
        const attemptId = started.body.attempt.id;

        for (let i = 0; i < 4; i += 1) {
          const state = await client.get(`/api/v1/attempts/${attemptId}`);
          if (state.body.finished || !state.body.attempt?.item) break;

          // La clave real, no `options[0]`: las opciones se barajan y el
          // primer botón no tiene por qué ser el correcto.
          const item = state.body.attempt.item;
          const stored = ctx.repos.attemptRepo
            .listItemsWithAnswers(attemptId)
            .find((x) => x.question_id === item.questionId);

          await client.post(`/api/v1/attempts/${attemptId}/answers`, {
            questionId: item.questionId,
            answerKey: stored.correct_key
          });
        }

        await client.post(`/api/v1/attempts/${attemptId}/submit`);
      }
    }
  });

  after(() => ctx.close());

  async function teacherClient() {
    const client = createClient(ctx.app);
    await client.login({ email: ADMIN.email, password: ADMIN.password });
    return client;
  }

  async function studentClient(index = 0) {
    const client = createClient(ctx.app);
    await client.login({ email: students[index].email, password: STUDENT_PASSWORD });
    return client;
  }

  /* ================= Matriz ================= */

  describe("matriz", () => {
    test("trae una fila por estudiante matriculado", async () => {
      const client = await teacherClient();
      const { body, status } = await client.get(`/api/v1/courses/${course.id}/libro`);

      assert.equal(status, 200);
      assert.equal(body.rows.length, students.length);
      assert.equal(body.assessments.length, 2);
    });

    test("valida que los pesos sumen 100", async () => {
      const client = await teacherClient();
      const { body } = await client.get(`/api/v1/courses/${course.id}/libro`);

      assert.equal(body.weights.total, 100);
      assert.equal(body.weights.ok, true);
    });

    test("una evaluacion abierta NO cuenta en la definitiva", async () => {
      // Todavia puede cambiar: solo cuenta cuando se cierra.
      const client = await teacherClient();
      const { body } = await client.get(`/api/v1/courses/${course.id}/libro`);

      for (const row of body.rows) {
        assert.equal(row.current, null, "sin cerrar no hay nota que promediar");
      }
    });

    test("al cerrar la evaluacion, la nota entra", async () => {
      ctx.repos.assessmentRepo.setStatus(assessmentIds["Quiz 1"], "closed");

      const client = await teacherClient();
      const { body } = await client.get(`/api/v1/courses/${course.id}/libro`);

      const ana = body.rows.find((r) => r.studentName === "Ana Perez");
      assert.equal(ana.current, 5, "acerto todo el Quiz 1");
      assert.equal(ana.coverage, 40, "el Quiz 1 vale el 40 % del curso");
      assert.equal(ana.projected, 2, "si no presentara el resto");
    });

    test("distingue quien no presento", async () => {
      ctx.repos.assessmentRepo.setStatus(assessmentIds["Parcial"], "closed");

      const client = await teacherClient();
      const { body } = await client.get(`/api/v1/courses/${course.id}/libro`);

      const otro = body.rows.find((r) => r.studentName !== "Ana Perez");
      const celdaParcial = otro.cells.find(
        (c) => c.assessmentId === assessmentIds["Parcial"]
      );

      assert.equal(celdaParcial.status, "missing");
      assert.equal(otro.coverage, 40, "solo lleva el 40 % del curso evaluado");
    });
  });

  /* ================= Aislamiento ================= */

  describe("aislamiento", () => {
    test("un estudiante no puede ver el libro del curso", async () => {
      const client = await studentClient();
      const response = await client.get(`/api/v1/courses/${course.id}/libro`);
      assert.equal(response.status, 403);
    });

    test("otra docente no puede ver el libro", async () => {
      const other = await ctx.factory.createTeacher({
        ...OTHER_TEACHER,
        email: `otra-libro-${Math.random()}@prueba.co`
      });
      const client = createClient(ctx.app);
      await client.login({ email: other.email, password: OTHER_TEACHER.password });

      const response = await client.get(`/api/v1/courses/${course.id}/libro`);
      assert.equal(response.status, 404);
    });

    test("un estudiante no puede exportar", async () => {
      const client = await studentClient();
      const response = await client.get(`/api/v1/courses/${course.id}/libro.csv`);
      assert.equal(response.status, 403);
    });

    test("sin sesion no se ve nada", async () => {
      const response = await createClient(ctx.app).get(`/api/v1/courses/${course.id}/libro`);
      assert.equal(response.status, 401);
    });
  });

  /* ================= Exportacion ================= */

  describe("exportacion", () => {
    test("un nombre con formula no se ejecuta al abrir el archivo", async () => {
      // Criterio de aceptacion de la fase.
      const client = await teacherClient();
      const response = await client.get(`/api/v1/courses/${course.id}/libro.csv`);

      assert.equal(response.status, 200);
      assert.match(response.headers["content-type"], /text\/csv/);

      const linea = response.text.split("\r\n").find((l) => l.includes("HYPERLINK"));
      assert.ok(linea, "el estudiante debe aparecer");
      assert.ok(!linea.startsWith("="), "no puede empezar por =");
      assert.ok(linea.includes("'="), "debe llevar el apostrofo protector");
    });

    test("se descarga como adjunto y no se interpreta", async () => {
      const client = await teacherClient();
      const response = await client.get(`/api/v1/courses/${course.id}/libro.csv`);

      assert.match(response.headers["content-disposition"], /attachment/);
      assert.equal(response.headers["x-content-type-options"], "nosniff");
    });

    test("queda registrado quien exporto", async () => {
      const client = await teacherClient();
      await client.get(`/api/v1/courses/${course.id}/libro.csv`);

      const row = ctx.db
        .prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'gradebook.exported'")
        .get();
      assert.ok(row.n > 0, "sacar todas las notas del curso debe dejar rastro");
    });
  });

  /* ================= Vista del estudiante ================= */

  describe("vista del estudiante", () => {
    test("ve solo sus propias notas", async () => {
      const client = await studentClient(0);
      const { body } = await client.get("/api/v1/my/libro");

      assert.ok(body.courses.length > 0);
      // Nada del otro estudiante puede aparecer.
      assert.ok(!JSON.stringify(body).includes("HYPERLINK"));
    });

    test("el porcentaje cursado es sobre el curso COMPLETO", async () => {
      // Si se calculara solo sobre lo publicado saldria 100 % siempre, y el
      // estudiante creeria haber terminado el curso a mitad de semestre.
      const client = await studentClient(1);
      const { body } = await client.get("/api/v1/my/libro");

      const curso = body.courses[0];
      assert.equal(curso.coverage, 40, "solo lleva el Quiz 1, que vale 40 %");
      assert.ok(curso.coverage < 100);
    });

    test("no aparece lo que no esta publicado", async () => {
      const assessment = ctx.repos.assessmentRepo.create({
        courseId: course.id,
        title: "Quiz sin cerrar",
        status: "open",
        durationMinutes: 30,
        createdBy: teacher.id,
        weightInCourse: 0,
        requireDeclaration: false
      });

      const client = await studentClient(0);
      const { body } = await client.get("/api/v1/my/libro");

      const titulos = body.courses.flatMap((c) => c.entries.map((e) => e.title));
      assert.ok(!titulos.includes("Quiz sin cerrar"));

      ctx.repos.assessmentRepo.remove?.(assessment.id);
    });

    test("recuerda que 'actual' no es la definitiva", async () => {
      const client = await studentClient(0);
      const { body } = await client.get("/api/v1/my/libro");

      assert.match(body.note, /no la definitiva/i);
    });
  });

  /* ================= Historial ================= */

  describe("historial", () => {
    test("devuelve los cambios registrados", async () => {
      const client = await teacherClient();
      const response = await client.get(
        `/api/v1/assessments/${assessmentIds["Quiz 1"]}/historial`
      );

      assert.equal(response.status, 200);
      assert.ok(Array.isArray(response.body));
      assert.ok(
        response.body.some((h) => h.action === "attempt.submitted"),
        "las entregas deben aparecer"
      );
    });

    test("un estudiante no puede ver el historial", async () => {
      const client = await studentClient();
      const response = await client.get(
        `/api/v1/assessments/${assessmentIds["Quiz 1"]}/historial`
      );
      assert.equal(response.status, 403);
    });
  });
});
