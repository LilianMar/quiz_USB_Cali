"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const {
  hashPassword,
  verifyPassword,
  hashIp,
  safeEqual,
  readableCode,
  randomToken
} = require("../../src/lib/crypto");

describe("crypto", () => {
  describe("hashPassword / verifyPassword", () => {
    test("produce un hash argon2id y lo verifica", async () => {
      const hash = await hashPassword("una-clave-larga-de-prueba");
      assert.ok(hash.startsWith("$argon2id$"), hash.slice(0, 20));

      const { ok, needsRehash } = await verifyPassword("una-clave-larga-de-prueba", hash, "argon2id");
      assert.equal(ok, true);
      assert.equal(needsRehash, false);
    });

    test("rechaza la contrasena incorrecta", async () => {
      const hash = await hashPassword("correcta-y-larga-1234");
      const { ok } = await verifyPassword("incorrecta-y-larga-12", hash, "argon2id");
      assert.equal(ok, false);
    });

    test("dos hashes de la misma clave son distintos (sal aleatoria)", async () => {
      const a = await hashPassword("misma-clave-larga-123");
      const b = await hashPassword("misma-clave-larga-123");
      assert.notEqual(a, b);
    });

    test("verifica hashes bcrypt heredados y pide re-hash", async () => {
      const legacyHash = bcrypt.hashSync("admin123", 10);
      const { ok, needsRehash } = await verifyPassword("admin123", legacyHash, "bcrypt");
      assert.equal(ok, true);
      assert.equal(needsRehash, true, "un hash bcrypt debe migrarse a argon2id");
    });

    test("detecta bcrypt por el prefijo aunque el algo declarado sea otro", async () => {
      const legacyHash = bcrypt.hashSync("otra-clave", 10);
      const { ok } = await verifyPassword("otra-clave", legacyHash, "argon2id");
      assert.equal(ok, true);
    });

    test("un hash corrupto no lanza, devuelve false", async () => {
      const { ok } = await verifyPassword("cualquiera", "esto-no-es-un-hash", "argon2id");
      assert.equal(ok, false);
    });
  });

  describe("hashIp", () => {
    test("es determinista con la misma sal", () => {
      assert.equal(hashIp("192.168.1.1", "sal"), hashIp("192.168.1.1", "sal"));
    });

    test("cambia con la sal", () => {
      assert.notEqual(hashIp("192.168.1.1", "sal-a"), hashIp("192.168.1.1", "sal-b"));
    });

    test("no contiene la IP original", () => {
      const hash = hashIp("192.168.1.1", "sal");
      assert.ok(!hash.includes("192.168"));
    });

    test("devuelve null si no hay IP", () => {
      assert.equal(hashIp(null, "sal"), null);
    });
  });

  describe("safeEqual", () => {
    test("compara correctamente", () => {
      assert.equal(safeEqual("abc", "abc"), true);
      assert.equal(safeEqual("abc", "abd"), false);
    });

    test("no lanza con longitudes distintas", () => {
      assert.equal(safeEqual("corto", "mucho-mas-largo"), false);
    });

    test("rechaza valores que no son cadena", () => {
      assert.equal(safeEqual(null, "abc"), false);
      assert.equal(safeEqual("abc", undefined), false);
    });
  });

  describe("readableCode", () => {
    test("no incluye caracteres ambiguos", () => {
      for (let i = 0; i < 200; i += 1) {
        assert.ok(!/[01OIL]/.test(readableCode(8)), "0/1/O/I/L confunden al copiar");
      }
    });

    test("respeta la longitud pedida", () => {
      assert.equal(readableCode(8).length, 8);
      assert.equal(readableCode(12).length, 12);
    });
  });

  describe("randomToken", () => {
    test("genera valores unicos y aptos para URL", () => {
      const tokens = new Set(Array.from({ length: 100 }, () => randomToken(32)));
      assert.equal(tokens.size, 100);
      for (const token of tokens) {
        assert.match(token, /^[A-Za-z0-9_-]+$/);
      }
    });
  });
});
