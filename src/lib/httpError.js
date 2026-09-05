"use strict";

/**
 * Error con codigo HTTP y codigo de aplicacion.
 *
 * Lo importante: separa el mensaje que ve el usuario de los detalles internos.
 * Un error 500 nunca debe filtrar la traza ni el SQL al cliente, pero si debe
 * quedar completo en el log.
 */
class HttpError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = status < 500;
    Error.captureStackTrace(this, HttpError);
  }

  toJSON() {
    return { error: { code: this.code, message: this.message, ...(this.details ? { details: this.details } : {}) } };
  }
}

const badRequest = (message, details) => new HttpError(400, "BAD_REQUEST", message, details);
const unauthorized = (message = "No autenticado.") => new HttpError(401, "UNAUTHORIZED", message);
const forbidden = (message = "No autorizado.") => new HttpError(403, "FORBIDDEN", message);
const notFound = (message = "Recurso no encontrado.") => new HttpError(404, "NOT_FOUND", message);
const conflict = (message, details) => new HttpError(409, "CONFLICT", message, details);
const tooMany = (message = "Demasiadas solicitudes. Intenta mas tarde.") =>
  new HttpError(429, "TOO_MANY_REQUESTS", message);

module.exports = { HttpError, badRequest, unauthorized, forbidden, notFound, conflict, tooMany };
