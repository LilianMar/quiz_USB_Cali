"use strict";

const crypto = require("crypto");
const argon2 = require("@node-rs/argon2");
const bcrypt = require("bcryptjs");
const { ARGON2 } = require("../config/constants");

/**
 * Hash de contrasena con Argon2id (recomendacion OWASP 2024).
 */
async function hashPassword(plain) {
  return argon2.hash(plain, {
    memoryCost: ARGON2.memoryCost,
    timeCost: ARGON2.timeCost,
    parallelism: ARGON2.parallelism
  });
}

/**
 * Verifica una contrasena contra un hash argon2id o bcrypt.
 *
 * Se mantiene bcrypt solo para los hashes heredados del sistema anterior:
 * cuando alguien inicia sesion con uno, se devuelve needsRehash para
 * actualizarlo a argon2id de forma transparente.
 */
async function verifyPassword(plain, hash, algo) {
  const isBcrypt = algo === "bcrypt" || /^\$2[aby]?\$/.test(hash);

  if (isBcrypt) {
    const ok = await bcrypt.compare(plain, hash);
    return { ok, needsRehash: ok };
  }

  try {
    const ok = await argon2.verify(hash, plain);
    return { ok, needsRehash: false };
  } catch {
    return { ok: false, needsRehash: false };
  }
}

/**
 * Hashea una IP con sal antes de guardarla.
 *
 * Permite detectar patrones (mismo estudiante desde dos redes, acceso
 * concurrente) sin conservar un dato personal en claro mas tiempo del necesario.
 */
function hashIp(ip, salt) {
  if (!ip) return null;
  return crypto.createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

/** Comparacion en tiempo constante, tolerante a longitudes distintas. */
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    // Se compara igual contra si mismo para no filtrar la longitud por tiempo.
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Token aleatorio en base64url, apto para URLs y cabeceras. */
function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}

/**
 * Codigo legible para matricula. Sin caracteres ambiguos (0/O, 1/l/I)
 * para que nadie se equivoque al copiarlo del tablero.
 */
const UNAMBIGUOUS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function readableCode(length = 8) {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += UNAMBIGUOUS[bytes[i] % UNAMBIGUOUS.length];
  }
  return out;
}

function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

module.exports = {
  hashPassword,
  verifyPassword,
  hashIp,
  safeEqual,
  randomToken,
  readableCode,
  sha256
};
