"use strict";

/**
 * Prefijo de montaje de la aplicacion.
 *
 * La plataforma puede vivir en la raiz de un dominio propio
 * (https://quiz.usbcali.edu.co) o colgada de una ruta compartida con otras
 * aplicaciones (https://lidis.usbcali.edu.co/quiz/). En el segundo caso todas
 * las direcciones que la aplicacion genera —redirecciones, enlaces, peticiones
 * a la API, la cookie de sesion— tienen que llevar ese prefijo, o el navegador
 * las pide en la raiz del dominio y ahi contesta otra aplicacion distinta.
 *
 * El prefijo NO es una variable aparte: se deduce de APP_URL. Tener dos valores
 * que deben coincidir es tener un valor que algun dia no coincidira, y el
 * sintoma seria un login que redirige al sitio equivocado en produccion y en
 * ningun otro lado. Con un solo valor eso no puede pasar.
 */

/** Devuelve "" o "/prefijo": siempre con barra inicial y nunca con barra final. */
function normalizeBasePath(value) {
  if (!value) return "";

  let result = String(value).trim();
  if (!result) return "";

  if (!result.startsWith("/")) result = `/${result}`;
  result = result.replace(/\/+$/, "");

  return result === "/" ? "" : result;
}

/**
 * Extrae el prefijo de la direccion publica.
 *
 *   https://lidis.usbcali.edu.co/quiz/  ->  "/quiz"
 *   https://quiz.usbcali.edu.co/        ->  ""
 *   http://localhost:3000               ->  ""
 */
function basePathFromUrl(appUrl) {
  try {
    return normalizeBasePath(new URL(appUrl).pathname);
  } catch {
    // APP_URL ya paso la validacion de Zod antes de llegar aqui; si aun asi no
    // se puede analizar, la raiz es la respuesta segura.
    return "";
  }
}

/** El origen de APP_URL sin el prefijo: "https://lidis.usbcali.edu.co". */
function originFromUrl(appUrl) {
  try {
    return new URL(appUrl).origin;
  } catch {
    return String(appUrl).replace(/\/$/, "");
  }
}

module.exports = { normalizeBasePath, basePathFromUrl, originFromUrl };
