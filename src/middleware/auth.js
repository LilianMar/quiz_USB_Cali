"use strict";

const { unauthorized, forbidden } = require("../lib/httpError");
const { ROLES } = require("../config/constants");

/**
 * Autenticacion y autorizacion basadas en sesion.
 *
 * En la Fase 1 se anade requireCourseAccess, que verifica que el recurso
 * pertenece al usuario. Sin ese segundo nivel existe IDOR: bastaria cambiar el
 * id en la URL para leer el curso de otro docente.
 */

function requireAuth(req, _res, next) {
  if (req.session && req.session.userId) return next();
  return next(unauthorized("Debes iniciar sesion."));
}

function requireRole(...roles) {
  const allowed = new Set(roles);
  return function check(req, _res, next) {
    if (!req.session || !req.session.userId) {
      return next(unauthorized("Debes iniciar sesion."));
    }
    if (!allowed.has(req.session.role)) {
      return next(forbidden("Tu rol no tiene permiso para esta accion."));
    }
    return next();
  };
}

const requireStaff = () => requireRole(ROLES.ADMIN, ROLES.TEACHER);

/* --- Versiones para paginas HTML: redirigen en vez de devolver JSON --- */

/*
 * Las redirecciones llevan req.basePath delante (lo pone app.js). Si la
 * aplicacion esta colgada de /quiz, un res.redirect("/login") a secas manda al
 * navegador a la raiz del dominio, donde contesta una aplicacion distinta.
 */

function requireStaffPage(req, res, next) {
  const base = req.basePath || "";
  if (!req.session || !req.session.userId) return res.redirect(`${base}/login`);
  // Un estudiante autenticado que llega a una ruta docente va a su panel,
  // no al login: mandarlo al login con sesion activa es un bucle confuso.
  if (req.session.role === ROLES.STUDENT) return res.redirect(`${base}/estudiante`);
  return next();
}

function requireAuthPage(req, res, next) {
  const base = req.basePath || "";
  if (!req.session || !req.session.userId) return res.redirect(`${base}/login`);
  return next();
}

/**
 * Claves que NO se arrastran al regenerar la sesion.
 *
 * El token CSRF se descarta a proposito: al cambiar el nivel de privilegio debe
 * emitirse uno nuevo. Conservarlo mantendria vivo un token que pudo conocerse
 * antes de la autenticacion.
 */
const NON_TRANSFERABLE = new Set(["cookie", "csrfToken"]);

/**
 * Regenera el id de sesion conservando el resto de su contenido.
 *
 * Obligatorio al iniciar sesion: sin esto, un id de sesion fijado por un
 * atacante antes del login sigue siendo valido despues (fijacion de sesion).
 */
function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    const previous = { ...req.session };
    req.session.regenerate((err) => {
      if (err) return reject(err);
      for (const [key, value] of Object.entries(previous)) {
        if (!NON_TRANSFERABLE.has(key)) req.session[key] = value;
      }
      req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

function destroySession(req) {
  return new Promise((resolve, reject) => {
    req.session.destroy((err) => (err ? reject(err) : resolve()));
  });
}

module.exports = {
  requireAuth,
  requireRole,
  requireStaff,
  requireStaffPage,
  requireAuthPage,
  regenerateSession,
  destroySession
};
