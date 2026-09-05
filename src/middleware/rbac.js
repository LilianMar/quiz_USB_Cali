"use strict";

const { forbidden, notFound, unauthorized } = require("../lib/httpError");
const { ROLES } = require("../config/constants");

/**
 * Autorizacion a nivel de RECURSO.
 *
 * El rol por si solo no basta. `requireRole('teacher')` confirma que quien pide
 * es docente, pero no que la materia 7 sea SUYA. Sin esta segunda comprobacion
 * existe IDOR: cambiar el id en la URL devuelve los datos de otro docente o de
 * otro curso.
 *
 * Regla de este proyecto: todo endpoint que reciba un id de materia o de grupo
 * pasa por una de estas guardas. No hay excepciones.
 *
 * Se responde 404 —no 403— cuando el recurso existe pero es de otro: confirmar
 * la existencia de una materia ajena ya es filtrar informacion.
 */
function createAccessGuards({ courseRepo, enrollmentRepo }) {
  const isStaff = (role) => role === ROLES.ADMIN || role === ROLES.TEACHER;

  /**
   * La pertenencia NO tiene excepcion por rol: ni siquiera un administrador
   * accede a la materia de otro docente.
   *
   * En un sistema con soporte tecnico separado tendria sentido un superusuario,
   * pero aqui la cuenta de administracion es la de la propia docente. Un rodeo
   * "por si acaso" solo abriria un camino silencioso a datos personales de
   * estudiantes de otros cursos, sin aportar nada operativo.
   *
   * Para administrar la plataforma (periodos, cuentas) basta el rol; para leer
   * o modificar una materia hace falta ser su dueno.
   */
  const owns = (course, session) => course.teacher_id === session.userId;

  /**
   * Resuelve :courseId y lo deja en req.course.
   * - Docente/admin: debe ser el dueno de la materia.
   * - Estudiante: debe estar matriculado en alguno de sus grupos.
   */
  function requireCourseAccess(req, _res, next) {
    const session = req.session;
    if (!session || !session.userId) return next(unauthorized("Debes iniciar sesion."));

    const courseId = Number(req.params.courseId ?? req.params.id);
    if (!Number.isInteger(courseId) || courseId <= 0) {
      return next(notFound("Materia no encontrada."));
    }

    const course = courseRepo.findCourseById(courseId);
    if (!course) return next(notFound("Materia no encontrada."));

    if (isStaff(session.role)) {
      if (!owns(course, session)) return next(notFound("Materia no encontrada."));
    } else if (!enrollmentRepo.isEnrolledInCourse(session.userId, courseId)) {
      return next(notFound("Materia no encontrada."));
    }

    req.course = course;
    return next();
  }

  /** Igual que la anterior, pero exige ser el docente dueno. */
  function requireCourseOwner(req, _res, next) {
    const session = req.session;
    if (!session || !session.userId) return next(unauthorized("Debes iniciar sesion."));
    if (!isStaff(session.role)) return next(forbidden("Solo el docente puede hacer esto."));

    const courseId = Number(req.params.courseId ?? req.params.id);
    const course = courseRepo.findCourseById(courseId);

    if (!course) return next(notFound("Materia no encontrada."));
    if (!owns(course, session)) return next(notFound("Materia no encontrada."));

    req.course = course;
    return next();
  }

  /**
   * Resuelve :groupId y lo deja en req.group (incluye los datos de su materia).
   */
  function requireGroupAccess({ ownerOnly = false } = {}) {
    return function guard(req, _res, next) {
      const session = req.session;
      if (!session || !session.userId) return next(unauthorized("Debes iniciar sesion."));

      const groupId = Number(req.params.groupId ?? req.params.id);
      if (!Number.isInteger(groupId) || groupId <= 0) {
        return next(notFound("Grupo no encontrado."));
      }

      const group = courseRepo.findGroupWithCourse(groupId);
      if (!group) return next(notFound("Grupo no encontrado."));

      if (isStaff(session.role)) {
        if (!owns(group, session)) return next(notFound("Grupo no encontrado."));
      } else {
        if (ownerOnly) return next(forbidden("Solo el docente puede hacer esto."));
        if (!enrollmentRepo.isEnrolledInGroup(session.userId, groupId)) {
          return next(notFound("Grupo no encontrado."));
        }
      }

      req.group = group;
      return next();
    };
  }

  return { requireCourseAccess, requireCourseOwner, requireGroupAccess };
}

module.exports = { createAccessGuards };
