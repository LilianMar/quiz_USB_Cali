"use strict";

const OVERRIDABLE = new Set(["PUT", "DELETE", "PATCH"]);
const HEADER = "x-http-method-override";

/**
 * Reescribe POST -> PUT/DELETE/PATCH via la cabecera X-HTTP-Method-Override.
 *
 * El firewall que hay delante del dominio (fuera de este repo, ver PLAN.md
 * §15 bitacora) bloquea PUT/DELETE/PATCH y responde 200 con una pagina HTML
 * propia en vez de dejarlos llegar aqui. Al cliente le parece que la peticion
 * funciono (200 OK) pero el cambio nunca se guarda: asi se veia "edito el
 * nombre de la materia y no pasa nada" cuando en realidad si pasaba algo,
 * solo que no en este servidor.
 *
 * GET y POST si pasan el firewall, asi que el cliente manda todo como POST
 * con esta cabecera cuando la intencion real es otra, y aqui se reescribe
 * `req.method` ANTES de que las rutas lo vean. Deben quedar identicas al
 * verbo autentico, para que ninguna otra pieza (CSRF, las rutas mismas)
 * necesite saber que esto existe.
 *
 * Solo actua sobre POST reales: una peticion PUT/DELETE autentica (las
 * pruebas, por ejemplo, hablan directo con Express y nunca pasan por ningun
 * firewall) sigue exactamente igual, sin pasar por aqui.
 */
function methodOverride(req, _res, next) {
  if (req.method === "POST") {
    const override = String(req.get(HEADER) || "").toUpperCase();
    if (OVERRIDABLE.has(override)) {
      req.method = override;
    }
  }
  next();
}

module.exports = { methodOverride, HEADER };
