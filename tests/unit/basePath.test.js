"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeBasePath,
  basePathFromUrl,
  originFromUrl
} = require("../../src/lib/basePath");

describe("prefijo de montaje", () => {
  describe("normalizeBasePath", () => {
    test("la raiz siempre es la cadena vacia", () => {
      // "" y "/" tienen que dar lo mismo: concatenar "/" + "/login" produciria
      // "//login", que el navegador interpreta como otro dominio.
      for (const entrada of ["", "/", null, undefined]) {
        assert.equal(normalizeBasePath(entrada), "");
      }
    });

    test("anade la barra inicial y quita la final", () => {
      assert.equal(normalizeBasePath("quiz"), "/quiz");
      assert.equal(normalizeBasePath("/quiz"), "/quiz");
      assert.equal(normalizeBasePath("/quiz/"), "/quiz");
      assert.equal(normalizeBasePath("/quiz///"), "/quiz");
      assert.equal(normalizeBasePath("  /quiz/  "), "/quiz");
    });

    test("conserva los prefijos de varios segmentos", () => {
      assert.equal(normalizeBasePath("/apps/quiz/"), "/apps/quiz");
    });
  });

  describe("basePathFromUrl", () => {
    test("saca el prefijo de la direccion publica", () => {
      assert.equal(basePathFromUrl("https://lidis.usbcali.edu.co/quiz/"), "/quiz");
      assert.equal(basePathFromUrl("https://lidis.usbcali.edu.co/quiz"), "/quiz");
    });

    test("un dominio propio no tiene prefijo", () => {
      assert.equal(basePathFromUrl("https://quiz.usbcali.edu.co"), "");
      assert.equal(basePathFromUrl("https://quiz.usbcali.edu.co/"), "");
      assert.equal(basePathFromUrl("http://localhost:3000"), "");
    });

    test("una direccion ilegible cae en la raiz, no en undefined", () => {
      assert.equal(basePathFromUrl("no-es-una-url"), "");
    });
  });

  describe("originFromUrl", () => {
    test("descarta el prefijo y la barra final", () => {
      // Es lo que usa SEB para rehacer la URL absoluta: si llevara el prefijo,
      // se duplicaria con el que ya trae req.originalUrl.
      assert.equal(
        originFromUrl("https://lidis.usbcali.edu.co/quiz/"),
        "https://lidis.usbcali.edu.co"
      );
      assert.equal(originFromUrl("http://localhost:3000"), "http://localhost:3000");
    });
  });

  describe("configuracion deducida de APP_URL", () => {
    test("env.load deja basePath y appOrigin listos", () => {
      const { load } = require("../../src/config/env");
      const config = load({
        NODE_ENV: "test",
        APP_URL: "https://lidis.usbcali.edu.co/quiz/",
        SESSION_SECRET: "secreto-de-prueba-suficientemente-largo-1234567890",
        APP_SALT: "sal-de-prueba-12345678"
      });

      assert.equal(config.basePath, "/quiz");
      assert.equal(config.appOrigin, "https://lidis.usbcali.edu.co");
    });
  });
});
