"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { parseCsv, mapHeaders } = require("../../src/services/roster.service");

describe("analizador de CSV para listas de estudiantes", () => {
  describe("separadores", () => {
    test("detecta la coma", () => {
      const rows = parseCsv("nombre,correo\nAna Perez,ana@x.com");
      assert.deepEqual(rows[1], ["Ana Perez", "ana@x.com"]);
    });

    test("detecta el punto y coma (Excel en espanol)", () => {
      const rows = parseCsv("nombre;correo\nAna Perez;ana@x.com");
      assert.deepEqual(rows[1], ["Ana Perez", "ana@x.com"]);
    });

    test("detecta la tabulacion (pegado desde una hoja de calculo)", () => {
      const rows = parseCsv("nombre\tcorreo\nAna Perez\tana@x.com");
      assert.deepEqual(rows[1], ["Ana Perez", "ana@x.com"]);
    });
  });

  describe("formato", () => {
    test("respeta las comas dentro de comillas", () => {
      const rows = parseCsv('nombre,correo\n"Perez Gomez, Ana",ana@x.com');
      assert.deepEqual(rows[1], ["Perez Gomez, Ana", "ana@x.com"]);
    });

    test("interpreta las comillas dobles escapadas", () => {
      const rows = parseCsv('nombre,correo\n"Ana ""La Pana"" Perez",ana@x.com');
      assert.equal(rows[1][0], 'Ana "La Pana" Perez');
    });

    test("acepta saltos de linea de Windows", () => {
      const rows = parseCsv("nombre,correo\r\nAna Perez,ana@x.com\r\nLuis Diaz,luis@x.com");
      assert.equal(rows.length, 3);
    });

    test("descarta el BOM que anade Excel", () => {
      const rows = parseCsv("﻿nombre,correo\nAna Perez,ana@x.com");
      assert.equal(rows[0][0], "nombre", "el BOM no debe pegarse al primer encabezado");
    });

    test("ignora las filas vacias", () => {
      const rows = parseCsv("nombre,correo\nAna Perez,ana@x.com\n\n\nLuis Diaz,luis@x.com\n");
      assert.equal(rows.length, 3);
    });

    test("un archivo vacio devuelve una lista vacia", () => {
      assert.deepEqual(parseCsv("   "), []);
    });
  });

  describe("mapeo de encabezados", () => {
    test("reconoce los nombres habituales en espanol", () => {
      const index = mapHeaders(["nombre", "correo", "documento"]);
      assert.deepEqual(index, { fullName: 0, email: 1, documentId: 2 });
    });

    test("ignora tildes y mayusculas", () => {
      const index = mapHeaders(["NOMBRE COMPLETO", "Correo Electrónico", "Código"]);
      assert.equal(index.fullName, 0);
      assert.equal(index.email, 1);
      assert.equal(index.documentId, 2);
    });

    test("acepta encabezados en ingles", () => {
      const index = mapHeaders(["full name", "email", "id"]);
      assert.equal(index.fullName, 0);
      assert.equal(index.email, 1);
    });

    test("tolera columnas en cualquier orden", () => {
      const index = mapHeaders(["correo", "cedula", "estudiante"]);
      assert.equal(index.email, 0);
      assert.equal(index.documentId, 1);
      assert.equal(index.fullName, 2);
    });

    test("omite lo que no reconoce", () => {
      const index = mapHeaders(["nombre", "columna rara"]);
      assert.equal(index.fullName, 0);
      assert.equal(index.email, undefined);
    });
  });
});
