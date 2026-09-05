"use strict";

/**
 * Serializacion de CSV a prueba de inyeccion de formulas.
 *
 * Excel, LibreOffice y Sheets ejecutan el contenido de una celda que empieza
 * por = + - @ o por tabulacion/retorno de carro. Un estudiante llamado
 *   =HYPERLINK("http://malicioso","Reclama tu nota")
 * convierte la exportacion de notas en un vector de ataque contra quien la abra.
 *
 * La defensa estandar (OWASP) es prefijar un apostrofo, que las hojas de
 * calculo interpretan como "esto es texto".
 */
const DANGEROUS_PREFIX = /^[=+\-@\t\r]/;

function escapeCell(value) {
  if (value === null || value === undefined) return "";

  let text = String(value);

  if (DANGEROUS_PREFIX.test(text)) {
    text = `'${text}`;
  }

  // Comillas dobles duplicadas, y se entrecomilla si hay separadores o saltos.
  if (/[",\n\r]/.test(text)) {
    text = `"${text.replaceAll('"', '""')}"`;
  }

  return text;
}

function toCsv(header, rows, { separator = "," } = {}) {
  const lines = [header.map(escapeCell).join(separator)];
  for (const row of rows) {
    lines.push(row.map(escapeCell).join(separator));
  }
  // BOM para que Excel en Windows reconozca UTF-8 y no rompa las tildes.
  return "﻿" + lines.join("\r\n");
}

module.exports = { escapeCell, toCsv };
