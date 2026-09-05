"use strict";

const request = require("supertest");
const { DECLARATION_HASH } = require("../../src/services/assessment/declaration");

/**
 * Cliente de pruebas que mantiene cookies y token CSRF entre peticiones,
 * como haria un navegador.
 *
 * `basePath` es el prefijo de montaje: con la aplicacion colgada de /quiz, las
 * pruebas siguen escribiendo "/api/v1/..." y el cliente lo antepone, igual que
 * hace public/js/api.js en el navegador. Vacio por defecto, que es como corre
 * el resto de la suite.
 */
function createClient(app, { basePath = "" } = {}) {
  const agent = request.agent(app);
  let csrfToken = null;

  const at = (url) => `${basePath}${url}`;

  async function refreshCsrf() {
    const response = await agent.get(at("/api/v1/auth/csrf"));
    csrfToken = response.body.csrfToken;
    return csrfToken;
  }

  async function withCsrf(method, url, body) {
    if (!csrfToken) await refreshCsrf();
    return agent[method](at(url)).set("X-CSRF-Token", csrfToken).send(body);
  }

  return {
    agent,

    get: (url) => agent.get(at(url)),
    post: (url, body = {}) => withCsrf("post", url, body),
    put: (url, body = {}) => withCsrf("put", url, body),
    delete: (url) => withCsrf("delete", url, undefined),

    /** POST deliberadamente sin token, para probar la proteccion CSRF. */
    postWithoutCsrf: (url, body = {}) => agent.post(at(url)).send(body),

    /**
     * Inicia un intento aceptando la declaracion de integridad.
     *
     * Existe porque la declaracion es OBLIGATORIA por defecto (Fase 2D) y sin
     * ella el servidor rechaza el inicio. Se hace en un helper y no repitiendo
     * el hash en cuarenta llamadas para que las pruebas sigan hablando de lo
     * que prueban. Quien quiera comprobar el rechazo usa `post` directamente.
     */
    startAttempt(assessmentId, body = {}) {
      return withCsrf("post", `/api/v1/assessments/${assessmentId}/attempts`, {
        declarationHash: DECLARATION_HASH,
        ...body
      });
    },

    async login({ email, password }) {
      await refreshCsrf();
      const response = await agent
        .post(at("/api/v1/auth/login"))
        .set("X-CSRF-Token", csrfToken)
        .send({ email, password });
      // El id de sesion se regenera al iniciar sesion: el token anterior ya no vale.
      await refreshCsrf();
      return response;
    },

    async register(payload) {
      await refreshCsrf();
      const response = await agent
        .post(at("/api/v1/auth/register"))
        .set("X-CSRF-Token", csrfToken)
        .send(payload);
      await refreshCsrf();
      return response;
    },

    refreshCsrf,
    get csrfToken() {
      return csrfToken;
    }
  };
}

module.exports = { createClient };
