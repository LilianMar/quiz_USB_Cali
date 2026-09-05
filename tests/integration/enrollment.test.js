"use strict";

const { test, describe, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

describe("integracion: cuentas y matriculas", () => {
  let ctx;
  let teacher;
  let course;
  let group;

  before(async () => {
    ctx = await createTestApp();
    teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);
    const created = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });
    course = created.course;
    group = created.group;
  });

  after(() => ctx.close());

  /* ---------------- Registro con codigo ---------------- */

  describe("registro de estudiante con codigo de matricula", () => {
    test("crea la cuenta y matricula en un solo paso", async () => {
      const client = createClient(ctx.app);

      const response = await client.register({
        email: "nueva@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Nueva Estudiante",
        enrollCode: group.enroll_code
      });

      assert.equal(response.status, 201);
      assert.equal(response.body.user.role, "student");
      assert.equal(response.body.redirectTo, "/estudiante");

      const user = ctx.repos.userRepo.findByEmail("nueva@prueba.edu.co");
      assert.ok(user, "la cuenta debe existir");
      assert.ok(
        ctx.repos.enrollmentRepo.isEnrolledInGroup(user.id, group.id),
        "debe quedar matriculada"
      );
    });

    test("queda con la sesion iniciada tras registrarse", async () => {
      const client = createClient(ctx.app);
      await client.register({
        email: "consesion@prueba.edu.co",
        password: "otra-clave-larga-valida",
        fullName: "Con Sesion",
        enrollCode: group.enroll_code
      });

      const me = await client.get("/api/v1/auth/me");
      assert.equal(me.status, 200);
      assert.equal(me.body.user.email, "consesion@prueba.edu.co");
    });

    test("rechaza un codigo inexistente", async () => {
      const client = createClient(ctx.app);
      const response = await client.register({
        email: "sincodigo@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Sin Codigo",
        enrollCode: "NOEXISTE"
      });

      assert.equal(response.status, 400);
      assert.equal(
        ctx.repos.userRepo.findByEmail("sincodigo@prueba.edu.co"),
        null,
        "no debe crearse la cuenta si el codigo es invalido"
      );
    });

    test("rechaza el registro si la inscripcion esta cerrada", async () => {
      const closed = ctx.factory.createCourseWithGroup({
        teacherId: teacher.id,
        code: "CER-1",
        groupName: "Grupo cerrado"
      });
      ctx.repos.courseRepo.updateGroup(closed.group.id, {
        name: "Grupo cerrado",
        enrollOpen: false,
        maxStudents: null
      });

      const client = createClient(ctx.app);
      const response = await client.register({
        email: "tarde@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Llego Tarde",
        enrollCode: closed.group.enroll_code
      });

      assert.equal(response.status, 400);
      assert.match(response.body.error.message, /cerrada/i);
    });

    test("respeta el cupo maximo del grupo", async () => {
      const limited = ctx.factory.createCourseWithGroup({
        teacherId: teacher.id,
        code: "CUP-1",
        groupName: "Grupo con cupo"
      });
      ctx.repos.courseRepo.updateGroup(limited.group.id, {
        name: "Grupo con cupo",
        enrollOpen: true,
        maxStudents: 1
      });

      const first = createClient(ctx.app);
      const firstResponse = await first.register({
        email: "cupo1@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Primera Estudiante",
        enrollCode: limited.group.enroll_code
      });
      assert.equal(firstResponse.status, 201);

      const second = createClient(ctx.app);
      const secondResponse = await second.register({
        email: "cupo2@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Segunda Estudiante",
        enrollCode: limited.group.enroll_code
      });

      assert.equal(secondResponse.status, 409);
      assert.match(secondResponse.body.error.message, /cupo/i);
    });

    test("rechaza contrasenas que no cumplen la politica", async () => {
      const client = createClient(ctx.app);
      const response = await client.register({
        email: "debil@prueba.edu.co",
        password: "corta",
        fullName: "Clave Debil",
        enrollCode: group.enroll_code
      });

      assert.equal(response.status, 400);
      assert.ok(Array.isArray(response.body.error.details));
    });

    test("rechaza una contrasena que contiene el propio nombre", async () => {
      const client = createClient(ctx.app);
      const response = await client.register({
        email: "conNombre@prueba.edu.co",
        password: "martinez-martinez",
        fullName: "Martinez Martinez",
        enrollCode: group.enroll_code
      });

      assert.equal(response.status, 400);
      assert.ok(
        response.body.error.details.some((d) => /nombre/i.test(d)),
        "debe explicar que no puede contener el nombre"
      );
    });

    test("normaliza el codigo: minusculas y espacios", async () => {
      const client = createClient(ctx.app);
      const messyCode = ` ${group.enroll_code.toLowerCase()} `;

      const response = await client.register({
        email: "desordenado@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Codigo Desordenado",
        enrollCode: messyCode
      });

      assert.equal(response.status, 201, "el codigo se transcribe a mano: debe tolerar formato");
    });

    test("no permite dos cuentas con el mismo correo", async () => {
      const client = createClient(ctx.app);
      const response = await client.register({
        email: "nueva@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Duplicada",
        enrollCode: group.enroll_code
      });

      assert.equal(response.status, 409);
    });
  });

  /* ---------------- Matricula adicional ---------------- */

  describe("matricula en un segundo grupo", () => {
    test("un estudiante puede unirse a otra materia con su codigo", async () => {
      const other = ctx.factory.createCourseWithGroup({
        teacherId: teacher.id,
        code: "SEG-1",
        name: "Segunda Materia",
        groupName: "Grupo unico"
      });

      const client = createClient(ctx.app);
      await client.register({
        email: "dosmaterias@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Dos Materias",
        enrollCode: group.enroll_code
      });

      const response = await client.post("/api/v1/my/enrollments", {
        enrollCode: other.group.enroll_code
      });
      assert.equal(response.status, 201);

      const courses = await client.get("/api/v1/my/courses");
      assert.equal(courses.body.length, 2);
    });

    test("no permite matricularse dos veces en el mismo grupo", async () => {
      const client = createClient(ctx.app);
      await client.register({
        email: "repetida@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Matricula Repetida",
        enrollCode: group.enroll_code
      });

      const response = await client.post("/api/v1/my/enrollments", {
        enrollCode: group.enroll_code
      });
      assert.equal(response.status, 409);
    });
  });

  /* ---------------- Cambio de contrasena ---------------- */

  describe("cambio de contrasena", () => {
    let student;

    beforeEach(async () => {
      student = await ctx.factory.createStudent({
        email: `cambio-${Date.now()}@prueba.edu.co`,
        fullName: "Rotacion Periodica"
      });
      ctx.factory.enroll(group.id, student.id);
    });

    test("exige la contrasena actual", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: student.email, password: STUDENT_PASSWORD });

      const response = await client.post("/api/v1/auth/change-password", {
        currentPassword: "la-que-no-es-1234",
        newPassword: "clave-nueva-valida-2026"
      });

      assert.equal(response.status, 403);
    });

    test("cambia la clave y cierra la sesion", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: student.email, password: STUDENT_PASSWORD });

      const response = await client.post("/api/v1/auth/change-password", {
        currentPassword: STUDENT_PASSWORD,
        newPassword: "clave-nueva-valida-2026"
      });
      assert.equal(response.status, 200);

      // La sesion anterior deja de valer: una credencial nueva invalida la vieja.
      const me = await client.get("/api/v1/auth/me");
      assert.equal(me.status, 401);

      const relogin = createClient(ctx.app);
      const ok = await relogin.login({
        email: student.email,
        password: "clave-nueva-valida-2026"
      });
      assert.equal(ok.status, 200);
    });
  });

  /* ---------------- Restablecimiento por la docente ---------------- */

  describe("restablecimiento de contrasena", () => {
    test("la docente genera un codigo y el estudiante lo usa una sola vez", async () => {
      const student = await ctx.factory.createStudent({
        email: "olvidadiza@prueba.edu.co",
        fullName: "Olvido Su Acceso"
      });
      ctx.factory.enroll(group.id, student.id);

      const teacherClient = createClient(ctx.app);
      await teacherClient.login({ email: ADMIN.email, password: ADMIN.password });

      const issued = await teacherClient.post(`/api/v1/students/${student.id}/password-reset`);
      assert.equal(issued.status, 200);
      assert.ok(issued.body.token);

      const studentClient = createClient(ctx.app);
      const reset = await studentClient.post("/api/v1/auth/reset-password", {
        token: issued.body.token,
        newPassword: "clave-restablecida-2026"
      });
      assert.equal(reset.status, 200);

      const login = createClient(ctx.app);
      assert.equal(
        (await login.login({ email: student.email, password: "clave-restablecida-2026" })).status,
        200
      );

      // Un solo uso: el mismo codigo ya no sirve.
      const reuse = await studentClient.post("/api/v1/auth/reset-password", {
        token: issued.body.token,
        newPassword: "otra-clave-distinta-2026"
      });
      assert.equal(reuse.status, 400);
    });

    test("el token se guarda hasheado, no en claro", async () => {
      const student = await ctx.factory.createStudent({
        email: "hasheado@prueba.edu.co",
        fullName: "Token Hasheado"
      });
      ctx.factory.enroll(group.id, student.id);

      const teacherClient = createClient(ctx.app);
      await teacherClient.login({ email: ADMIN.email, password: ADMIN.password });
      const issued = await teacherClient.post(`/api/v1/students/${student.id}/password-reset`);

      const rows = ctx.db
        .prepare("SELECT token_hash FROM user_tokens WHERE user_id = ?")
        .all(student.id);

      assert.ok(rows.length > 0);
      for (const row of rows) {
        assert.notEqual(row.token_hash, issued.body.token, "no debe guardarse el token en claro");
      }
    });
  });

  /* ---------------- Gestion de grupos ---------------- */

  /**
   * Intento minimo ya presentado. Solo importa que exista la fila: es lo que
   * miran las guardas de borrado de grupo y de matricula.
   */
  function crearIntento(assessmentId, studentId) {
    return ctx.repos.attemptRepo.createWithItems(
      {
        assessment_id: assessmentId,
        student_id: studentId,
        attempt_number: 1,
        status: "submitted",
        question_order: JSON.stringify([]),
        option_orders: JSON.stringify({}),
        deadline_at: "2026-01-01 12:00:00",
        ip_hash: null,
        user_agent: null,
        device_hash: null,
        session_id: null,
        declaration_accepted_at: null,
        declaration_hash: null,
        seb_status: null,
        watermark_seed: null
      },
      []
    );
  }

  describe("codigos de matricula", () => {
    test("no contienen caracteres ambiguos", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      for (let i = 0; i < 10; i += 1) {
        const response = await client.post(`/api/v1/courses/${course.id}/groups`, {
          name: `Grupo generado ${i}`,
          enrollOpen: true
        });
        assert.equal(response.status, 201);
        assert.ok(
          !/[01OIL]/.test(response.body.enrollCode),
          `codigo ambiguo: ${response.body.enrollCode}`
        );
      }
    });

    test("regenerar el codigo invalida el anterior", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const created = await client.post(`/api/v1/courses/${course.id}/groups`, {
        name: "Grupo a regenerar",
        enrollOpen: true
      });
      const oldCode = created.body.enrollCode;

      const regenerated = await client.post(`/api/v1/groups/${created.body.id}/regenerate-code`);
      assert.equal(regenerated.status, 200);
      assert.notEqual(regenerated.body.enrollCode, oldCode);

      const student = createClient(ctx.app);
      const attempt = await student.register({
        email: "codigoviejo@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Codigo Viejo",
        enrollCode: oldCode
      });
      assert.equal(attempt.status, 400, "el codigo anterior debe dejar de funcionar");
    });

    /*
     * Borrado de grupos.
     *
     * Lo que bloquea no es tener estudiantes, sino tener REGISTRO ACADEMICO.
     * Un grupo creado por error debe poder deshacerse aunque ya haya gente
     * matriculada; uno donde alguien presento no, porque `assessments`
     * cae en CASCADE y con el se irian las notas.
     */
    test("elimina un grupo con estudiantes matriculados pero sin intentos", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const { group: vacio } = ctx.factory.createCourseWithGroup({
        teacherId: teacher.id,
        code: "MAT-BORRA",
        name: "Materia para borrar grupo",
        termCode: "2026-3"
      });
      const alumno = await ctx.factory.createStudent({
        email: "matriculado.sin.intentos@prueba.edu.co",
        fullName: "Sin Intentos"
      });
      ctx.factory.enroll(vacio.id, alumno.id);
      assert.equal(ctx.repos.enrollmentRepo.countActive(vacio.id), 1);

      const response = await client.delete(`/api/v1/groups/${vacio.id}`);
      assert.equal(response.status, 200);

      assert.equal(ctx.repos.courseRepo.findGroupById(vacio.id), null, "el grupo desaparece");
      assert.equal(
        ctx.repos.enrollmentRepo.find(vacio.id, alumno.id),
        null,
        "la matricula se va en cascada con el grupo"
      );
      assert.ok(
        ctx.repos.userRepo.findByEmail("matriculado.sin.intentos@prueba.edu.co"),
        "la cuenta del estudiante NO se borra"
      );
    });

    test("no permite eliminar un grupo con intentos ya presentados", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const { course: materia, group: conNotas } = ctx.factory.createCourseWithGroup({
        teacherId: teacher.id,
        code: "MAT-NOTAS",
        name: "Materia con intentos",
        termCode: "2026-4"
      });
      const alumno = await ctx.factory.createStudent({
        email: "con.intentos@prueba.edu.co",
        fullName: "Con Intentos"
      });
      ctx.factory.enroll(conNotas.id, alumno.id);

      const evaluacion = ctx.repos.assessmentRepo.create({
        courseId: materia.id,
        courseGroupId: conNotas.id,
        title: "Quiz del grupo",
        status: "closed",
        createdBy: teacher.id
      });
      crearIntento(evaluacion.id, alumno.id);

      const response = await client.delete(`/api/v1/groups/${conNotas.id}`);
      assert.equal(response.status, 409);
      assert.match(response.body.error.message, /intento/i);

      assert.ok(
        ctx.repos.courseRepo.findGroupById(conNotas.id),
        "el grupo debe seguir existiendo tras el rechazo"
      );
    });
  });

  /* ---------------- Eliminar la matricula de un estudiante ---------------- */

  describe("eliminar matricula", () => {
    test("elimina la matricula de un estudiante sin intentos y conserva su cuenta", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const alumno = await ctx.factory.createStudent({
        email: "matricula.equivocada@prueba.edu.co",
        fullName: "Matricula Equivocada"
      });
      const matricula = ctx.factory.enroll(group.id, alumno.id);

      const response = await client.delete(`/api/v1/enrollments/${matricula.id}`);
      assert.equal(response.status, 200);

      assert.equal(
        ctx.repos.enrollmentRepo.find(group.id, alumno.id),
        null,
        "la matricula desaparece"
      );
      assert.ok(
        ctx.repos.userRepo.findByEmail("matricula.equivocada@prueba.edu.co"),
        "la cuenta sigue existiendo: puede estar en otras materias"
      );
    });

    test("no permite eliminar la matricula de quien ya presento: debe retirarse", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const { course: materia, group: grupo } = ctx.factory.createCourseWithGroup({
        teacherId: teacher.id,
        code: "MAT-PRES",
        name: "Materia con presentacion",
        termCode: "2026-5"
      });
      const alumno = await ctx.factory.createStudent({
        email: "ya.presento@prueba.edu.co",
        fullName: "Ya Presento"
      });
      const matricula = ctx.factory.enroll(grupo.id, alumno.id);

      const evaluacion = ctx.repos.assessmentRepo.create({
        courseId: materia.id,
        courseGroupId: grupo.id,
        title: "Quiz presentado",
        status: "closed",
        createdBy: teacher.id
      });
      crearIntento(evaluacion.id, alumno.id);

      const response = await client.delete(`/api/v1/enrollments/${matricula.id}`);
      assert.equal(response.status, 409);
      assert.match(response.body.error.message, /Retirar/i);

      assert.ok(
        ctx.repos.enrollmentRepo.find(grupo.id, alumno.id),
        "la matricula debe seguir ahi tras el rechazo"
      );
    });

    test("una docente no puede eliminar matriculas de otra", async () => {
      const otra = await ctx.factory.createTeacher({
        email: "ajena.grupos@prueba.edu.co",
        password: "una-clave-larga-valida",
        fullName: "Docente Ajena"
      });
      const { group: suyo } = ctx.factory.createCourseWithGroup({
        teacherId: otra.id,
        code: "MAT-AJENA",
        name: "Materia ajena",
        termCode: "2026-6"
      });
      const alumno = await ctx.factory.createStudent({
        email: "alumno.ajeno@prueba.edu.co",
        fullName: "Alumno Ajeno"
      });
      const matricula = ctx.factory.enroll(suyo.id, alumno.id);

      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const response = await client.delete(`/api/v1/enrollments/${matricula.id}`);
      assert.equal(response.status, 404, "no debe filtrar que la matricula existe");
      assert.ok(ctx.repos.enrollmentRepo.find(suyo.id, alumno.id), "no se toca");
    });
  });
});
