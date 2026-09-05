"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { methodOverride, HEADER } = require("../../src/middleware/methodOverride");

function fakeReq(method, headers = {}) {
  const lower = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v;
  return {
    method,
    get(name) {
      return lower[name.toLowerCase()];
    }
  };
}

describe("sobreescritura de metodo (firewall bloquea PUT/DELETE/PATCH)", () => {
  test("un POST con la cabecera se reescribe al verbo pedido", () => {
    for (const verb of ["PUT", "DELETE", "PATCH"]) {
      const req = fakeReq("POST", { [HEADER]: verb });
      let called = false;
      methodOverride(req, {}, () => {
        called = true;
      });
      assert.equal(req.method, verb);
      assert.ok(called, "debe llamar a next()");
    }
  });

  test("la cabecera es insensible a mayusculas/minusculas, en nombre y valor", () => {
    const req = fakeReq("POST", { "x-http-method-override": "put" });
    methodOverride(req, {}, () => {});
    assert.equal(req.method, "PUT");
  });

  test("un POST sin la cabecera sigue siendo POST", () => {
    const req = fakeReq("POST");
    methodOverride(req, {}, () => {});
    assert.equal(req.method, "POST");
  });

  test("un valor que no es PUT/DELETE/PATCH se ignora", () => {
    for (const bogus of ["GET", "TRACE", "borrar-todo", ""]) {
      const req = fakeReq("POST", { [HEADER]: bogus });
      methodOverride(req, {}, () => {});
      assert.equal(req.method, "POST", `valor "${bogus}" no deberia sobreescribir`);
    }
  });

  test("un PUT o DELETE autentico no pasa por aqui: la cabecera en ellos no hace nada", () => {
    const req = fakeReq("PUT", { [HEADER]: "DELETE" });
    methodOverride(req, {}, () => {});
    assert.equal(req.method, "PUT", "solo POST puede reescribirse");
  });
});
