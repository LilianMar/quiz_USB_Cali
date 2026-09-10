"use strict";

const { hashPassword, randomToken } = require("../lib/crypto");
const { validatePassword } = require("./password.policy");
const { badRequest, conflict, notFound, forbidden } = require("../lib/httpError");
const { ROLES } = require("../config/constants");

/**
 * Alta y mantenimiento de cuentas.
 *
 * DECISION SOBRE EL CONTROL DE ACCESO AL REGISTRO
 *
 * No hay registro abierto. Un estudiante solo puede crear cuenta si aporta un
 * CODIGO DE MATRICULA valido de un grupo con inscripcion abierta. El codigo lo
 * comparte la docente en clase, asi que la puerta la controla ella.
 *
 * Esto sustituye a la verificacion por correo como control de admision, que es
 * lo que permite operar sin servidor SMTP (ver PLAN.md §15, H-011). La
 * verificacion de correo queda como refuerzo opcional, no como requisito.
 */
function createAccountService({
  userRepo,
  courseRepo,
  enrollmentRepo,
  tokenRepo,
  auditRepo,
  pendingGradesService,
  db
}) {
  /**
   * Aplica las notas que esperaban a esta persona, sin poder romper nada.
   *
   * Resolver pendientes es un extra sobre matricularse: si falla, el estudiante
   * TIENE que quedar matriculado igual. Por eso el error se registra y se sigue
   * —la nota queda pendiente y la docente la ve en su lista— en vez de propagarse
   * y abortar un registro que ya estaba bien.
   */
  function safeResolvePending({ studentId, courseId, fullName }) {
    if (!pendingGradesService) return [];
    try {
      return pendingGradesService.resolveForStudent({ studentId, courseId, fullName });
    } catch (error) {
      auditRepo.record({
        actorId: studentId,
        actorRole: ROLES.STUDENT,
        action: "grade.pending_resolve_failed",
        entityType: "user",
        entityId: studentId,
        newValue: { courseId, error: error.message }
      });
      return [];
    }
  }

  /**
   * Registro de estudiante con codigo de matricula.
   * Crear la cuenta y matricularla ocurren en la misma transaccion: una cuenta
   * creada sin matricula dejaria al estudiante fuera de todo, sin forma de entrar.
   */
  async function registerStudent({ email, password, fullName, documentId, enrollCode, ipHash }) {
    const normalizedEmail = String(email).trim().toLowerCase();
    const code = String(enrollCode).trim().toUpperCase();

    const group = courseRepo.findGroupWithCourseByCode(code);
    if (!group) {
      throw badRequest("El codigo de matricula no es valido.");
    }
    if (!group.enroll_open) {
      throw badRequest("La inscripcion a este grupo esta cerrada. Habla con tu docente.");
    }
    if (group.course_archived_at) {
      throw badRequest("Esta materia ya no esta activa.");
    }

    if (group.max_students) {
      const current = enrollmentRepo.countActive(group.id);
      if (current >= group.max_students) {
        throw conflict("El grupo ya alcanzo su cupo maximo.");
      }
    }

    const problems = validatePassword(password, { email: normalizedEmail, fullName });
    if (problems.length) {
      throw badRequest("La contrasena no cumple la politica.", problems);
    }

    const existing = userRepo.findByEmail(normalizedEmail);

    // Si ya existe la cuenta, no se crea otra: se matricula en el grupo nuevo.
    // Un estudiante puede cursar dos materias distintas con el mismo correo.
    if (existing) {
      if (existing.role !== ROLES.STUDENT) {
        throw conflict("Ese correo ya esta en uso.");
      }
      throw conflict(
        "Ya existe una cuenta con ese correo. Inicia sesion y usa el codigo desde tu panel."
      );
    }

    const passwordHash = await hashPassword(password);

    const create = db.transaction(() => {
      const user = userRepo.create({
        email: normalizedEmail,
        passwordHash,
        fullName,
        documentId: documentId || null,
        role: ROLES.STUDENT,
        status: "active"
      });
      enrollmentRepo.enroll(group.id, user.id);
      return user;
    });

    const user = create();

    auditRepo.record({
      actorId: user.id,
      actorRole: ROLES.STUDENT,
      action: "user.registered",
      entityType: "user",
      entityId: user.id,
      newValue: { email: normalizedEmail, groupId: group.id, courseId: group.course_id },
      ipHash
    });

    // Si alguien importo notas de esta persona antes de que tuviera cuenta, se
    // aplican ahora. Va fuera de la transaccion de creacion a proposito: un
    // fallo aqui no puede impedir que el registro se complete.
    const pending = safeResolvePending({
      studentId: user.id,
      courseId: group.course_id,
      fullName: user.full_name
    });

    return { user, group, pendingGrades: pending };
  }

  /** Matricula a un estudiante ya registrado en otro grupo, con codigo. */
  function joinWithCode({ studentId, enrollCode, ipHash }) {
    const code = String(enrollCode).trim().toUpperCase();
    const group = courseRepo.findGroupWithCourseByCode(code);

    if (!group) throw badRequest("El codigo de matricula no es valido.");
    if (!group.enroll_open) throw badRequest("La inscripcion a este grupo esta cerrada.");
    if (group.course_archived_at) throw badRequest("Esta materia ya no esta activa.");

    const existing = enrollmentRepo.find(group.id, studentId);
    if (existing && existing.status === "active") {
      throw conflict("Ya estas matriculado en este grupo.");
    }

    if (group.max_students && enrollmentRepo.countActive(group.id) >= group.max_students) {
      throw conflict("El grupo ya alcanzo su cupo maximo.");
    }

    const enrollment = enrollmentRepo.enroll(group.id, studentId);

    auditRepo.record({
      actorId: studentId,
      actorRole: ROLES.STUDENT,
      action: "enrollment.joined",
      entityType: "enrollment",
      entityId: enrollment.id,
      newValue: { groupId: group.id, courseId: group.course_id },
      ipHash
    });

    const student = userRepo.findById(studentId);
    const pending = safeResolvePending({
      studentId,
      courseId: group.course_id,
      fullName: student ? student.full_name : ""
    });

    return { enrollment, group, pendingGrades: pending };
  }

  /** Cambio de contrasena por el propio usuario. Exige la actual. */
  async function changePassword({ userId, currentPassword, newPassword, ipHash, verifyCurrent }) {
    const user = userRepo.findById(userId);
    if (!user) throw notFound("Usuario no encontrado.");

    const valid = await verifyCurrent(currentPassword, user);
    if (!valid) throw forbidden("La contrasena actual no es correcta.");

    const problems = validatePassword(newPassword, { email: user.email, fullName: user.full_name });
    if (problems.length) {
      throw badRequest("La contrasena nueva no cumple la politica.", problems);
    }

    userRepo.updatePassword(user.id, await hashPassword(newPassword), "argon2id");

    auditRepo.record({
      actorId: user.id,
      actorRole: user.role,
      action: "user.password_changed",
      entityType: "user",
      entityId: user.id,
      ipHash
    });

    return true;
  }

  /**
   * Restablecimiento iniciado por la docente.
   *
   * Sin servidor SMTP no hay recuperacion autonoma por correo. En un curso
   * presencial la alternativa practica es que la docente genere un codigo de un
   * solo uso y lo entregue en persona, que ademas verifica la identidad mejor
   * que un correo.
   */
  function issuePasswordReset({ studentId, actorId, actorRole, ipHash }) {
    const user = userRepo.findById(studentId);
    if (!user) throw notFound("Usuario no encontrado.");
    if (user.role !== ROLES.STUDENT) {
      throw forbidden("Solo se pueden restablecer contrasenas de estudiantes.");
    }

    const token = randomToken(24);
    tokenRepo.issue({
      userId: user.id,
      token,
      purpose: "password_reset",
      expiresInMinutes: 60 * 24,
      createdBy: actorId
    });

    auditRepo.record({
      actorId,
      actorRole,
      action: "user.password_reset_issued",
      entityType: "user",
      entityId: user.id,
      ipHash
    });

    // El valor en claro solo se devuelve aqui; despues solo existe su hash.
    return { token, user };
  }

  /** Consumo del codigo de restablecimiento por el estudiante. */
  async function resetPasswordWithToken({ token, newPassword, ipHash }) {
    const row = tokenRepo.consume(token, "password_reset");
    if (!row) throw badRequest("El codigo no es valido o ya expiro.");

    const user = userRepo.findById(row.user_id);
    if (!user) throw notFound("Usuario no encontrado.");

    const problems = validatePassword(newPassword, { email: user.email, fullName: user.full_name });
    if (problems.length) {
      throw badRequest("La contrasena no cumple la politica.", problems);
    }

    userRepo.updatePassword(user.id, await hashPassword(newPassword), "argon2id");

    auditRepo.record({
      actorId: user.id,
      actorRole: user.role,
      action: "user.password_reset_completed",
      entityType: "user",
      entityId: user.id,
      ipHash
    });

    return user;
  }

  return {
    registerStudent,
    joinWithCode,
    changePassword,
    issuePasswordReset,
    resetPasswordWithToken
  };
}

module.exports = { createAccountService };
