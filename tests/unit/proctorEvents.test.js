"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { interpretEvents, summarize, toMillis } = require("../../src/lib/proctorEvents");

/**
 * Estas pruebas existen por un fallo concreto: el parseo de fechas anadia una
 * segunda "Z" a las marcas que ya la traian, la fecha salia NaN, y la
 * correlacion dejaba de encontrar nada. El efecto no era un error visible sino
 * algo peor: TODOS los `window_blur` se marcaban como posible pantalla dividida
 * con severidad de alerta.
 *
 * Un fallo silencioso que produce acusaciones falsas sobre estudiantes reales
 * merece quedar cubierto.
 */

test("toMillis acepta los dos formatos de fecha que conviven", () => {
  // El que escribe SQLite: sin zona, es UTC.
  assert.equal(toMillis("2026-09-07 13:45:09"), Date.parse("2026-09-07T13:45:09Z"));
  // El que manda el cliente: ISO con Z.
  assert.equal(toMillis("2026-09-07T13:45:09.734Z"), Date.parse("2026-09-07T13:45:09.734Z"));
  assert.ok(Number.isNaN(toMillis(null)));
});

test("un blur con ocultacion asociada NO se marca como pantalla dividida", () => {
  // Cambio de aplicacion corriente: blur y hidden a 205 ms.
  const [blur] = interpretEvents([
    { type: "window_blur", occurredAt: "2026-09-07T13:45:09.734Z" },
    { type: "visibility_hidden", occurredAt: "2026-09-07T13:45:09.939Z" }
  ]);

  assert.equal(blur.severity, "warning");
  assert.equal(blur.note, null);
  assert.ok(!/dividida/i.test(blur.causes[0]));
});

test("el orden entre blur y hidden no importa", () => {
  // En algunas plataformas `visibilitychange` llega antes que `blur`.
  const events = interpretEvents([
    { type: "visibility_hidden", occurredAt: "2026-09-07T13:45:09.100Z" },
    { type: "window_blur", occurredAt: "2026-09-07T13:45:09.300Z" }
  ]);
  const blur = events.find((e) => e.type === "window_blur");

  assert.equal(blur.severity, "warning", "un hidden previo tambien cuenta como asociado");
});

test("un blur huerfano SI se marca como posible pantalla dividida", () => {
  // Perdio el foco y la pagina nunca se oculto: la firma de la division.
  const [blur] = interpretEvents([
    { type: "window_blur", occurredAt: "2026-09-07T13:45:09.734Z" },
    { type: "visibility_hidden", occurredAt: "2026-09-07T13:47:00.000Z" } // 2 min despues
  ]);

  assert.equal(blur.severity, "alert");
  assert.match(blur.causes[0], /dividida/i);
  assert.ok(blur.note);
});

test("sin fecha utilizable no se afirma nada", () => {
  const [blur] = interpretEvents([{ type: "window_blur", occurredAt: null }]);
  assert.equal(blur.severity, "warning", "no se acusa por falta de datos");
});

test("la duracion reordena las causas de una ausencia", () => {
  const corta = interpretEvents([
    { type: "visibility_hidden", occurredAt: "2026-09-07T13:45:09Z", durationMs: 2000 }
  ])[0];
  assert.match(corta.causes[0], /notificac/i, "2 s: primero una notificacion");

  const larga = interpretEvents([
    { type: "visibility_hidden", occurredAt: "2026-09-07T13:45:09Z", durationMs: 300000 }
  ])[0];
  assert.match(larga.causes[0], /reposo/i, "5 min: primero el reposo del dispositivo");
});

test("cada evento trae varias causas, nunca un veredicto unico", () => {
  const events = interpretEvents([
    { type: "visibility_hidden", occurredAt: "2026-09-07T13:45:09Z" },
    { type: "fullscreen_exit", occurredAt: "2026-09-07T13:46:00Z" }
  ]);
  for (const e of events) {
    assert.ok(e.causes.length >= 2, `${e.type} deberia ofrecer alternativas`);
  }
});

test("la pantalla dividida confirmada es alerta; volver es informativo", () => {
  const [freeze, back] = interpretEvents([
    { type: "split_screen_freeze", occurredAt: "2026-09-07T13:45:09Z" },
    { type: "visibility_visible", occurredAt: "2026-09-07T13:45:20Z", durationMs: 11000 }
  ]);
  assert.equal(freeze.severity, "alert");
  assert.equal(back.severity, "info");
});

test("una senal desconocida no rompe la interpretacion", () => {
  const [e] = interpretEvents([{ type: "senal_futura", occurredAt: "2026-09-07T13:45:09Z" }]);
  assert.equal(e.severity, "info");
  assert.ok(e.causes.length >= 1);
});

test("el resumen agrupa y se queda con la severidad mas alta", () => {
  const resumen = summarize(
    interpretEvents([
      { type: "window_blur", occurredAt: "2026-09-07T13:45:09Z" }, // huerfano -> alerta
      { type: "window_blur", occurredAt: "2026-09-07T13:50:00Z" },
      { type: "visibility_visible", occurredAt: "2026-09-07T13:51:00Z" }
    ])
  );

  const blur = resumen.find((r) => /foco/i.test(r.label));
  assert.equal(blur.count, 2);
  assert.equal(blur.severity, "alert");
});
