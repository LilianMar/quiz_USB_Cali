"use strict";

/**
 * Importa notas de una actividad hecha FUERA de la plataforma desde un .xlsx.
 *
 * Uso:
 *   node scripts/import-notas-xlsx.js <archivo.xlsx> --curso <id> [--aplicar]
 *
 * Sin `--aplicar` no escribe nada: muestra el cruce de nombres y para. Esa es la
 * conducta por defecto a proposito —importar notas es una escritura masiva sobre
 * calificaciones reales, y una columna desplazada asigna las notas cruzadas. El
 * error se descubriria por el reclamo de un estudiante, no por una excepcion.
 *
 * QUE HACE CON QUIEN NO CRUZA
 *
 * Nada se descarta. Las filas sin dueno van a `pending_external_grades` y se
 * aplican solas cuando esa persona se registre (ver `resolverPendientes`).
 *
 * LEE EL .xlsx SIN DEPENDENCIAS
 *
 * Un .xlsx es un ZIP con XML dentro. Se lee con `zlib`, que ya viene con Node,
 * en vez de anadir una libreria de hojas de calculo para un formato del que solo
 * hace falta el texto de las celdas.
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const { latexify } = require("../src/lib/mathText");

/* ---------------- Lectura del .xlsx ---------------- */

/** Extrae las entradas de un ZIP. Solo lo necesario para un .xlsx. */
function unzip(buffer) {
  const files = {};
  // Se recorre el directorio central, que es donde el ZIP dice que hay dentro.
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("No parece un archivo .xlsx (falta el fin del ZIP).");

  let offset = buffer.readUInt32LE(end + 16);
  const count = buffer.readUInt16LE(end + 10);

  for (let i = 0; i < count; i += 1) {
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLen);

    const method = buffer.readUInt16LE(localOffset + 8);
    const size = buffer.readUInt32LE(localOffset + 18);
    const lNameLen = buffer.readUInt16LE(localOffset + 26);
    const lExtraLen = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const raw = buffer.subarray(start, start + size);

    files[name] = method === 0 ? raw : zlib.inflateRawSync(raw);
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const unescapeXml = (s) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, "&");

/** Devuelve la primera hoja como matriz de filas, cada fila { A: "...", B: "..." }. */
function readSheet(buffer) {
  const files = unzip(buffer);

  const sharedXml = files["xl/sharedStrings.xml"]?.toString("utf8") || "";
  const shared = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unescapeXml(t[1])).join("")
  );

  const sheetXml = files["xl/worksheets/sheet1.xml"].toString("utf8");
  const rows = [];

  for (const rowMatch of sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = {};
    for (const c of rowMatch[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g)) {
      const [, col, attrs, body] = c;
      const isShared = /t="s"/.test(attrs);
      const isInline = /t="inlineStr"/.test(attrs);
      let value = "";
      if (isInline) {
        value = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unescapeXml(t[1])).join("");
      } else {
        const v = body.match(/<v>([\s\S]*?)<\/v>/);
        if (v) value = isShared ? shared[Number(v[1])] : unescapeXml(v[1]);
      }
      cells[col] = value;
    }
    rows.push(cells);
  }
  return rows;
}

/* ---------------- Cruce de nombres ---------------- */

/** Minusculas, sin tildes y sin espacios repetidos. */
function norm(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Cruza un nombre del archivo contra la lista de estudiantes.
 *
 * Tres intentos, de mas a menos estricto. Devuelve null ante la ambiguedad: dos
 * candidatos significa que el sistema no puede decidir, y adivinar aqui es
 * ponerle a alguien la nota de otro.
 */
function matchStudent(name, students) {
  const n = norm(name);

  const exact = students.filter((s) => norm(s.full_name) === n);
  if (exact.length === 1) return { user: exact[0], how: "exacto" };

  const tokens = new Set(n.split(" "));
  const sameSet = students.filter((s) => {
    const t = new Set(norm(s.full_name).split(" "));
    return t.size === tokens.size && [...t].every((x) => tokens.has(x));
  });
  if (sameSet.length === 1) return { user: sameSet[0], how: "mismo conjunto" };

  // El nombre de la plataforma es un subconjunto del del archivo ("Diego Granja"
  // frente a "Diego Armando Granja Rodriguez"). Se exige al menos dos palabras
  // en comun para que un nombre de pila suelto no arrastre coincidencias.
  const subset = students.filter((s) => {
    const t = norm(s.full_name).split(" ");
    return t.length >= 2 && t.every((x) => tokens.has(x));
  });
  if (subset.length === 1) return { user: subset[0], how: "subconjunto" };

  return null;
}

module.exports = { readSheet, matchStudent, norm, latexify };

/* ---------------- Ejecucion ---------------- */

if (require.main === module) {
  const Database = require("better-sqlite3");

  const args = process.argv.slice(2);
  const arg = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);

  const file = args[0];
  const dbPath = arg("--db") || process.env.DB_PATH || "/data/app.db";
  const assessmentId = Number(arg("--evaluacion"));
  const apply = args.includes("--aplicar");
  const publish = args.includes("--publicar");

  if (!file || !assessmentId) {
    process.stderr.write(
      [
        "Uso: node scripts/import-notas-xlsx.js <archivo.xlsx> --evaluacion <id> [opciones]",
        "",
        "  --aplicar     escribe en la base (sin esto solo simula)",
        "  --publicar    ademas publica las notas para los estudiantes",
        "  --db <ruta>   base de datos (por defecto /data/app.db)",
        ""
      ].join("\n")
    );
    process.exit(1);
  }

  const rows = readSheet(fs.readFileSync(path.resolve(file)));

  // La cabecera no siempre esta en la primera fila: el archivo puede traer
  // titulo y subtitulo encima. Se busca la fila que contiene "Nombre".
  const headerIdx = rows.findIndex((r) =>
    Object.values(r).some((v) => norm(v) === "nombre")
  );
  if (headerIdx < 0) throw new Error('No se encontro una columna "Nombre" en la hoja.');

  const header = rows[headerIdx];
  const colFor = (...aliases) => {
    for (const [col, val] of Object.entries(header)) {
      const v = norm(val);
      if (aliases.some((a) => v.includes(a))) return col;
    }
    return null;
  };

  const colName = colFor("nombre");
  const colGrade = colFor("nota final", "nota");
  // "Retroalimnetacion" viene mal escrito en el archivo original: se aceptan
  // ambas grafias en vez de exigir que se corrija la hoja.
  const colFeedback = colFor("retroalimentacion", "retroalimnetacion", "observacion");

  const db = new Database(dbPath);
  const assessment = db
    .prepare("SELECT a.*, c.name AS course_name FROM assessments a JOIN courses c ON c.id=a.course_id WHERE a.id=?")
    .get(assessmentId);
  if (!assessment) throw new Error(`No existe la evaluacion #${assessmentId}.`);

  const students = db
    .prepare(
      `SELECT DISTINCT u.id, u.full_name, u.email
         FROM users u
         JOIN enrollments e ON e.student_id = u.id AND e.status = 'active'
         JOIN course_groups g ON g.id = e.course_group_id
        WHERE g.course_id = ? AND u.role = 'student'`
    )
    .all(assessment.course_id);

  const upsertGrade = db.prepare(
    `INSERT INTO manual_gradings
       (assessment_id, student_id, attempt_id, status, final_grade, feedback,
        graded_by, graded_at, published_at)
     VALUES (@a, @s, NULL, 'returned', @g, @f, @by, datetime('now'), @pub)
     ON CONFLICT(assessment_id, student_id) DO UPDATE SET
       final_grade  = excluded.final_grade,
       feedback     = excluded.feedback,
       status       = 'returned',
       graded_at    = datetime('now'),
       published_at = excluded.published_at,
       updated_at   = datetime('now')`
  );

  const upsertPending = db.prepare(
    `INSERT INTO pending_external_grades
       (assessment_id, source_name, final_grade, feedback, raw_json)
     VALUES (@a, @n, @g, @f, @raw)
     ON CONFLICT(assessment_id, source_name) DO UPDATE SET
       final_grade = excluded.final_grade,
       feedback    = excluded.feedback,
       raw_json    = excluded.raw_json`
  );

  const matched = [];
  const pending = [];
  const ignored = [];

  for (const row of rows.slice(headerIdx + 1)) {
    const name = (row[colName] || "").trim();
    if (!name) continue;
    // Filas de resumen al pie de la hoja: no son estudiantes.
    if (/^(promedio|total|media)\b/i.test(norm(name))) {
      ignored.push(name);
      continue;
    }

    const grade = colGrade ? Number(row[colGrade]) : null;
    const feedback = latexify(colFeedback ? row[colFeedback] || "" : "");
    const hit = matchStudent(name, students);

    if (hit) matched.push({ name, user: hit.user, how: hit.how, grade, feedback });
    else pending.push({ name, grade, feedback, raw: row });
  }

  /* ---------------- Informe ---------------- */

  const round2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);

  process.stdout.write(`\nEvaluacion  #${assessment.id} · ${assessment.title} · ${assessment.course_name}\n`);
  process.stdout.write(`Columnas    nombre=${colName} nota=${colGrade} retro=${colFeedback}\n`);
  process.stdout.write(`Modo        ${apply ? "APLICAR" : "SIMULACION (no escribe)"}${publish ? " + PUBLICAR" : ""}\n\n`);

  process.stdout.write(`Cruzan (${matched.length}):\n`);
  for (const m of matched) {
    const nota = round2(m.grade);
    process.stdout.write(
      `  ${String(nota).padStart(5)}  ${m.name.padEnd(34)} -> ${m.user.full_name.padEnd(30)} [${m.how}]\n`
    );
  }

  if (pending.length) {
    process.stdout.write(`\nSin registrar en la plataforma (${pending.length}) — quedan PENDIENTES:\n`);
    for (const p of pending) {
      process.stdout.write(`  ${String(round2(p.grade)).padStart(5)}  ${p.name}\n`);
    }
  }
  if (ignored.length) process.stdout.write(`\nFilas de resumen ignoradas: ${ignored.join(", ")}\n`);

  if (!apply) {
    process.stdout.write("\nNada se escribio. Repite con --aplicar cuando el cruce sea correcto.\n");
    db.close();
    process.exit(0);
  }

  const run = db.transaction(() => {
    for (const m of matched) {
      upsertGrade.run({
        a: assessmentId,
        s: m.user.id,
        g: round2(m.grade),
        f: m.feedback || null,
        by: assessment.created_by || null,
        pub: publish ? new Date().toISOString().replace("T", " ").slice(0, 19) : null
      });
    }
    for (const p of pending) {
      upsertPending.run({
        a: assessmentId,
        n: p.name,
        g: round2(p.grade),
        f: p.feedback || null,
        raw: JSON.stringify(p.raw)
      });
    }
  });
  run();

  process.stdout.write(`\nEscrito: ${matched.length} notas, ${pending.length} pendientes.\n`);
  process.stdout.write(
    publish
      ? "Publicadas: los estudiantes ya las ven en Resultados.\n"
      : "SIN publicar. Revisa y luego usa --publicar.\n"
  );
  db.close();
}
