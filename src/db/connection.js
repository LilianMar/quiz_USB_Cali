"use strict";

const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

/**
 * Abre la base de datos con los PRAGMA correctos.
 *
 * - WAL: permite lecturas concurrentes con una escritura en curso. Es lo que
 *   resuelve el hallazgo A4 (condicion de carrera al escribir los JSON).
 * - foreign_keys: SQLite las ignora por defecto. Sin esto, las claves foraneas
 *   del esquema serian decorativas.
 * - busy_timeout: en vez de fallar de inmediato si la BD esta bloqueada,
 *   reintenta durante 5 s. Relevante cuando 30 estudiantes envian a la vez.
 */
function openDatabase(dbPath, { readonly = false, verbose = null } = {}) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath, { readonly, verbose });

  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.pragma("synchronous = NORMAL");

  return db;
}

/**
 * Envuelve una funcion en una transaccion. better-sqlite3 revierte
 * automaticamente si la funcion lanza.
 */
function transaction(db, fn) {
  return db.transaction(fn);
}

module.exports = { openDatabase, transaction };
