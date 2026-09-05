"use strict";

/**
 * Validacion en el limite de la API.
 *
 * Lo que no pasa por un esquema no entra al sistema. El resultado validado
 * reemplaza a req.body / req.params / req.query, de modo que el resto del
 * codigo trabaja siempre con datos ya normalizados.
 */
function validate(schemas) {
  return function run(req, _res, next) {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body);
      if (schemas.params) req.params = schemas.params.parse(req.params);
      if (schemas.query) req.validatedQuery = schemas.query.parse(req.query);
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { validate };
