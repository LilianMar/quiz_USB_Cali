/**
 * Prefijo de montaje, del lado del navegador.
 *
 * El servidor inyecta <meta name="base-path" content="/quiz/"> en el <head> de
 * cada vista (ver renderView en src/app.js). De ahi sale el prefijo que hay que
 * poner delante de toda direccion absoluta que este JavaScript construya:
 * peticiones a la API y navegaciones.
 *
 * Va en un <meta> y no en un <script> en linea porque la CSP declara
 * scriptSrc: 'self' sin 'unsafe-inline'.
 *
 * Con la aplicacion en la raiz del dominio, BASE es "" y `url()` devuelve la
 * ruta sin tocar: el mismo codigo sirve para los dos despliegues.
 */

const declared = document.querySelector('meta[name="base-path"]')?.content ?? "";

/** "" o "/quiz": con barra inicial y sin barra final. */
const BASE = declared.replace(/\/+$/, "");

/**
 * Antepone el prefijo a una ruta absoluta.
 *
 * Las direcciones que ya son absolutas de verdad (http://, //host) y las
 * relativas se devuelven intactas: anteponer el prefijo ahi seria un error.
 */
function url(path) {
  if (typeof path !== "string") return path;
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  return `${BASE}${path}`;
}

export { BASE, url };
