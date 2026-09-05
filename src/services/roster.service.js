"use strict";

const { hashPassword, readableCode, randomToken } = require("../lib/crypto");
const { badRequest, conflict } = require("../lib/httpError");
const { ROLES } = require("../config/constants");

/**
 * Gestion de la lista de estudiantes de un grupo.
 *
 * Incluye la importacion por CSV, prevista en el plan como respaldo para cuando
 * el registro autonomo con codigo no sea viable (correo institucional que
 * bloquea, estudiantes sin acceso, matriculas tardias).
 */

/**
 * Analizador de CSV suficiente para este caso: comillas dobles, separador
 * configurable y BOM. No se usa una libreria porque el formato de entrada lo
 * define la docente y el alcance esta acotado.
 */
function parseCsv(text, { separator = null } = {}) {
  const clean = text.replace(/^﻿/, "").replace(/\r\n/g, "\n").trim();
  if (!clean) return [];

  // Deteccion del separador: se elige el que mas aparece en la cabecera.
  const headerLine = clean.split("\n")[0];
  const sep =
    separator ||
    [";", ",", "\t"]
      .map((s) => ({ s, n: headerLine.split(s).length }))
      .sort((a, b) => b.n - a.n)[0].s;

  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const char = clean[i];

    if (inQuotes) {
      if (char === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') inQuotes = true;
    else if (char === sep) {
      row.push(field.trim());
      field = "";
    } else if (char === "\n") {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  row.push(field.trim());
  rows.push(row);

  return rows.filter((r) => r.some((cell) => cell !== ""));
}

const HEADER_ALIASES = {
  email: ["email", "correo", "correo electronico", "correo electrónico", "e-mail", "mail"],
  fullName: ["nombre", "nombre completo", "full name", "nombres", "estudiante"],
  documentId: ["documento", "cedula", "cédula", "codigo", "código", "identificacion", "identificación", "id"]
};

function mapHeaders(headerRow) {
  const normalized = headerRow.map((h) =>
    h
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .trim()
  );

  const index = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const normalizedAliases = aliases.map((a) =>
      a.normalize("NFD").replace(/[̀-ͯ]/g, "")
    );
    const position = normalized.findIndex((h) => normalizedAliases.includes(h));
    if (position >= 0) index[field] = position;
  }
  return index;
}

function createRosterService({ userRepo, enrollmentRepo, auditRepo, db }) {
  /**
   * Importa estudiantes a un grupo desde un CSV.
   *
   * Cada estudiante nuevo recibe una contrasena temporal legible que la docente
   * entrega en clase. No se envia nada por correo: no hay SMTP configurado y,
   * en un curso presencial, entregarla en mano verifica mejor la identidad.
   */
  async function importFromCsv({ csvText, groupId, actorId, actorRole, ipHash }) {
    const rows = parseCsv(csvText);
    if (rows.length < 2) {
      throw badRequest("El archivo debe tener una fila de encabezados y al menos un estudiante.");
    }

    const headerIndex = mapHeaders(rows[0]);
    if (headerIndex.fullName === undefined) {
      throw badRequest(
        'No se encontro la columna de nombre. Usa un encabezado como "nombre" o "nombre completo".'
      );
    }

    const report = { created: [], enrolled: [], skipped: [], errors: [] };
    const seenEmails = new Set();

    // Se prepara todo antes de tocar la base: hashear contrasenas es lento y no
    // debe ocurrir dentro de la transaccion.
    const prepared = [];

    for (const [i, row] of rows.slice(1).entries()) {
      const lineNumber = i + 2;
      const fullName = (row[headerIndex.fullName] || "").trim().replace(/\s+/g, " ");
      const rawEmail = headerIndex.email !== undefined ? (row[headerIndex.email] || "").trim() : "";
      const documentId =
        headerIndex.documentId !== undefined ? (row[headerIndex.documentId] || "").trim() : "";

      if (!fullName || fullName.length < 3) {
        report.errors.push(`Linea ${lineNumber}: nombre vacio o demasiado corto.`);
        continue;
      }

      const email = rawEmail.toLowerCase();
      if (!email) {
        report.errors.push(`Linea ${lineNumber}: falta el correo de "${fullName}".`);
        continue;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        report.errors.push(`Linea ${lineNumber}: el correo "${rawEmail}" no es valido.`);
        continue;
      }
      if (seenEmails.has(email)) {
        report.errors.push(`Linea ${lineNumber}: el correo "${email}" esta repetido en el archivo.`);
        continue;
      }
      seenEmails.add(email);

      const existing = userRepo.findByEmail(email);

      if (existing) {
        if (existing.role !== ROLES.STUDENT) {
          report.errors.push(
            `Linea ${lineNumber}: "${email}" pertenece a una cuenta que no es de estudiante.`
          );
          continue;
        }
        prepared.push({ kind: "existing", user: existing, fullName, lineNumber });
        continue;
      }

      const temporaryPassword = `${readableCode(4)}-${readableCode(4)}-${readableCode(4)}`;
      prepared.push({
        kind: "new",
        email,
        fullName,
        documentId: documentId || null,
        temporaryPassword,
        passwordHash: await hashPassword(temporaryPassword),
        lineNumber
      });
    }

    const apply = db.transaction(() => {
      for (const entry of prepared) {
        if (entry.kind === "existing") {
          const current = enrollmentRepo.find(groupId, entry.user.id);
          if (current && current.status === "active") {
            report.skipped.push({ email: entry.user.email, reason: "ya matriculado" });
            continue;
          }
          enrollmentRepo.enroll(groupId, entry.user.id);
          report.enrolled.push({ email: entry.user.email, fullName: entry.user.full_name });
          continue;
        }

        const user = userRepo.create({
          email: entry.email,
          passwordHash: entry.passwordHash,
          fullName: entry.fullName,
          documentId: entry.documentId,
          role: ROLES.STUDENT,
          status: "active"
        });
        enrollmentRepo.enroll(groupId, user.id);

        report.created.push({
          email: user.email,
          fullName: user.full_name,
          // Se devuelve una sola vez, para que la docente la entregue en clase.
          temporaryPassword: entry.temporaryPassword
        });
      }
    });

    apply();

    auditRepo.record({
      actorId,
      actorRole,
      action: "roster.imported",
      entityType: "course_group",
      entityId: groupId,
      newValue: {
        created: report.created.length,
        enrolled: report.enrolled.length,
        skipped: report.skipped.length,
        errors: report.errors.length
      },
      ipHash
    });

    return report;
  }

  /** Alta manual de un estudiante en un grupo. */
  async function addStudent({ groupId, email, fullName, documentId, actorId, actorRole, ipHash }) {
    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = userRepo.findByEmail(normalizedEmail);

    if (existing) {
      if (existing.role !== ROLES.STUDENT) {
        throw conflict("Ese correo pertenece a una cuenta que no es de estudiante.");
      }
      const current = enrollmentRepo.find(groupId, existing.id);
      if (current && current.status === "active") {
        throw conflict("El estudiante ya esta matriculado en este grupo.");
      }
      enrollmentRepo.enroll(groupId, existing.id);

      auditRepo.record({
        actorId,
        actorRole,
        action: "enrollment.added_by_teacher",
        entityType: "user",
        entityId: existing.id,
        newValue: { groupId },
        ipHash
      });

      return { user: existing, temporaryPassword: null, created: false };
    }

    const temporaryPassword = `${readableCode(4)}-${readableCode(4)}-${readableCode(4)}`;
    const passwordHash = await hashPassword(temporaryPassword);

    const create = db.transaction(() => {
      const user = userRepo.create({
        email: normalizedEmail,
        passwordHash,
        fullName,
        documentId: documentId || null,
        role: ROLES.STUDENT,
        status: "active"
      });
      enrollmentRepo.enroll(groupId, user.id);
      return user;
    });

    const user = create();

    auditRepo.record({
      actorId,
      actorRole,
      action: "user.created_by_teacher",
      entityType: "user",
      entityId: user.id,
      newValue: { email: normalizedEmail, groupId },
      ipHash
    });

    return { user, temporaryPassword, created: true };
  }

  return { importFromCsv, addStudent, parseCsv, mapHeaders };
}

module.exports = { createRosterService, parseCsv, mapHeaders };
