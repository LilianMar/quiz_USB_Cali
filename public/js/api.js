/**
 * Cliente HTTP compartido.
 *
 * Se encarga del token CSRF: lo pide una vez, lo cachea y lo adjunta a toda
 * mutacion. Si el servidor lo rechaza (sesion regenerada), lo renueva y
 * reintenta una sola vez.
 *
 * Tambien es el unico sitio donde se antepone el prefijo de montaje: las
 * paginas siguen escribiendo "/api/v1/..." y `request` lo traduce a
 * "/quiz/api/v1/..." cuando toca. Ver base.js.
 */

import { BASE, url } from "./base.js";

let csrfToken = null;

async function fetchCsrfToken() {
  const response = await fetch(url("/api/v1/auth/csrf"), { credentials: "same-origin" });
  if (!response.ok) return null;
  const data = await response.json();
  csrfToken = data.csrfToken || null;
  return csrfToken;
}

const isMutation = (method) => !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());

// El firewall que hay delante del dominio bloquea PUT/DELETE/PATCH y responde
// 200 con una pagina propia en vez de dejarlos llegar al servidor: parece que
// la peticion funciono, pero el cambio nunca se guarda. GET y POST si pasan,
// asi que estos se mandan como POST con esta cabecera; methodOverride.js los
// reescribe del lado del servidor antes de que las rutas los vean.
const OVERRIDE_METHODS = new Set(["PUT", "DELETE", "PATCH"]);
const OVERRIDE_HEADER = "X-HTTP-Method-Override";

async function request(target, { method = "GET", body = null, retry = true } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== null) headers["Content-Type"] = "application/json";

  if (isMutation(method)) {
    if (!csrfToken) await fetchCsrfToken();
    if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
  }

  let wireMethod = method;
  if (OVERRIDE_METHODS.has(method.toUpperCase())) {
    headers[OVERRIDE_HEADER] = method.toUpperCase();
    wireMethod = "POST";
  }

  const response = await fetch(url(target), {
    method: wireMethod,
    headers,
    credentials: "same-origin",
    body: body === null ? undefined : JSON.stringify(body)
  });

  if (response.status === 403 && retry && isMutation(method)) {
    const data = await response.clone().json().catch(() => null);
    if (data?.error?.code === "FORBIDDEN") {
      await fetchCsrfToken();
      return request(target, { method, body, retry: false });
    }
  }

  // Sesion caducada: volver al login en vez de dejar la pagina en un estado roto.
  if (response.status === 401 && !window.location.pathname.startsWith(`${BASE}/login`)) {
    window.location.href = url("/login");
  }

  return response;
}

/** Lanza un Error enriquecido si la respuesta no es correcta; si lo es, devuelve el JSON. */
async function json(target, options) {
  const response = await request(target, options);
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const error = new Error(data?.error?.message || "Ocurrio un error inesperado.");
    error.status = response.status;
    error.code = data?.error?.code;
    error.details = data?.error?.details;
    throw error;
  }

  // El WAF de red (Radware) puede interceptar requests grandes y devolver una
  // pagina HTML con status 200: response.json() falla y data queda null.
  if (data === null) {
    throw new Error(
      "El servidor no devolvio datos validos. Si el archivo es grande, intenta importarlo " +
      "en lotes mas pequenos o contacta al administrador."
    );
  }

  return data;
}

const get = (target) => json(target);
const post = (target, body) => json(target, { method: "POST", body });
const put = (target, body) => json(target, { method: "PUT", body });
const del = (target) => json(target, { method: "DELETE" });

async function errorMessage(response, fallback = "Ocurrio un error.") {
  try {
    const data = await response.json();
    return data?.error?.message || fallback;
  } catch {
    return fallback;
  }
}

export { request, json, get, post, put, del, errorMessage, fetchCsrfToken };
