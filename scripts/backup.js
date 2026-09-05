#!/usr/bin/env node
"use strict";

/**
 * Copia de respaldo de la plataforma.
 *
 * POR QUE NO BASTA COPIAR EL ARCHIVO. La base corre en modo WAL: parte de los
 * datos recientes vive en `app.db-wal` y no en `app.db`. Un `cp` con el
 * servidor encendido produce una copia que parece valida y esta incompleta —el
 * peor tipo de respaldo, porque solo se descubre el dia que hace falta—.
 *
 * `VACUUM INTO` hace una copia consistente SIN detener el servidor. Ademas
 * compacta, asi que el respaldo ocupa menos que el original.
 *
 * QUE SE RESPALDA:
 *   storage/app.db       notas, cuentas, respuestas, auditoria
 *   storage/uploads/     fotos de los procedimientos a mano
 *
 * Los dos hacen falta: la base sin los adjuntos deja las notas hibridas sin la
 * evidencia que las sostiene ante una reclamacion.
 *
 *   node scripts/backup.js [destino]      crea un respaldo
 *   node scripts/backup.js --verify ruta  comprueba uno existente
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Database = require("better-sqlite3");
const { load } = require("../src/config/env");

function humano(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Copia recursiva de los adjuntos. */
function copiarDirectorio(origen, destino) {
  if (!fs.existsSync(origen)) return { archivos: 0, bytes: 0 };

  fs.mkdirSync(destino, { recursive: true });
  let archivos = 0;
  let bytes = 0;

  for (const entrada of fs.readdirSync(origen, { withFileTypes: true })) {
    const desde = path.join(origen, entrada.name);
    const hasta = path.join(destino, entrada.name);

    if (entrada.isDirectory()) {
      const sub = copiarDirectorio(desde, hasta);
      archivos += sub.archivos;
      bytes += sub.bytes;
    } else {
      fs.copyFileSync(desde, hasta);
      archivos += 1;
      bytes += fs.statSync(hasta).size;
    }
  }

  return { archivos, bytes };
}

/**
 * Comprueba que un respaldo sirve.
 *
 * Un respaldo que nunca se ha verificado no es un respaldo: es un archivo. Esta
 * comprobacion abre la copia, valida su integridad y cuenta las filas que
 * importan, que es lo minimo para saber que se podria restaurar.
 */
function verificar(ruta) {
  if (!fs.existsSync(ruta)) {
    console.error(`No existe: ${ruta}`);
    process.exit(1);
  }

  const db = new Database(ruta, { readonly: true });

  try {
    const integridad = db.pragma("integrity_check")[0].integrity_check;
    if (integridad !== "ok") {
      console.error(`  integridad: ${integridad}`);
      process.exit(1);
    }

    console.log(`\n  Respaldo: ${ruta}`);
    console.log(`  Tamano:   ${humano(fs.statSync(ruta).size)}`);
    console.log(`  Integridad: ok\n`);

    const tablas = ["users", "courses", "assessments", "attempts", "manual_gradings", "audit_log"];
    for (const tabla of tablas) {
      try {
        const n = db.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).get().n;
        console.log(`    ${tabla.padEnd(18)}${String(n).padStart(7)} filas`);
      } catch {
        console.log(`    ${tabla.padEnd(18)}      — (no existe)`);
      }
    }

    console.log("\n  El respaldo se abre y esta integro.");
    console.log("  Restaurar: detener el servidor, sustituir storage/app.db por este archivo,");
    console.log("  borrar app.db-wal y app.db-shm, y devolver los adjuntos a storage/uploads/.\n");
  } finally {
    db.close();
  }
}

function respaldar(destinoArg) {
  const config = load();

  if (!fs.existsSync(config.dbPath)) {
    console.error(`No hay base de datos en ${config.dbPath}`);
    process.exit(1);
  }

  const sello = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const raiz = destinoArg || path.join(config.rootDir, "backups", sello);
  fs.mkdirSync(raiz, { recursive: true });

  const destinoDb = path.join(raiz, "app.db");

  console.log(`\n  Respaldando en ${raiz}\n`);

  // VACUUM INTO: copia consistente con el servidor encendido.
  const db = new Database(config.dbPath, { readonly: true });
  const inicio = Date.now();
  try {
    db.prepare("VACUUM INTO ?").run(destinoDb);
  } finally {
    db.close();
  }

  const tamano = fs.statSync(destinoDb).size;
  console.log(`    base de datos   ${humano(tamano).padStart(10)}  (${Date.now() - inicio} ms)`);

  const adjuntos = copiarDirectorio(config.uploadDir, path.join(raiz, "uploads"));
  console.log(
    `    adjuntos        ${humano(adjuntos.bytes).padStart(10)}  (${adjuntos.archivos} archivo(s))`
  );

  // Huella de la copia: permite detectar despues si el respaldo se altero.
  const sha = crypto.createHash("sha256").update(fs.readFileSync(destinoDb)).digest("hex");
  fs.writeFileSync(
    path.join(raiz, "MANIFIESTO.txt"),
    [
      `Respaldo de la plataforma docente`,
      `Fecha:     ${new Date().toISOString()}`,
      `Origen:    ${config.dbPath}`,
      `Tamano:    ${tamano} bytes`,
      `SHA-256:   ${sha}`,
      `Adjuntos:  ${adjuntos.archivos} archivo(s), ${adjuntos.bytes} bytes`,
      ``,
      `Verificar:  node scripts/backup.js --verify "${destinoDb}"`,
      ``,
      `Restaurar:`,
      `  1. Detener el servidor.`,
      `  2. Copiar app.db sobre storage/app.db`,
      `  3. Borrar storage/app.db-wal y storage/app.db-shm si existen.`,
      `  4. Copiar uploads/ sobre storage/uploads/`,
      `  5. Arrancar y comprobar que el panel abre y las notas estan.`,
      ``
    ].join("\n")
  );

  console.log(`\n  Listo. Verificalo antes de confiar en el:\n`);
  console.log(`    node scripts/backup.js --verify "${destinoDb}"\n`);
}

const args = process.argv.slice(2);

if (args[0] === "--verify") {
  if (!args[1]) {
    console.error("Uso: node scripts/backup.js --verify <ruta al app.db del respaldo>");
    process.exit(1);
  }
  verificar(args[1]);
} else {
  respaldar(args[0]);
}
