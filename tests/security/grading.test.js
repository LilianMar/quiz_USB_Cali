"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, OTHER_TEACHER, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Calificacion manual e hibrida (Fase 3, Modulo 3).
 *
 * Este modulo decide la nota que va al acta y guarda fotos de examenes con el
 * nombre y la letra de cada estudiante. Lo que se verifica aqui:
 *
 *  - La nota final NO se puede enviar desde el cliente (hallazgo C2 aplicado
 *    al modulo que mas importa).
 *  - Los adjuntos no se sirven como estaticos, y un estudiante no puede ver el
 *    procedimiento de otro.
 *  - Un archivo que no es imagen ni PDF no entra, aunque se llame foto.jpg.
 *  - Nada se publica sin que la docente lo publique.
 */

/** Cabeceras de archivo reales, para probar la deteccion por contenido. */
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]).toString(
  "base64"
);
const PHP = Buffer.from("<?php system($_GET[0]); ?>".padEnd(200, " ")).toString("base64");

describe("seguridad: calificacion manual", () => {
  let ctx;
  let teacher;
  let course;
  let group;
  let students = [];
  let rubric;

  before(async () => {
    ctx = await createTestApp();
    teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);

    const created = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });
    course = created.course;
    group = created.group;

    for (let i = 0; i < 3; i += 1) {
      const student = await ctx.factory.createStudent({
        email: `manual${i}@prueba.co`,
        fullName: `Estudiante Manual ${i}`
      });
      ctx.factory.enroll(group.id, student.id);
      students.push(student);
    }

    const client = await teacherClient();
    const response = await client.post(`/api/v1/courses/${course.id}/rubricas`, {
      name: "Procedimiento matematico",
      isTemplate: true,
      criteria: [
        { name: "Planteamiento", maxPoints: 2 },
        { name: "Desarrollo", maxPoints: 4 },
        { name: "Justificacion", maxPoints: 2 },
        { name: "Notacion", maxPoints: 2 }
      ]
    });
    rubric = response.body;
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

  /** Evaluacion manual con lista de trabajo ya generada. */
  async function withGradings(overrides = {}) {
    const assessment = ctx.repos.assessmentRepo.create({
      courseId: course.id,
      courseGroupId: group.id,
      title: "Parcial en papel",
      kind: "manual",
      status: "open",
      createdBy: teacher.id,
      rubricId: rubric.id,
      ...overrides
    });

    const client = await teacherClient();
    await client.post(`/api/v1/assessments/${assessment.id}/calificaciones/generar`);

    const { body } = await client.get(`/api/v1/assessments/${assessment.id}/calificaciones`);
    return { assessment, gradings: body.gradings, client };
  }

  /* ================= La nota la calcula el servidor ================= */

  describe("la nota la calcula el servidor", () => {
    test("no se puede enviar la nota final desde el cliente", async () => {
      const { gradings, client } = await withGradings();
      const grading = gradings[0];

      // Se envia una rubrica que da 2/10 (=1,0) y ADEMAS un finalGrade de 5.
      const response = await client.post(`/api/v1/calificaciones/${grading.id}`, {
        criterionScores: [{ criterionId: rubric.criteria[0].id, points: 2 }],
        finalGrade: 5,
        procedureGrade: 5
      });

      assert.equal(response.status, 200);
      assert.equal(
        response.body.grading.finalGrade,
        1,
        "debe valer lo que dice la rubrica, no lo que mando el cliente"
      );
    });

    test("un criterio no puede dar mas de su techo", async () => {
      const { gradings, client } = await withGradings();

      const response = await client.post(`/api/v1/calificaciones/${gradings[0].id}`, {
        criterionScores: [{ criterionId: rubric.criteria[0].id, points: 999 }]
      });

      // 2 de 10 -> 1,0. El 999 se recorta al techo del criterio.
      assert.equal(response.body.grading.finalGrade, 1);
    });

    test("no se pueden puntuar criterios de OTRA rubrica", async () => {
      const client = await teacherClient();
      const otra = await client.post(`/api/v1/courses/${course.id}/rubricas`, {
        name: "Otra rubrica",
        criteria: [{ name: "Ajeno", maxPoints: 10 }]
      });

      const { gradings } = await withGradings();
      const response = await client.post(`/api/v1/calificaciones/${gradings[0].id}`, {
        criterionScores: [{ criterionId: otra.body.criteria[0].id, points: 10 }]
      });

      assert.equal(
        response.body.grading.finalGrade,
        null,
        "un criterio ajeno no puede puntuar"
      );
    });

    test("queda registrado con que numeros se calculo", async () => {
      const { gradings, client } = await withGradings();

      await client.post(`/api/v1/calificaciones/${gradings[0].id}`, {
        criterionScores: rubric.criteria.map((c) => ({ criterionId: c.id, points: c.maxPoints }))
      });

      const row = ctx.db
        .prepare("SELECT formula_snapshot FROM manual_gradings WHERE id = ?")
        .get(gradings[0].id);

      const snapshot = JSON.parse(row.formula_snapshot);
      assert.equal(snapshot.procedureRaw, 10);
      assert.equal(snapshot.procedureMax, 10);
      assert.ok(snapshot.computedAt, "debe guardar cuando se calculo");
    });
  });

  /* ================= Adjuntos ================= */

  describe("adjuntos", () => {
    test("rechaza lo que no es imagen ni PDF, aunque se llame foto.jpg", async () => {
      const { gradings, client } = await withGradings();

      const response = await client.post(`/api/v1/calificaciones/${gradings[0].id}/adjuntos`, {
        fileName: "foto.jpg",
        content: PHP
      });

      assert.equal(response.status, 400);
      assert.match(response.body.error.message, /Formato no reconocido/i);
    });

    test("el nombre en disco lo pone el servidor", async () => {
      const { gradings, client } = await withGradings();

      await client.post(`/api/v1/calificaciones/${gradings[0].id}/adjuntos`, {
        fileName: "../../../etc/passwd",
        content: JPG
      });

      const row = ctx.db
        .prepare("SELECT storage_key, original_name FROM attachments ORDER BY id DESC LIMIT 1")
        .get();

      assert.match(row.storage_key, /^[a-f0-9-]{36}\.jpg$/, "un UUID, no lo que mando el cliente");
      assert.ok(!row.original_name.includes("/"), "el nombre original va saneado");
    });

    test("un estudiante NO puede ver el procedimiento de otro", async () => {
      const { gradings, client } = await withGradings();

      // Se sube al primero de la lista y se publica su nota.
      const target = gradings[0];
      const up = await client.post(`/api/v1/calificaciones/${target.id}/adjuntos`, {
        fileName: "hoja.jpg",
        content: JPG
      });
      await client.post(`/api/v1/calificaciones/${target.id}`, {
        criterionScores: [{ criterionId: rubric.criteria[0].id, points: 2 }]
      });
      await client.post(`/api/v1/calificaciones/${target.id}/publicar`);

      // Otro estudiante distinto del dueno.
      const index = students.findIndex((s) => s.id !== target.studentId);
      const otro = await studentClient(index);

      const response = await otro.get(`/api/v1/adjuntos/${up.body.id}`);
      assert.equal(response.status, 404, "404 y no 403: no se confirma que exista");
    });

    test("el dueno solo lo ve cuando la nota esta publicada", async () => {
      const { gradings, client } = await withGradings();
      const target = gradings[0];

      const up = await client.post(`/api/v1/calificaciones/${target.id}/adjuntos`, {
        fileName: "hoja.jpg",
        content: JPG
      });

      const index = students.findIndex((s) => s.id === target.studentId);
      const dueno = await studentClient(index);

      const antes = await dueno.get(`/api/v1/adjuntos/${up.body.id}`);
      assert.equal(antes.status, 403, "antes de publicar, no");

      await client.post(`/api/v1/calificaciones/${target.id}`, {
        criterionScores: [{ criterionId: rubric.criteria[0].id, points: 2 }]
      });
      await client.post(`/api/v1/calificaciones/${target.id}/publicar`);

      const despues = await dueno.get(`/api/v1/adjuntos/${up.body.id}`);
      assert.equal(despues.status, 200, "despues de publicar, si");
      assert.equal(despues.headers["content-type"], "image/jpeg");
    });

    test("sin sesion no se descarga nada", async () => {
      const { gradings, client } = await withGradings();
      const up = await client.post(`/api/v1/calificaciones/${gradings[0].id}/adjuntos`, {
        fileName: "hoja.jpg",
        content: JPG
      });

      const response = await createClient(ctx.app).get(`/api/v1/adjuntos/${up.body.id}`);
      assert.equal(response.status, 401);
    });

    test("avisa si la misma foto ya esta en otro estudiante", async () => {
      const { gradings, client } = await withGradings();

      await client.post(`/api/v1/calificaciones/${gradings[0].id}/adjuntos`, {
        fileName: "a.jpg",
        content: JPG
      });
      const segunda = await client.post(`/api/v1/calificaciones/${gradings[1].id}/adjuntos`, {
        fileName: "b.jpg",
        content: JPG
      });

      assert.ok(
        segunda.body.duplicateOf.length > 0,
        "debe avisar; puede ser un error al asignar las paginas"
      );
    });

    test("borrar el adjunto borra el archivo del disco", async () => {
      const { gradings, client } = await withGradings();
      const up = await client.post(`/api/v1/calificaciones/${gradings[0].id}/adjuntos`, {
        fileName: "hoja.jpg",
        content: JPG
      });

      const key = ctx.db
        .prepare("SELECT storage_key FROM attachments WHERE id = ?")
        .get(up.body.id).storage_key;

      await client.delete(`/api/v1/adjuntos/${up.body.id}`);

      const fs = require("fs");
      const path = require("path");
      const ruta = path.join(ctx.uploadDir, key.slice(0, 2), key);
      assert.equal(fs.existsSync(ruta), false, "no puede quedar el archivo huerfano");
    });
  });

  /* ================= Aislamiento ================= */

  describe("aislamiento", () => {
    test("otra docente no puede ver la lista de calificacion", async () => {
      const { assessment } = await withGradings();

      const other = await ctx.factory.createTeacher({
        ...OTHER_TEACHER,
        email: `otra-cal-${Math.random()}@prueba.co`
      });
      const client = createClient(ctx.app);
      await client.login({ email: other.email, password: OTHER_TEACHER.password });

      const response = await client.get(`/api/v1/assessments/${assessment.id}/calificaciones`);
      assert.equal(response.status, 404);
    });

    test("otra docente no puede calificar una ficha ajena", async () => {
      const { gradings } = await withGradings();

      const other = await ctx.factory.createTeacher({
        ...OTHER_TEACHER,
        email: `otra-cal2-${Math.random()}@prueba.co`
      });
      const client = createClient(ctx.app);
      await client.login({ email: other.email, password: OTHER_TEACHER.password });

      const response = await client.post(`/api/v1/calificaciones/${gradings[0].id}`, {
        criterionScores: []
      });
      assert.equal(response.status, 404);
    });

    test("un estudiante no puede calificar", async () => {
      const { gradings } = await withGradings();
      const client = await studentClient();

      const response = await client.post(`/api/v1/calificaciones/${gradings[0].id}`, {
        criterionScores: []
      });
      assert.equal(response.status, 403);
    });

    test("un estudiante no puede crear rubricas", async () => {
      const client = await studentClient();
      const response = await client.post(`/api/v1/courses/${course.id}/rubricas`, {
        name: "Mia",
        criteria: [{ name: "Todo", maxPoints: 10 }]
      });
      assert.equal(response.status, 403);
    });
  });

  /* ================= Publicacion ================= */

  describe("publicacion", () => {
    test("una nota sin calificar no se publica", async () => {
      const { gradings, client } = await withGradings();

      const response = await client.post(`/api/v1/calificaciones/${gradings[0].id}/publicar`);
      assert.equal(response.status, 409);
    });

    test("el estudiante no ve la nota antes de publicarla", async () => {
      const { gradings, client } = await withGradings();
      const target = gradings[0];

      await client.post(`/api/v1/calificaciones/${target.id}`, {
        criterionScores: rubric.criteria.map((c) => ({ criterionId: c.id, points: c.maxPoints }))
      });

      const index = students.findIndex((s) => s.id === target.studentId);
      const dueno = await studentClient(index);

      const response = await dueno.get("/api/v1/my/calificaciones");
      assert.ok(
        !response.body.some((g) => g.id === target.id),
        "sin publicar no debe aparecer"
      );
    });

    test("publicar en bloque solo publica lo calificado", async () => {
      const { assessment, gradings, client } = await withGradings();

      await client.post(`/api/v1/calificaciones/${gradings[0].id}`, {
        criterionScores: [{ criterionId: rubric.criteria[0].id, points: 2 }]
      });

      const response = await client.post(
        `/api/v1/assessments/${assessment.id}/calificaciones/publicar`
      );

      assert.equal(response.body.published, 1, "solo la que estaba calificada");
    });

    test("una nota publicada no se puede cambiar sin retirarla", async () => {
      const { gradings, client } = await withGradings();
      const target = gradings[0];

      await client.post(`/api/v1/calificaciones/${target.id}`, {
        criterionScores: [{ criterionId: rubric.criteria[0].id, points: 2 }]
      });
      await client.post(`/api/v1/calificaciones/${target.id}/publicar`);

      const response = await client.post(`/api/v1/calificaciones/${target.id}`, {
        criterionScores: [{ criterionId: rubric.criteria[0].id, points: 0 }]
      });

      assert.equal(response.status, 409);
      assert.match(response.body.error.message, /Retirala de publicacion/i);
    });

    test("retirar una nota publicada queda en la auditoria", async () => {
      const { gradings, client } = await withGradings();
      const target = gradings[0];

      await client.post(`/api/v1/calificaciones/${target.id}`, {
        criterionScores: [{ criterionId: rubric.criteria[0].id, points: 2 }]
      });
      await client.post(`/api/v1/calificaciones/${target.id}/publicar`);
      await client.delete(`/api/v1/calificaciones/${target.id}/publicar`);

      const row = ctx.db
        .prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'grading.unpublished'")
        .get();
      assert.ok(row.n > 0, "retirar una nota que ya se vio debe quedar registrado");
    });
  });

  /* ================= Lista de trabajo ================= */

  describe("lista de trabajo", () => {
    test("crea una ficha por estudiante matriculado", async () => {
      const { assessment } = await withGradings();

      const n = ctx.db
        .prepare("SELECT COUNT(*) AS n FROM manual_gradings WHERE assessment_id = ?")
        .get(assessment.id).n;

      assert.equal(n, students.length);
    });

    test("generar dos veces no duplica ni pisa lo calificado", async () => {
      const { assessment, gradings, client } = await withGradings();

      await client.post(`/api/v1/calificaciones/${gradings[0].id}`, {
        criterionScores: [{ criterionId: rubric.criteria[0].id, points: 2 }]
      });

      await client.post(`/api/v1/assessments/${assessment.id}/calificaciones/generar`);

      const row = ctx.db
        .prepare("SELECT COUNT(*) AS n FROM manual_gradings WHERE assessment_id = ?")
        .get(assessment.id);
      assert.equal(row.n, students.length, "sin duplicados");

      const grading = ctx.db
        .prepare("SELECT final_grade FROM manual_gradings WHERE id = ?")
        .get(gradings[0].id);
      assert.equal(grading.final_grade, 1, "lo ya calificado no se pierde");
    });

    test("un quiz normal no genera lista de calificacion", async () => {
      const assessment = ctx.repos.assessmentRepo.create({
        courseId: course.id,
        title: "Quiz normal",
        kind: "quiz",
        status: "open",
        createdBy: teacher.id
      });

      const client = await teacherClient();
      const response = await client.post(
        `/api/v1/assessments/${assessment.id}/calificaciones/generar`
      );
      assert.equal(response.status, 400);
    });
  });
});
