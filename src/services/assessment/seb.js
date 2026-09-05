"use strict";

const { sha256, safeEqual, randomToken } = require("../../lib/crypto");

/**
 * Safe Exam Browser: verificacion de Config Key.
 *
 * SEB (ETH Zurich, software libre) convierte el equipo en un terminal de
 * examen: pantalla completa a nivel de sistema operativo, sin Alt+Tab, sin
 * portapapeles, sin capturas, lista blanca de URL. Es lo unico de todo el
 * documento anti-trampas que BLOQUEA en vez de solo registrar.
 *
 * COMO SE VERIFICA. En cada peticion SEB envia:
 *
 *   X-SafeExamBrowser-ConfigKeyHash: SHA256(URL_absoluta + configKey)
 *
 * El servidor recalcula lo mismo con su copia del Config Key. Si coincide, la
 * peticion viene de un SEB configurado con ESE archivo. Un navegador normal no
 * puede producir el hash sin conocer el Config Key, y el archivo .seb va
 * cifrado con contrasena.
 *
 * LO QUE NO HACE, y conviene tener claro antes de confiar:
 *
 *  - No impide un SEGUNDO DISPOSITIVO. El celular con una IA al lado sigue
 *    funcionando igual. Eso lo resuelve el aula, no el software.
 *  - No existe para Android ni para Chromebook. Si un estudiante solo tiene
 *    eso, exigir SEB lo deja fuera del examen.
 *  - Si el Config Key se filtra, cualquiera puede fabricar la cabecera. Por eso
 *    se guarda por evaluacion y se puede rotar.
 *
 * Ver EVALUACION_ANTITRAMPAS.md §7.5.
 */

/** Nombres de cabecera que envia SEB (case-insensitive al leerlos). */
const CONFIG_KEY_HEADER = "x-safeexambrowser-configkeyhash";
const REQUEST_HASH_HEADER = "x-safeexambrowser-requesthash";

/**
 * Genera un Config Key nuevo.
 *
 * Se usa el mismo generador de tokens que el resto del proyecto: 32 bytes de
 * aleatoriedad criptografica. SEB acepta cualquier cadena.
 */
function generateConfigKey() {
  return randomToken(32);
}

/**
 * Calcula el hash que deberia enviar SEB para una URL dada.
 *
 * La URL debe ser la ABSOLUTA que ve el navegador, incluida la cadena de
 * consulta. Si el servidor esta detras de un proxy y reconstruye mal la URL,
 * el hash no coincide y SEB legitimo queda fuera: por eso la URL se pasa
 * explicita en vez de derivarla aqui.
 */
function expectedConfigKeyHash(absoluteUrl, configKey) {
  return sha256(`${absoluteUrl}${configKey}`);
}

/**
 * Verifica una peticion.
 *
 * Devuelve 'verified' | 'missing' | 'mismatch' en vez de un booleano porque la
 * diferencia importa para el mensaje: "no estas usando SEB" y "tu SEB tiene
 * otra configuracion" se resuelven de forma distinta, y confundirlas hace que
 * la docente pierda el examen depurando lo que no es.
 */
function verifyRequest({ headers, absoluteUrl, configKey }) {
  if (!configKey) return "missing";

  const sent = headers[CONFIG_KEY_HEADER] || headers[REQUEST_HASH_HEADER];
  if (!sent) return "missing";

  const expected = expectedConfigKeyHash(absoluteUrl, configKey);
  return safeEqual(String(sent).toLowerCase(), expected.toLowerCase())
    ? "verified"
    : "mismatch";
}

/**
 * Reconstruye la URL absoluta tal como la ve el navegador.
 *
 * `req.originalUrl` conserva la ruta completa y la consulta. El origen se toma
 * de la configuracion y no de la cabecera Host: confiar en Host permitiria que
 * alguien fabricara el hash eligiendo el dominio a su gusto.
 *
 * El segundo argumento es el ORIGEN (config.appOrigin), no APP_URL: cuando la
 * aplicacion vive bajo un prefijo, ese prefijo ya viene dentro de originalUrl y
 * concatenar APP_URL entera lo duplicaria. El hash de SEB dejaria de coincidir
 * y todos los intentos apareceran como "mismatch".
 */
function absoluteUrlFor(req, origin) {
  return `${origin.replace(/\/$/, "")}${req.originalUrl}`;
}

/**
 * Genera el contenido de un archivo .seb en texto plano (plist XML).
 *
 * SEB lee un plist. En produccion conviene cifrarlo con contrasena desde el
 * configurador oficial; este archivo sirve para que la docente lo abra alli,
 * revise y exporte la version cifrada sin escribir el XML a mano.
 *
 * IMPORTANTE: el Config Key NO va dentro del archivo. SEB lo DERIVA del
 * contenido completo de la configuracion. Este generador produce el plist y
 * guarda aparte la clave que el servidor espera; quien lo use debe pegar en la
 * plataforma el Config Key que le muestre el configurador de SEB.
 */
function buildSebConfig({ startUrl, quitPassword = "", title = "Evaluacion" }) {
  const escape = (text) =>
    String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const booleans = {
    // Lo que de verdad cierra puertas.
    allowScreenSharing: false,
    enableScreenCapture: false,
    allowSpellCheck: false,
    enableJavaScript: true,
    allowBrowsingBackForward: false,
    enableBrowserWindowToolbar: false,
    showMenuBar: false,
    showTaskBar: false,
    allowSwitchToApplications: false,
    allowVirtualMachine: false,
    enableAppSwitcherCheck: true,
    forceAppFolderInstall: false,
    allowUserAppFolderInstall: true,
    enablePrintScreen: false,
    enableCtrlEsc: false,
    enableAltTab: false,
    enableAltEsc: false,
    enableAltF4: false,
    enableRightMouse: false,
    enableEsc: false,
    enableF1: false,
    enableF3: false,
    enableF12: false
  };

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>startURL</key>",
    `  <string>${escape(startUrl)}</string>`,
    "  <key>sebServerFallback</key>",
    "  <false/>",
    "  <key>browserWindowTitleSuffix</key>",
    `  <string>${escape(title)}</string>`,
    "  <key>hashedQuitPassword</key>",
    `  <string>${quitPassword ? sha256(quitPassword) : ""}</string>`
  ];

  for (const [key, value] of Object.entries(booleans)) {
    lines.push(`  <key>${key}</key>`, `  <${value ? "true" : "false"}/>`);
  }

  // Lista blanca: solo el dominio de la plataforma.
  let origin;
  try {
    origin = new URL(startUrl).origin;
  } catch {
    origin = startUrl;
  }

  lines.push(
    "  <key>URLFilterEnable</key>",
    "  <true/>",
    "  <key>URLFilterEnableContentFilter</key>",
    "  <true/>",
    "  <key>whitelistURLFilter</key>",
    `  <string>${escape(origin)}/*</string>`,
    "</dict>",
    "</plist>",
    ""
  );

  return lines.join("\n");
}

module.exports = {
  CONFIG_KEY_HEADER,
  REQUEST_HASH_HEADER,
  generateConfigKey,
  expectedConfigKeyHash,
  verifyRequest,
  absoluteUrlFor,
  buildSebConfig
};
