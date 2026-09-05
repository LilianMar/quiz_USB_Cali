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
 * CRITERIO DE ACEPTACION DE LA FASE 1
 *
 * "Dos materias con grupos distintos; un estudiante matriculado en una no puede
 *  ver nada de la otra."
 *
 * Estas pruebas son la parte que no se puede comprobar leyendo el codigo: que
 * cambiar un id en la URL no devuelva datos ajenos. Es la clase de fallo (IDOR,
 * OWASP A01) que no rompe nada visiblemente y por eso sobrevive a las pruebas
 * manuales.
 */
describe("seguridad: aislamiento entre materias (IDOR)", () => {
  let ctx;
  let scenario;

  before(async () => {
    ctx = await createTestApp();

    const teacherA = ctx.repos.userRepo.findByEmail(ADMIN.email);
    const teacherB = await ctx.factory.createTeacher(OTHER_TEACHER);

    // Materia A, de la docente principal.
    const a = ctx.factory.createCourseWithGroup({
      teacherId: teacherA.id,
      code: "MAT-101",
      name: "Matematicas Fundamentales",
      groupName: "Grupo A"
    });

    // Materia B, de otra docente.
    const b = ctx.factory.createCourseWithGroup({
      teacherId: teacherB.id,
      code: "FIS-201",
      name: "Fisica Mecanica",
      groupName: "Grupo B"
    });

    const studentA = await ctx.factory.createStudent({
      email: "ana@prueba.edu.co",
      fullName: "Ana Estudiante"
    });
    const studentB = await ctx.factory.createStudent({
      email: "bruno@prueba.edu.co",
      fullName: "Bruno Estudiante"
    });

    ctx.factory.enroll(a.group.id, studentA.id);
    ctx.factory.enroll(b.group.id, studentB.id);

    scenario = { teacherA, teacherB, a, b, studentA, studentB };
  });

  after(() => ctx.close());

  /* ---------------- Docente contra docente ---------------- */

  describe("una docente no accede a la materia de otra", () => {
    let teacherAClient;

    before(async () => {
      teacherAClient = createClient(ctx.app);
      await teacherAClient.login({ email: ADMIN.email, password: ADMIN.password });
    });

    test("solo lista sus propias materias", async () => {
      const response = await teacherAClient.get("/api/v1/courses");

      assert.equal(response.status, 200);
      const codes = response.body.map((c) => c.code);
      assert.deepEqual(codes, ["MAT-101"], "no debe aparecer la materia de la otra docente");
    });

    test("GET de la materia ajena responde 404, no 403", async () => {
      const response = await teacherAClient.get(`/api/v1/courses/${scenario.b.course.id}`);

      // 404 y no 403: confirmar que existe ya seria filtrar informacion.
      assert.equal(response.status, 404);
    });

    test("no puede modificar la materia ajena", async () => {
      const response = await teacherAClient.put(`/api/v1/courses/${scenario.b.course.id}`, {
        code: "HACK-1",
        name: "Materia secuestrada",
        gradeScaleMin: 0,
        gradeScaleMax: 5,
        passingGrade: 3
      });

      assert.equal(response.status, 404);

      const untouched = ctx.repos.courseRepo.findCourseById(scenario.b.course.id);
      assert.equal(untouched.name, "Fisica Mecanica", "la materia ajena no debe cambiar");
    });

    test("no puede archivar la materia ajena", async () => {
      const response = await teacherAClient.post(
        `/api/v1/courses/${scenario.b.course.id}/archive`
      );
      assert.equal(response.status, 404);
      assert.equal(ctx.repos.courseRepo.findCourseById(scenario.b.course.id).archived_at, null);
    });

    test("no puede crear grupos en la materia ajena", async () => {
      const response = await teacherAClient.post(
        `/api/v1/courses/${scenario.b.course.id}/groups`,
        { name: "Grupo infiltrado", enrollOpen: true }
      );
      assert.equal(response.status, 404);
    });

    test("no puede ver la lista de estudiantes del grupo ajeno", async () => {
      const response = await teacherAClient.get(
        `/api/v1/groups/${scenario.b.group.id}/students`
      );
      assert.equal(response.status, 404);
    });

    test("no puede obtener el codigo de matricula del grupo ajeno", async () => {
      const response = await teacherAClient.post(
        `/api/v1/groups/${scenario.b.group.id}/regenerate-code`
      );
      assert.equal(response.status, 404);

      const group = ctx.repos.courseRepo.findGroupById(scenario.b.group.id);
      assert.equal(
        group.enroll_code,
        scenario.b.group.enroll_code,
        "el codigo ajeno no debe regenerarse"
      );
    });

    test("no puede anadir estudiantes al grupo ajeno", async () => {
      const response = await teacherAClient.post(
        `/api/v1/groups/${scenario.b.group.id}/students`,
        { email: "infiltrado@prueba.edu.co", fullName: "Estudiante Infiltrado" }
      );
      assert.equal(response.status, 404);
    });

    test("no puede importar una lista al grupo ajeno", async () => {
      const response = await teacherAClient.post(
        `/api/v1/groups/${scenario.b.group.id}/students/import`,
        { csv: "nombre,correo\nInfiltrado Total,otro@prueba.edu.co\n" }
      );
      assert.equal(response.status, 404);
    });

    test("no puede restablecer la clave de un estudiante ajeno", async () => {
      const response = await teacherAClient.post(
        `/api/v1/students/${scenario.studentB.id}/password-reset`
      );
      assert.equal(response.status, 404);
    });
  });

  /* ---------------- Estudiante contra materia ajena ---------------- */

  describe("un estudiante no accede a la materia en la que no esta", () => {
    let studentAClient;

    before(async () => {
      studentAClient = createClient(ctx.app);
      await studentAClient.login({
        email: scenario.studentA.email,
        password: STUDENT_PASSWORD
      });
    });

    test("solo ve las materias en las que esta matriculado", async () => {
      const response = await studentAClient.get("/api/v1/my/courses");

      assert.equal(response.status, 200);
      assert.equal(response.body.length, 1);
      assert.equal(response.body[0].courseCode, "MAT-101");
    });

    test("no puede listar las materias del panel docente", async () => {
      const response = await studentAClient.get("/api/v1/courses");
      assert.equal(response.status, 403);
    });

    test("no puede ver la lista de estudiantes de su propio grupo", async () => {
      // Ni siquiera del suyo: la lista de companeros es dato del docente.
      const response = await studentAClient.get(
        `/api/v1/groups/${scenario.a.group.id}/students`
      );
      assert.equal(response.status, 403);
    });

    test("no puede ver el grupo de la materia ajena", async () => {
      const response = await studentAClient.get(
        `/api/v1/groups/${scenario.b.group.id}/students`
      );
      assert.equal(response.status, 403);
    });

    test("no puede crear materias", async () => {
      const term = ctx.repos.courseRepo.listTerms()[0];
      const response = await studentAClient.post("/api/v1/courses", {
        termId: term.id,
        code: "HACK-2",
        name: "Materia del estudiante"
      });
      assert.equal(response.status, 403);
    });

    test("no puede retirar la matricula de otro estudiante", async () => {
      const enrollment = ctx.repos.enrollmentRepo.find(
        scenario.b.group.id,
        scenario.studentB.id
      );
      const response = await studentAClient.post(
        `/api/v1/enrollments/${enrollment.id}/withdraw`
      );

      assert.equal(response.status, 403);
      assert.equal(
        ctx.repos.enrollmentRepo.findById(enrollment.id).status,
        "active",
        "la matricula ajena no debe cambiar"
      );
    });

    test("no puede acceder al historico de resultados", async () => {
      const response = await studentAClient.get("/api/v1/legacy/results");
      assert.equal(response.status, 403);
    });

    test("la pagina del panel docente lo devuelve a su panel", async () => {
      const response = await studentAClient.get("/docente");
      assert.equal(response.status, 302);
      assert.equal(response.headers.location, "/estudiante");
    });
  });

  /* ---------------- Matriculas cruzadas ---------------- */

  describe("matriculas", () => {
    test("una docente no puede retirar una matricula de otra materia", async () => {
      const teacherAClient = createClient(ctx.app);
      await teacherAClient.login({ email: ADMIN.email, password: ADMIN.password });

      const enrollment = ctx.repos.enrollmentRepo.find(
        scenario.b.group.id,
        scenario.studentB.id
      );
      const response = await teacherAClient.post(
        `/api/v1/enrollments/${enrollment.id}/withdraw`
      );

      assert.equal(response.status, 404);
      assert.equal(ctx.repos.enrollmentRepo.findById(enrollment.id).status, "active");
    });

    test("la docente si puede retirar una matricula de su propia materia", async () => {
      const teacherAClient = createClient(ctx.app);
      await teacherAClient.login({ email: ADMIN.email, password: ADMIN.password });

      const enrollment = ctx.repos.enrollmentRepo.find(
        scenario.a.group.id,
        scenario.studentA.id
      );
      const response = await teacherAClient.post(
        `/api/v1/enrollments/${enrollment.id}/withdraw`
      );

      assert.equal(response.status, 200);
      assert.equal(ctx.repos.enrollmentRepo.findById(enrollment.id).status, "withdrawn");

      // Se restaura para no afectar a otras pruebas del archivo.
      ctx.repos.enrollmentRepo.reactivate(enrollment.id);
    });
  });

  /* ---------------- Identificadores invalidos ---------------- */

  describe("identificadores manipulados", () => {
    const malformed = ["0", "-1", "abc", "1e9", "999999"];

    for (const id of malformed) {
      test(`GET /api/v1/courses/${id} no expone nada`, async () => {
        const client = createClient(ctx.app);
        await client.login({ email: ADMIN.email, password: ADMIN.password });

        const response = await client.get(`/api/v1/courses/${id}`);
        assert.ok(
          [400, 404].includes(response.status),
          `esperaba 400 o 404, fue ${response.status}`
        );
      });
    }
  });
});
