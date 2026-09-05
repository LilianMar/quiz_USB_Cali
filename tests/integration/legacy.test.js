"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * Historico del quiz anterior: solo lectura y administracion docente.
 *
 * Las tres vias de escritura sin autenticar se retiraron (H-029), asi que aqui
 * los registros se siembran por el repositorio —igual que existen hoy en la
 * base real, importados desde los JSON—. Lo que se prueba es lo que la docente
 * todavia puede hacer con ellos: consultarlos, exportarlos y resolver las
 * aprobaciones que quedaron pendientes.
 *
 * La prueba de escritura concurrente (hallazgo A4) se traslado a
 * concurrency.test.js, sobre el motor de intentos.
 */
describe("integracion: historico del quiz anterior", () => {
  let ctx;
  let admin;

  before(async () => {
    ctx = await createTestApp();
    admin = createClient(ctx.app);
    await admin.login({ email: ADMIN.email, password: ADMIN.password });
  });

  after(() => ctx.close());

  function sembrarResultado(overrides = {}) {
    return ctx.repos.legacyRepo.saveResult({
      submittedAt: new Date().toISOString(),
      studentName: "Estudiante Historico",
      totalQuestions: 15,
      correctAnswers: 12,
      grade: 4,
      violations: 2,
      events: [{ type: "window_blur", occurredAt: new Date().toISOString(), elapsedSeconds: 40 }],
      ...overrides
    });
  }

  /* ================= Consulta ================= */

  describe("consulta de resultados", () => {
    test("devuelve el resultado con sus eventos", async () => {
      sembrarResultado({ studentName: "Karen Sofia Ramos" });

      const results = await admin.get("/api/results");
      const saved = results.body.find((r) => r.name === "Karen Sofia Ramos");

      assert.ok(saved, "el resultado sembrado debe aparecer");
      assert.equal(saved.violations, 2);
      assert.equal(saved.grade, 4);
      assert.equal(saved.events.length, 1);
      assert.equal(saved.events[0].type, "window_blur");
    });

    test("la nota historica se conserva tal cual se importo", async () => {
      // No se recalcula: es el dato que existia, con sus limitaciones. La nota
      // la reportaba el navegador (hallazgo C2) y por eso el motor nuevo la
      // reemplazo; reescribirla ahora seria inventar historia.
      sembrarResultado({ studentName: "Nota Rara", correctAnswers: 3, grade: 4.9 });

      const results = await admin.get("/api/results");
      const saved = results.body.find((r) => r.name === "Nota Rara");
      assert.equal(saved.grade, 4.9);
    });
  });

  /* ================= Aprobaciones pendientes ================= */

  describe("aprobaciones que quedaron abiertas", () => {
    test("la docente puede aprobar una pendiente", async () => {
      const { approval } = ctx.repos.legacyRepo.registerArrival({
        studentName: "Pendiente Historico"
      });

      const approved = await admin.post("/api/approve-student", { id: approval.id });
      assert.equal(approved.status, 200);
      assert.equal(approved.body.student.status, "approved");
    });

    test("puede rechazar una pendiente", async () => {
      const { approval } = ctx.repos.legacyRepo.registerArrival({
        studentName: "Rechazado Historico"
      });

      const declined = await admin.post("/api/decline-student", { id: approval.id });
      assert.equal(declined.status, 200);
      assert.equal(declined.body.student.status, "declined");
    });

    test("aprobar un id inexistente devuelve 404", async () => {
      const response = await admin.post("/api/approve-student", { id: 999999 });
      assert.equal(response.status, 404);
    });

    test("aprobar dos veces devuelve 400", async () => {
      const { approval } = ctx.repos.legacyRepo.registerArrival({
        studentName: "Doble Aprobacion"
      });

      await admin.post("/api/approve-student", { id: approval.id });
      const again = await admin.post("/api/approve-student", { id: approval.id });
      assert.equal(again.status, 400);
    });

    test("la lista de pendientes sigue disponible", async () => {
      const response = await admin.get("/api/pending-students");
      assert.equal(response.status, 200);
      assert.ok(Array.isArray(response.body));
    });
  });

  /* ================= Exportacion ================= */

  describe("exportacion CSV", () => {
    test("devuelve CSV con la cabecera correcta", async () => {
      const response = await admin.get("/api/results.csv");

      assert.equal(response.status, 200);
      assert.match(response.headers["content-type"], /text\/csv/);
      assert.match(response.headers["content-disposition"], /attachment/);
      assert.equal(response.headers["x-content-type-options"], "nosniff");
      assert.ok(response.text.includes("fecha,nombre,correctas,total,nota_sobre_5,cambios_de_foco"));
    });
  });

  /* ================= Auditoria (hallazgo M2) ================= */

  describe("auditoria (hallazgo M2)", () => {
    test("el inicio de sesion queda registrado", async () => {
      const rows = ctx.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'auth.login'").get();
      assert.ok(rows.n > 0);
    });

    test("los intentos fallidos quedan registrados", async () => {
      const fresh = await createTestApp();
      try {
        const client = createClient(fresh.app);
        await client.login({ email: ADMIN.email, password: "clave-incorrecta-larga" });

        const rows = fresh.db
          .prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'auth.login_failed'")
          .get();
        assert.ok(rows.n > 0);
      } finally {
        fresh.close();
      }
    });

    test("aprobar a un estudiante registra el valor anterior y el nuevo", async () => {
      const { approval } = ctx.repos.legacyRepo.registerArrival({
        studentName: "Auditado Auditado"
      });

      await admin.post("/api/approve-student", { id: approval.id });

      const entry = ctx.db
        .prepare(
          "SELECT * FROM audit_log WHERE entity_type = 'legacy_approval' AND entity_id = ? AND action = 'legacy.student_approved'"
        )
        .get(approval.id);

      assert.ok(entry, "debe existir la entrada de auditoria");
      assert.equal(JSON.parse(entry.old_value).status, "pending");
      assert.equal(JSON.parse(entry.new_value).status, "approved");
      assert.ok(entry.actor_id, "debe quedar quien lo hizo");
      assert.ok(entry.ip_hash, "la IP se guarda hasheada");
    });

    test("la exportacion tambien queda auditada", async () => {
      await admin.get("/api/results.csv");

      const rows = ctx.db
        .prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'legacy.results_exported'")
        .get();
      assert.ok(rows.n > 0, "sacar datos personales del sistema debe dejar rastro");
    });

    test("la IP nunca se guarda en claro", async () => {
      const rows = ctx.db.prepare("SELECT ip_hash FROM audit_log WHERE ip_hash IS NOT NULL").all();
      assert.ok(rows.length > 0);
      for (const row of rows) {
        assert.ok(!/^\d+\.\d+\.\d+\.\d+$/.test(row.ip_hash), "no debe parecer una IP");
        assert.ok(!row.ip_hash.includes("127.0.0.1"));
      }
    });
  });
});
