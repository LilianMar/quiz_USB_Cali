"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");
const { SESSION_COOKIE_NAME } = require("../../src/config/constants");

describe("seguridad: sesiones", () => {
  let ctx;

  before(async () => {
    ctx = await createTestApp();
  });

  after(() => ctx.close());

  describe("atributos de la cookie (hallazgo A6)", () => {
    test("es httpOnly, sameSite=lax y con ruta acotada", async () => {
      const client = createClient(ctx.app);
      const response = await client.login({ email: ADMIN.email, password: ADMIN.password });

      const cookies = response.headers["set-cookie"] || [];
      const sessionCookie = cookies.find((c) => c.startsWith(SESSION_COOKIE_NAME));

      assert.ok(sessionCookie, "debe emitirse la cookie de sesion");
      assert.match(sessionCookie, /HttpOnly/i, "sin HttpOnly, un XSS puede robar la sesion");
      assert.match(sessionCookie, /SameSite=Lax/i);
      assert.match(sessionCookie, /Path=\//);
    });
  });

  describe("persistencia (hallazgo A1)", () => {
    test("la sesion se guarda en SQLite, no en memoria", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const count = ctx.db.prepare("SELECT COUNT(*) AS n FROM sessions").get();
      assert.ok(count.n > 0, "debe existir al menos una sesion persistida");
    });

    test("cerrar sesion la elimina del almacen", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const before = ctx.db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n;
      await client.post("/api/v1/auth/logout");
      const after = ctx.db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n;

      assert.ok(after < before, "la sesion debe borrarse al cerrar");
    });

    test("tras cerrar sesion los endpoints protegidos vuelven a 401", async () => {
      const client = createClient(ctx.app);
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      assert.equal((await client.get("/api/results")).status, 200);

      await client.post("/api/v1/auth/logout");

      assert.equal((await client.get("/api/results")).status, 401);
    });
  });

  describe("fijacion de sesion", () => {
    test("el id de sesion cambia al iniciar sesion", async () => {
      const client = createClient(ctx.app);

      // Provoca la creacion de una sesion previa al login.
      await client.post("/api/register-arrival", { name: "Alguien Cualquiera" });
      const before = ctx.db.prepare("SELECT sid FROM sessions ORDER BY rowid DESC LIMIT 1").get();

      await client.login({ email: ADMIN.email, password: ADMIN.password });
      const after = ctx.db.prepare("SELECT sid FROM sessions ORDER BY rowid DESC LIMIT 1").get();

      assert.ok(before && after);
      assert.notEqual(before.sid, after.sid, "regenerar el id evita la fijacion de sesion");
    });
  });

  describe("bloqueo por intentos fallidos", () => {
    test("los fallos se acumulan en la cuenta", async () => {
      const fresh = await createTestApp();
      try {
        const client = createClient(fresh.app);

        for (let i = 0; i < 3; i += 1) {
          await client.login({ email: ADMIN.email, password: `incorrecta-numero-${i}` });
        }

        const user = fresh.db.prepare("SELECT failed_logins FROM users WHERE email = ?").get(ADMIN.email);
        assert.ok(user.failed_logins >= 3, `esperaba >= 3 fallos, hubo ${user.failed_logins}`);
      } finally {
        fresh.close();
      }
    });

    test("un login correcto reinicia el contador", async () => {
      const fresh = await createTestApp();
      try {
        const client = createClient(fresh.app);

        await client.login({ email: ADMIN.email, password: "incorrecta-1234" });
        await client.login({ email: ADMIN.email, password: ADMIN.password });

        const user = fresh.db.prepare("SELECT failed_logins FROM users WHERE email = ?").get(ADMIN.email);
        assert.equal(user.failed_logins, 0);
      } finally {
        fresh.close();
      }
    });
  });

  describe("limite de tasa (hallazgo A3)", () => {
    test("bloquea tras 30 intentos fallidos", async () => {
      const fresh = await createTestApp();
      try {
        const client = createClient(fresh.app);
        const codes = [];

        // Pasa de sobra los 30 del limite por IP. La cuenta se bloquea aparte
        // a los 10 fallos (LOCKOUT.lockAfterAttempts) y sigue devolviendo un
        // fallo (401) en cada intento siguiente, asi que la cuenta de la IP
        // sigue subiendo igual hasta topar en 429.
        for (let i = 0; i < 32; i += 1) {
          const response = await client.login({ email: ADMIN.email, password: `mala-${i}-larga` });
          codes.push(response.status);
        }

        assert.ok(codes.includes(429), `esperaba un 429 en la secuencia: ${codes.join(",")}`);
        assert.equal(codes.at(-1), 429, "los ultimos intentos deben estar bloqueados");
      } finally {
        fresh.close();
      }
    });
  });
});
