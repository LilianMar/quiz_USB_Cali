"use strict";

const { randomToken, safeEqual } = require("../lib/crypto");
const { forbidden } = require("../lib/httpError");

/**
 * Proteccion CSRF por token sincronizador (hallazgo A2).
 *
 * El token vive en la sesion del servidor y debe llegar en la cabecera
 * X-CSRF-Token. Una pagina de otro origen puede provocar que el navegador
 * envie la cookie de sesion, pero no puede leer el token: la politica de mismo
 * origen se lo impide.
 *
 * sameSite=lax en la cookie es defensa en profundidad, no sustituto: no cubre
 * navegadores antiguos ni subdominios comprometidos.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const HEADER = "x-csrf-token";

/** Garantiza que la sesion tenga token y lo expone en res.locals. */
function csrfToken(req, _res, next) {
  if (req.session && !req.session.csrfToken) {
    req.session.csrfToken = randomToken(32);
  }
  next();
}

/** Rechaza mutaciones sin token valido. */
function csrfProtection(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const expected = req.session && req.session.csrfToken;
  const received = req.get(HEADER) || (req.body && req.body._csrf);

  if (!expected || !received || !safeEqual(String(received), expected)) {
    return next(
      forbidden("Token CSRF ausente o invalido. Recarga la pagina e intenta de nuevo.")
    );
  }

  return next();
}

module.exports = { csrfToken, csrfProtection, HEADER };
