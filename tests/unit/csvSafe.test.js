"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { escapeCell, toCsv } = require("../../src/lib/csvSafe");

describe("csvSafe", () => {
  describe("inyeccion de formulas", () => {
    const payloads = [
      ['=HYPERLINK("http://malo","clic")', "="],
      ["+1+1", "+"],
      ["-1-1", "-"],
      ["@SUM(A1:A9)", "@"],
      ["\tcomando", "tabulacion"],
      ["\rcomando", "retorno de carro"]
    ];

    for (const [payload, description] of payloads) {
      test(`neutraliza el prefijo peligroso: ${description}`, () => {
        const result = escapeCell(payload);

        // Si la celda ademas necesita entrecomillado, el apostrofo queda dentro
        // de las comillas. Lo que importa es que sea el primer caracter del
        // CONTENIDO, que es lo que Excel evalua.
        const content = result.startsWith('"') ? result.slice(1) : result;

        assert.ok(
          content.startsWith("'"),
          `el contenido deberia empezar por apostrofo: ${JSON.stringify(result)}`
        );
      });
    }

    test("no altera texto inofensivo", () => {
      assert.equal(escapeCell("Karen Sofia Ramos"), "Karen Sofia Ramos");
      assert.equal(escapeCell("3.33"), "3.33");
    });
  });

  describe("entrecomillado", () => {
    test("duplica las comillas dobles", () => {
      assert.equal(escapeCell('dijo "hola"'), '"dijo ""hola"""');
    });

    test("entrecomilla si hay separador", () => {
      assert.equal(escapeCell("Pinzon, Rosales"), '"Pinzon, Rosales"');
    });

    test("entrecomilla si hay salto de linea", () => {
      assert.equal(escapeCell("linea1\nlinea2"), '"linea1\nlinea2"');
    });

    test("un nombre peligroso queda escapado y entrecomillado", () => {
      // Combina ambas defensas: prefijo por '=' y comillas por la coma.
      const result = escapeCell('=cmd|"/c calc"!A1, x');
      assert.ok(result.startsWith("\"'="), result);
    });
  });

  describe("valores vacios", () => {
    test("null y undefined dan cadena vacia", () => {
      assert.equal(escapeCell(null), "");
      assert.equal(escapeCell(undefined), "");
    });
  });

  describe("toCsv", () => {
    test("incluye BOM y separa filas con CRLF", () => {
      const csv = toCsv(["a", "b"], [[1, 2]]);
      assert.ok(csv.startsWith("﻿"), "debe empezar con BOM para Excel");
      assert.ok(csv.includes("\r\n"), "debe usar CRLF");
    });

    test("escapa todas las celdas de todas las filas", () => {
      const csv = toCsv(["nombre"], [["=MALO()"], ["normal"]]);
      assert.ok(csv.includes("'=MALO()"));
    });
  });
});
