"use strict";

const { ZodError } = require("zod");
const { HttpError, notFound } = require("../lib/httpError");

/** 404 para rutas de API no reconocidas. */
function notFoundHandler(req, _res, next) {
  next(notFound(`Ruta no encontrada: ${req.method} ${req.path}`));
}

/**
 * Manejador central de errores (hallazgo M3).
 *
 * Antes cada catch devolvia un mensaje generico y descartaba la excepcion, lo
 * que hacia invisible cualquier fallo en produccion. Aqui todo error se
 * registra completo y al cliente solo va lo que puede ver.
 */
function errorHandler(logger) {
  // eslint-disable-next-line no-unused-vars
  return function handle(err, req, res, _next) {
    let status = 500;
    let body = { error: { code: "INTERNAL_ERROR", message: "Ocurrio un error inesperado." } };

    if (err instanceof ZodError) {
      status = 400;
      body = {
        error: {
          code: "VALIDATION_ERROR",
          message: "Los datos enviados no son validos.",
          details: err.issues.map((i) => ({
            field: i.path.join(".") || "(raiz)",
            message: i.message
          }))
        }
      };
    } else if (err instanceof HttpError) {
      status = err.status;
      body = err.toJSON();
    } else if (err && err.type === "entity.too.large") {
      status = 413;
      body = { error: { code: "PAYLOAD_TOO_LARGE", message: "El contenido enviado es demasiado grande." } };
    } else if (err && err.type === "entity.parse.failed") {
      status = 400;
      body = { error: { code: "INVALID_JSON", message: "El cuerpo de la peticion no es JSON valido." } };
    }

    const log = (req.log || logger).child({ reqId: req.id });
    const context = {
      status,
      code: body.error.code,
      method: req.method,
      path: req.originalUrl,
      userId: req.session && req.session.userId
    };

    if (status >= 500) {
      log.error({ ...context, err }, "Error no controlado");
    } else {
      log.warn(context, body.error.message);
    }

    if (res.headersSent) return;

    res.status(status).json(body);
  };
}

module.exports = { errorHandler, notFoundHandler };
