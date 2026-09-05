"use strict";

/**
 * Arranque de la aplicacion para pruebas, sobre una base SQLite en memoria.
 * Cada prueba obtiene una instancia limpia y aislada.
 */

const path = require("path");
const fs = require("fs");
const os = require("os");
const { openDatabase } = require("../../src/db/connection");
const { up } = require("../../src/db/migrate");
const { buildApp } = require("../../src/app");
const { createLogger } = require("../../src/lib/logger");
const { createUserRepo } = require("../../src/repositories/user.repo");
const { createCourseRepo } = require("../../src/repositories/course.repo");
const { createEnrollmentRepo } = require("../../src/repositories/enrollment.repo");
const { hashPassword, readableCode } = require("../../src/lib/crypto");
const { ROLES } = require("../../src/config/constants");

const TEST_CONFIG = Object.freeze({
  NODE_ENV: "test",
  isProduction: false,
  isTest: true,
  PORT: 0,
  APP_URL: "http://localhost",
  // Los deriva env.js a partir de APP_URL; aqui se declaran explicitos porque
  // TEST_CONFIG no pasa por env.load(). Ver tests/integration/base-path.test.js
  // para el montaje bajo un prefijo.
  basePath: "",
  appOrigin: "http://localhost",
  SESSION_SECRET: "secreto-de-prueba-suficientemente-largo-1234567890",
  APP_SALT: "sal-de-prueba-12345678",
  LOG_LEVEL: "silent",
  TRUST_PROXY: 0,
  SESSION_HOURS: 8,
  MAX_UPLOAD_MB: 10,
  cookieSecure: false,
  rootDir: path.resolve(__dirname, "..", ".."),
  dbPath: ":memory:",
  // Se sustituye por un directorio temporal en cada createTestApp(): sin eso,
  // las pruebas dejarian archivos en el almacen real de procedimientos.
  uploadDir: path.resolve(__dirname, "..", "..", "storage", "uploads")
});

const ADMIN = Object.freeze({
  email: "docente@prueba.edu.co",
  password: "clave-de-prueba-muy-larga",
  fullName: "Docente de Prueba"
});

/** Segunda docente, para las pruebas de aislamiento entre cursos. */
const OTHER_TEACHER = Object.freeze({
  email: "otra.docente@prueba.edu.co",
  password: "otra-clave-de-prueba-larga",
  fullName: "Otra Docente"
});

const STUDENT_PASSWORD = "clave-estudiante-larga";

async function createTestApp({ withAdmin = true, basePath = "" } = {}) {
  const db = openDatabase(":memory:");
  up(db);

  // Un directorio de subidas propio por app de prueba. Con los archivos de
  // varias suites en paralelo compartiendo carpeta, borrar al terminar una
  // borraria los de otra.
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "quiz-uploads-"));
  // basePath se pasa como en produccion: dentro de APP_URL, y derivado de ahi.
  const config = {
    ...TEST_CONFIG,
    uploadDir,
    basePath,
    APP_URL: `${TEST_CONFIG.appOrigin}${basePath}`
  };

  const userRepo = createUserRepo(db);
  const courseRepo = createCourseRepo(db);
  const enrollmentRepo = createEnrollmentRepo(db);

  if (withAdmin) {
    userRepo.create({
      email: ADMIN.email,
      passwordHash: await hashPassword(ADMIN.password),
      fullName: ADMIN.fullName,
      role: ROLES.ADMIN
    });
  }

  const logger = createLogger(TEST_CONFIG);
  const built = buildApp({ config, db, logger });

  /* ---------- Utilidades para armar escenarios ---------- */

  async function createTeacher({ email, password, fullName }) {
    return userRepo.create({
      email,
      passwordHash: await hashPassword(password),
      fullName,
      role: ROLES.TEACHER
    });
  }

  async function createStudent({ email, fullName, password = STUDENT_PASSWORD }) {
    return userRepo.create({
      email,
      passwordHash: await hashPassword(password),
      fullName,
      role: ROLES.STUDENT
    });
  }

  function createTerm({ code = "2026-2", name = "Segundo semestre 2026" } = {}) {
    return (
      courseRepo.findTermByCode(code) ||
      courseRepo.createTerm({ code, name, startsOn: "2026-08-01", endsOn: "2026-11-30" })
    );
  }

  /** Crea materia + grupo en un paso. Es el escenario base de casi toda prueba. */
  function createCourseWithGroup({
    teacherId,
    code = "MAT-101",
    name = "Matematicas Fundamentales",
    groupName = "Grupo 1",
    termCode = "2026-2"
  }) {
    const term = createTerm({ code: termCode, name: `Periodo ${termCode}` });
    const course = courseRepo.createCourse({ termId: term.id, teacherId, code, name });
    const group = courseRepo.createGroup({
      courseId: course.id,
      name: groupName,
      enrollCode: readableCode(8)
    });
    return { term, course, group };
  }

  function enroll(groupId, studentId) {
    return enrollmentRepo.enroll(groupId, studentId);
  }

  return {
    ...built,
    db,
    config,
    uploadDir,
    repos: { userRepo, courseRepo, enrollmentRepo, ...built.repos },
    factory: { createTeacher, createStudent, createTerm, createCourseWithGroup, enroll },
    close() {
      built.sessionStore.stop();
      db.close();
      // Los adjuntos de prueba se borran con la app: son fotos falsas, pero el
      // habito de limpiar lo que se escribe evita descubrir un dia que
      // storage/uploads tiene miles de archivos de pruebas viejas.
      fs.rmSync(uploadDir, { recursive: true, force: true });
    }
  };
}

module.exports = { createTestApp, TEST_CONFIG, ADMIN, OTHER_TEACHER, STUDENT_PASSWORD };
