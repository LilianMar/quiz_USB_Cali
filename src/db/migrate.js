"use strict";

/**
 * Runner de migraciones.
 *
 * Cada migracion es un archivo .sql numerado en db/migrations/. Se aplican en
 * orden, una sola vez, dentro de una transaccion, y se registran en la tabla
 * schema_migrations junto con el hash de su contenido.
 *
 * El hash detecta un error clasico: editar una migracion que ya se aplico en
 * produccion. Si el contenido cambia, el runner se detiene en vez de dejar dos
 * entornos con esquemas silenciosamente distintos.
 *
 * Uso:
 *   node src/db/migrate.js up
 *   node src/db/migrate.js status
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const MIGRATIONS_DIR = path.join(__dirname, "migrations");

function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function ensureMigrationsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name        TEXT PRIMARY KEY,
      checksum    TEXT NOT NULL,
      applied_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

function readMigrations() {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];

  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      return { name: file, sql, checksum: sha256(sql) };
    });
}

function getApplied(db) {
  return new Map(
    db.prepare("SELECT name, checksum FROM schema_migrations").all().map((r) => [r.name, r.checksum])
  );
}

/**
 * Aplica las migraciones pendientes. Devuelve los nombres aplicados.
 * @param {import('better-sqlite3').Database} db
 * @param {(msg: string) => void} [log]
 */
function up(db, log = () => {}) {
  ensureMigrationsTable(db);

  const applied = getApplied(db);
  const migrations = readMigrations();
  const executed = [];

  for (const migration of migrations) {
    const previousChecksum = applied.get(migration.name);

    if (previousChecksum) {
      if (previousChecksum !== migration.checksum) {
        throw new Error(
          `La migracion ${migration.name} ya fue aplicada pero su contenido cambio.\n` +
            "No se puede aplicar de nuevo de forma segura. Crea una migracion nueva " +
            "en vez de editar una existente."
        );
      }
      continue;
    }

    // Las claves foraneas se desactivan durante la migracion: SQLite no soporta
    // ALTER TABLE completo y algunas migraciones recrean tablas.
    db.pragma("foreign_keys = OFF");
    const run = db.transaction(() => {
      db.exec(migration.sql);
      db.prepare("INSERT INTO schema_migrations (name, checksum) VALUES (?, ?)").run(
        migration.name,
        migration.checksum
      );
    });

    try {
      run();
      executed.push(migration.name);
      log(`  aplicada  ${migration.name}`);
    } finally {
      db.pragma("foreign_keys = ON");
    }
  }

  const violations = db.pragma("foreign_key_check");
  if (violations.length > 0) {
    throw new Error(
      `Las migraciones dejaron ${violations.length} violacion(es) de clave foranea.`
    );
  }

  return executed;
}

function status(db) {
  ensureMigrationsTable(db);
  const applied = getApplied(db);
  return readMigrations().map((m) => ({
    name: m.name,
    applied: applied.has(m.name),
    changed: applied.has(m.name) && applied.get(m.name) !== m.checksum
  }));
}

module.exports = { up, status, readMigrations };

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */

if (require.main === module) {
  const { load } = require("../config/env");
  const { openDatabase } = require("./connection");

  const config = load();
  const db = openDatabase(config.dbPath);
  const command = process.argv[2] || "up";

  try {
    if (command === "up") {
      process.stdout.write(`Base de datos: ${config.dbPath}\n`);
      const executed = up(db, (msg) => process.stdout.write(msg + "\n"));
      process.stdout.write(
        executed.length ? `\n${executed.length} migracion(es) aplicada(s).\n` : "Sin cambios: todo al dia.\n"
      );
    } else if (command === "status") {
      for (const row of status(db)) {
        const mark = row.changed ? "MODIFICADA" : row.applied ? "aplicada" : "pendiente";
        process.stdout.write(`  ${mark.padEnd(11)} ${row.name}\n`);
      }
    } else {
      process.stderr.write(`Comando desconocido: ${command}. Usa "up" o "status".\n`);
      process.exit(1);
    }
  } catch (error) {
    process.stderr.write(`\nError de migracion: ${error.message}\n`);
    process.exit(1);
  } finally {
    db.close();
  }
}
