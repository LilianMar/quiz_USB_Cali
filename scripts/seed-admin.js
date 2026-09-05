#!/usr/bin/env node
"use strict";

/**
 * Crea o actualiza la cuenta administradora.
 *
 * Reemplaza el hash de "admin123" que estaba embebido en server.js (hallazgo C3).
 *
 * La contrasena se lee por entrada estandar, nunca por argumento de linea de
 * comandos: un argumento queda en el historial del shell y es visible para
 * cualquier usuario del sistema con `ps`. Esa era la falla del antiguo
 * generate-password-hash.js.
 *
 * Uso:
 *   npm run seed:admin
 *
 * Tambien acepta entrada canalizada (util para aprovisionamiento automatizado):
 *   printf 'correo\nNombre\nclave\nclave\n' | npm run seed:admin
 */

const readline = require("readline");
const { Writable } = require("stream");
const { load } = require("../src/config/env");
const { openDatabase } = require("../src/db/connection");
const { up } = require("../src/db/migrate");
const { createUserRepo } = require("../src/repositories/user.repo");
const { createAuditRepo } = require("../src/repositories/audit.repo");
const { hashPassword } = require("../src/lib/crypto");
const { PASSWORD, ROLES } = require("../src/config/constants");

/** Contrasenas mas usadas. Lista corta pero cubre lo que se elige por defecto. */
const COMMON_PASSWORDS = new Set([
  "contrasena123",
  "password1234",
  "123456789012",
  "qwertyuiop12",
  "admin1234567",
  "administrador",
  "usbcali12345",
  "profesor1234",
  "matematicas1"
]);

/* ------------------------------------------------------------------ */
/* Entrada                                                             */
/* ------------------------------------------------------------------ */

const isInteractive = Boolean(process.stdin.isTTY);

/**
 * En terminal real se usa readline con el eco silenciado para la contrasena.
 * Con entrada canalizada no hay eco que ocultar, asi que se leen las lineas de
 * una vez: intentar silenciar un stream que no es TTY deja stdin colgado.
 */
function createPrompter() {
  if (!isInteractive) {
    const pending = [];
    let resolveReady;
    const ready = new Promise((resolve) => {
      resolveReady = resolve;
    });

    let buffer = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      buffer += chunk;
    });
    process.stdin.on("end", () => {
      pending.push(...buffer.split(/\r?\n/));
      resolveReady();
    });

    return {
      async ask(question) {
        await ready;
        process.stdout.write(question + "\n");
        return (pending.shift() || "").trim();
      },
      close() {}
    };
  }

  const output = new Writable({
    write(chunk, encoding, callback) {
      if (!output.muted) process.stdout.write(chunk, encoding);
      callback();
    }
  });
  output.muted = false;

  const rl = readline.createInterface({ input: process.stdin, output, terminal: true });

  return {
    ask(question, { hidden = false } = {}) {
      return new Promise((resolve) => {
        rl.question(question, (answer) => {
          if (hidden) {
            output.muted = false;
            process.stdout.write("\n");
          }
          resolve(answer.trim());
        });
        // Se silencia despues de que rl.question haya escrito el prompt.
        if (hidden) output.muted = true;
      });
    },
    close() {
      rl.close();
    }
  };
}

/* ------------------------------------------------------------------ */
/* Politica de contrasena                                              */
/* ------------------------------------------------------------------ */

function validatePassword(password) {
  const problems = [];

  if (password.length < PASSWORD.minLength) {
    problems.push(`Debe tener al menos ${PASSWORD.minLength} caracteres (tiene ${password.length}).`);
  }
  if (password.length > PASSWORD.maxLength) {
    problems.push(`No puede superar ${PASSWORD.maxLength} caracteres.`);
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    problems.push("Es una contrasena demasiado predecible.");
  }
  if (/^(.)\1+$/.test(password)) {
    problems.push("No puede ser un solo caracter repetido.");
  }

  return problems;
}

/* ------------------------------------------------------------------ */

async function main() {
  const config = load();
  const db = openDatabase(config.dbPath);
  const prompter = createPrompter();

  const fail = (message) => {
    process.stderr.write(`\n${message}\n`);
    prompter.close();
    db.close();
    process.exit(1);
  };

  up(db);

  const userRepo = createUserRepo(db);
  const auditRepo = createAuditRepo(db);

  process.stdout.write("\nCuenta administradora\n");
  process.stdout.write("=====================\n\n");

  const email = (await prompter.ask("Correo electronico: ")).toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail("Ese correo no es valido.");
  }

  const existing = userRepo.findByEmail(email);
  if (existing && existing.role !== ROLES.ADMIN) {
    fail(`Ya existe una cuenta con ese correo y rol "${existing.role}".`);
  }

  const fullName = existing
    ? existing.full_name
    : (await prompter.ask("Nombre completo: ")) || "Administrador";

  const password = await prompter.ask("Contrasena: ", { hidden: true });
  const problems = validatePassword(password);

  if (problems.length) {
    process.stderr.write("\nLa contrasena no cumple la politica:\n");
    for (const problem of problems) process.stderr.write(`  - ${problem}\n`);
    fail(
      "Sugerencia: una frase larga y facil de recordar es mas segura que una\n" +
        "corta llena de simbolos."
    );
  }

  const confirmation = await prompter.ask("Confirma la contrasena: ", { hidden: true });
  if (confirmation !== password) {
    fail("Las contrasenas no coinciden.");
  }

  const hash = await hashPassword(password);

  if (existing) {
    userRepo.updatePassword(existing.id, hash, "argon2id");
    auditRepo.record({
      actorId: existing.id,
      actorRole: ROLES.ADMIN,
      action: "user.password_reset_cli",
      entityType: "user",
      entityId: existing.id
    });
    process.stdout.write(`\nContrasena actualizada para ${email}.\n\n`);
  } else {
    const user = userRepo.create({
      email,
      passwordHash: hash,
      passwordAlgo: "argon2id",
      fullName,
      role: ROLES.ADMIN
    });
    auditRepo.record({
      actorId: user.id,
      actorRole: ROLES.ADMIN,
      action: "user.created_cli",
      entityType: "user",
      entityId: user.id,
      newValue: { email, role: ROLES.ADMIN }
    });
    process.stdout.write(`\nCuenta administradora creada: ${email}\n\n`);
  }

  prompter.close();
  db.close();
}

main().catch((error) => {
  process.stderr.write(`\nError: ${error.message}\n`);
  process.exit(1);
});
