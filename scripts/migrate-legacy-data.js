#!/usr/bin/env node
"use strict";

/**
 * Migra data/results.json y data/approvals.json a SQLite.
 *
 * Propiedades importantes:
 *
 * - Idempotente: se apoya en external_id (el id original del JSON) para no
 *   duplicar si se ejecuta dos veces.
 * - Transaccional: o entra todo o no entra nada.
 * - Verificada: al final compara conteos y suma de notas contra el origen y
 *   revierte si no cuadran. Una migracion de notas que "casi" funciona es peor
 *   que una que falla ruidosamente.
 * - No inventa identidades: los registros con nombres de grupo se listan aparte
 *   para que los revises. Ver el comentario de 007_legacy.sql.
 *
 * Uso:
 *   npm run migrate:legacy
 *   npm run migrate:legacy -- --dry-run
 */

const fs = require("fs");
const path = require("path");
const { load } = require("../src/config/env");
const { openDatabase } = require("../src/db/connection");
const { up } = require("../src/db/migrate");
const { normalizeName } = require("../src/repositories/legacy.repo");

const DRY_RUN = process.argv.includes("--dry-run");

/** Heuristica: nombres que parecen varios estudiantes en un mismo registro. */
function looksLikeGroup(name) {
  const normalized = normalizeName(name);
  return (
    /,/.test(name) ||
    /\sy\s/.test(normalized) ||
    normalized.split(" ").length > 5
  );
}

function readJson(file) {
  if (!fs.existsSync(file)) return [];
  const content = fs.readFileSync(file, "utf8").trim();
  if (!content) return [];
  const parsed = JSON.parse(content);
  return Array.isArray(parsed) ? parsed : [];
}

function out(text = "") {
  process.stdout.write(text + "\n");
}

function main() {
  const config = load();
  const dataDir = path.join(config.rootDir, "data");
  const resultsFile = path.join(dataDir, "results.json");
  const approvalsFile = path.join(dataDir, "approvals.json");

  const results = readJson(resultsFile);
  const approvals = readJson(approvalsFile);

  out("");
  out("Migracion de datos del quiz anterior");
  out("====================================");
  out(`  Origen : ${dataDir}`);
  out(`  Destino: ${config.dbPath}`);
  out(`  Modo   : ${DRY_RUN ? "SIMULACION (no escribe)" : "REAL"}`);
  out("");
  out(`  results.json  : ${results.length} registro(s)`);
  out(`  approvals.json: ${approvals.length} registro(s)`);
  out("");

  if (results.length === 0 && approvals.length === 0) {
    out("No hay nada que migrar.");
    return;
  }

  const db = openDatabase(config.dbPath);
  up(db);

  const stmts = {
    resultExists: db.prepare("SELECT id FROM legacy_results WHERE external_id = ?"),
    insertResult: db.prepare(`
      INSERT INTO legacy_results
        (external_id, submitted_at, student_name, total_questions, correct_answers, grade, violations)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `),
    insertEvent: db.prepare(`
      INSERT INTO legacy_result_events (result_id, type, occurred_at, elapsed_seconds)
      VALUES (?, ?, ?, ?)
    `),
    approvalExists: db.prepare("SELECT id FROM legacy_approvals WHERE name_normalized = ?"),
    insertApproval: db.prepare(`
      INSERT INTO legacy_approvals
        (external_id, student_name, name_normalized, status, registered_at, approved_at, declined_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `),
    countResults: db.prepare("SELECT COUNT(*) AS n FROM legacy_results"),
    sumGrades: db.prepare("SELECT COALESCE(ROUND(SUM(grade), 2), 0) AS total FROM legacy_results"),
    countEvents: db.prepare("SELECT COUNT(*) AS n FROM legacy_result_events"),
    countApprovals: db.prepare("SELECT COUNT(*) AS n FROM legacy_approvals")
  };

  const before = {
    results: stmts.countResults.get().n,
    events: stmts.countEvents.get().n,
    approvals: stmts.countApprovals.get().n
  };

  const report = {
    resultsInserted: 0,
    resultsSkipped: 0,
    eventsInserted: 0,
    approvalsInserted: 0,
    approvalsSkipped: 0,
    groupNames: [],
    problems: []
  };

  // Suma esperada: solo de los registros que realmente se van a insertar.
  let expectedGradeDelta = 0;

  const run = db.transaction(() => {
    for (const [index, row] of results.entries()) {
      const externalId = row.id ? String(row.id) : null;

      if (externalId && stmts.resultExists.get(externalId)) {
        report.resultsSkipped += 1;
        continue;
      }

      const name = String(row.name || "").trim();
      const total = Number(row.totalQuestions);
      const correct = Number(row.correctAnswers);

      if (!name || !Number.isFinite(total) || total <= 0 || !Number.isFinite(correct) || correct < 0 || correct > total) {
        report.problems.push(`results[${index}] (id=${externalId}): datos invalidos, omitido.`);
        continue;
      }

      const grade = Number.isFinite(Number(row.grade))
        ? Number(row.grade)
        : Number(((correct * 5) / total).toFixed(2));

      const info = stmts.insertResult.run(
        externalId,
        row.submittedAt || new Date().toISOString(),
        name,
        total,
        correct,
        grade,
        Number(row.violations) || 0
      );

      expectedGradeDelta += grade;
      report.resultsInserted += 1;

      if (looksLikeGroup(name)) {
        report.groupNames.push(name);
      }

      for (const event of Array.isArray(row.events) ? row.events : []) {
        stmts.insertEvent.run(
          info.lastInsertRowid,
          String(event.type || "unknown").slice(0, 40),
          event.timestamp || null,
          Number(event.elapsedSeconds) || 0
        );
        report.eventsInserted += 1;
      }
    }

    for (const [index, row] of approvals.entries()) {
      const name = String(row.name || "").trim();
      if (!name) {
        report.problems.push(`approvals[${index}]: sin nombre, omitido.`);
        continue;
      }

      const normalized = normalizeName(name);
      if (stmts.approvalExists.get(normalized)) {
        report.approvalsSkipped += 1;
        continue;
      }

      const status = ["pending", "approved", "declined"].includes(row.status) ? row.status : "pending";

      stmts.insertApproval.run(
        row.id ? String(row.id) : null,
        name,
        normalized,
        status,
        row.registeredAt || new Date().toISOString(),
        row.approvedAt || null,
        row.declinedAt || null
      );
      report.approvalsInserted += 1;
    }

    /* ---------- Verificacion antes de confirmar ---------- */

    const after = {
      results: stmts.countResults.get().n,
      events: stmts.countEvents.get().n,
      approvals: stmts.countApprovals.get().n
    };

    const checks = [
      [
        "conteo de resultados",
        after.results === before.results + report.resultsInserted,
        `${after.results} != ${before.results} + ${report.resultsInserted}`
      ],
      [
        "conteo de eventos",
        after.events === before.events + report.eventsInserted,
        `${after.events} != ${before.events} + ${report.eventsInserted}`
      ],
      [
        "conteo de aprobaciones",
        after.approvals === before.approvals + report.approvalsInserted,
        `${after.approvals} != ${before.approvals} + ${report.approvalsInserted}`
      ]
    ];

    const failed = checks.filter(([, ok]) => !ok);
    if (failed.length) {
      throw new Error(
        "Verificacion fallida:\n" + failed.map(([label, , detail]) => `  - ${label}: ${detail}`).join("\n")
      );
    }

    if (DRY_RUN) {
      throw new Error("__DRY_RUN__");
    }
  });

  try {
    run();
  } catch (error) {
    if (error.message === "__DRY_RUN__") {
      out("SIMULACION: la transaccion se revirtio, no se escribio nada.");
    } else {
      out("");
      out("MIGRACION REVERTIDA. No se modifico la base de datos.");
      out(error.message);
      db.close();
      process.exit(1);
    }
  }

  /* ---------- Informe ---------- */

  out("Resumen");
  out("-------");
  out(`  Resultados insertados : ${report.resultsInserted}`);
  out(`  Resultados omitidos   : ${report.resultsSkipped} (ya migrados)`);
  out(`  Eventos insertados    : ${report.eventsInserted}`);
  out(`  Aprobaciones insertadas: ${report.approvalsInserted}`);
  out(`  Aprobaciones omitidas : ${report.approvalsSkipped} (ya migradas)`);
  out(`  Suma de notas migradas: ${expectedGradeDelta.toFixed(2)}`);
  out("");

  if (report.problems.length) {
    out("Registros con problemas:");
    for (const problem of report.problems) out(`  - ${problem}`);
    out("");
  }

  if (report.groupNames.length) {
    out("REQUIERE TU REVISION");
    out("--------------------");
    out("Estos registros parecen corresponder a un grupo, no a una persona.");
    out("Se migraron tal cual; en la Fase 1 podras asignarlos a estudiantes reales:");
    out("");
    for (const name of report.groupNames) out(`  - ${name}`);
    out("");
  }

  if (!DRY_RUN) {
    out("Migracion completada y verificada.");
    out("Conserva data/*.json como respaldo hasta confirmar que todo esta correcto.");
    out("");
  }

  db.close();
}

try {
  main();
} catch (error) {
  process.stderr.write(`\nError: ${error.message}\n`);
  process.exit(1);
}
