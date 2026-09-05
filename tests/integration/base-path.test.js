"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * La aplicacion montada bajo un prefijo.
 *
 * En https://lidis.usbcali.edu.co/quiz/ la plataforma comparte dominio con
 * otras aplicaciones. Cualquier direccion que salga sin el prefijo —una
 * redireccion, una hoja de estilo, la cookie de sesion— no cae en un 404
 * inofensivo: cae en OTRA aplicacion. Por eso esto se prueba entero.
 */
describe("integracion: montaje bajo un prefijo", () => {
  let ctx;

  before(async () => {
    ctx = await createTestApp({ basePath: "/quiz" });
  });

  after(() => ctx.close());

  /* ---------------- Paginas ---------------- */

  describe("paginas", () => {
    test("el login se sirve bajo el prefijo", async () => {
      const response = await createClient(ctx.app).get("/quiz/login");
      assert.equal(response.status, 200);
      assert.match(response.headers["content-type"], /text\/html/);
    });

    test("fuera del prefijo no hay nada", async () => {
      // Si esto devolviera 200, la aplicacion estaria respondiendo en la raiz
      // del dominio compartido, encima de lo que alli hubiera.
      const response = await createClient(ctx.app).get("/login");
      assert.equal(response.status, 404);
    });

    test("la raiz del prefijo redirige al login CON prefijo", async () => {
      const response = await createClient(ctx.app).get("/quiz");
      assert.equal(response.status, 302);
      assert.equal(response.headers.location, "/quiz/login");
    });

    test("una pagina protegida redirige al login CON prefijo", async () => {
      const response = await createClient(ctx.app).get("/quiz/docente");
      assert.equal(response.status, 302);
      assert.equal(response.headers.location, "/quiz/login");
    });
  });

  /* ---------------- Contenido de las vistas ---------------- */

  describe("direcciones dentro del HTML", () => {
    let html;

    before(async () => {
      html = (await createClient(ctx.app).get("/quiz/login")).text;
    });

    test("las hojas de estilo y las imagenes llevan el prefijo", () => {
      assert.match(html, /href="\/quiz\/css\/arcade\.css"/);
      assert.match(html, /src="\/quiz\/img\/usb-logo\.png"/);
    });

    test("no queda ninguna direccion absoluta sin prefijo", () => {
      // Cualquier href="/algo" que no empiece por /quiz apunta fuera.
      const sueltas = [...html.matchAll(/(?:href|src|action)="(\/[^"]*)"/g)]
        .map((m) => m[1])
        .filter((ruta) => !ruta.startsWith("/quiz/"));
      assert.deepEqual(sueltas, []);
    });

    test("no queda ningun marcador de plantilla sin sustituir", () => {
      assert.ok(!html.includes("{{BASE}}"), "quedo un {{BASE}} en el HTML servido");
    });

    test("el <meta> le dice el prefijo al JavaScript del navegador", () => {
      // Es lo que lee public/js/base.js. Sin esto, el navegador pide la API en
      // la raiz del dominio.
      assert.match(html, /<meta name="base-path" content="\/quiz\/" \/>/);
    });
  });

  /* ---------------- Estaticos ---------------- */

  describe("archivos estaticos", () => {
    test("se sirven bajo el prefijo", async () => {
      const response = await createClient(ctx.app).get("/quiz/css/arcade.css");
      assert.equal(response.status, 200);
    });

    test("las fuentes del CSS son relativas, no absolutas", async () => {
      // fonts.css no pasa por la plantilla: es un estatico. Sus url() tienen
      // que ser relativas o buscarian las fuentes en la raiz del dominio.
      const response = await createClient(ctx.app).get("/quiz/css/fonts.css");
      assert.equal(response.status, 200);
      assert.ok(!/url\("\//.test(response.text), "fonts.css tiene rutas absolutas");
      assert.match(response.text, /url\("\.\.\/fonts\//);
    });
  });

  /* ---------------- API y sesion ---------------- */

  describe("API", () => {
    test("responde bajo el prefijo y no fuera de el", async () => {
      const client = createClient(ctx.app);
      assert.equal((await client.get("/quiz/api/v1/auth/csrf")).status, 200);
      assert.equal((await client.get("/api/v1/auth/csrf")).status, 404);
    });

    test("el inicio de sesion devuelve un destino CON prefijo", async () => {
      // El navegador usa redirectTo tal cual: sin prefijo, sale de la aplicacion.
      const client = createClient(ctx.app, { basePath: "/quiz" });
      const response = await client.login({ email: ADMIN.email, password: ADMIN.password });

      assert.equal(response.status, 200);
      assert.equal(response.body.redirectTo, "/quiz/docente");
    });

    test("una sesion iniciada bajo el prefijo sirve para la API", async () => {
      // Comprueba de paso que la cookie con Path=/quiz vuelve al servidor.
      const client = createClient(ctx.app, { basePath: "/quiz" });
      await client.login({ email: ADMIN.email, password: ADMIN.password });

      const response = await client.get("/api/v1/courses");
      assert.equal(response.status, 200);
    });

    test("la cookie de sesion queda acotada al prefijo", async () => {
      // En un dominio compartido, una cookie en Path=/ viaja tambien a las
      // demas aplicaciones y colisiona con las suyas.
      const response = await createClient(ctx.app).get("/quiz/api/v1/auth/csrf");
      const cookies = response.headers["set-cookie"] || [];
      assert.ok(cookies.length > 0, "no se emitio cookie de sesion");
      for (const cookie of cookies) {
        assert.match(cookie, /Path=\/quiz/);
      }
    });
  });

  /* ---------------- Healthcheck ---------------- */

  describe("healthcheck", () => {
    test("responde en la raiz aunque la aplicacion viva bajo el prefijo", async () => {
      // El HEALTHCHECK del contenedor llama a 127.0.0.1:3000/healthz sin pasar
      // por el proxy: si esto fuera 404, Docker marcaria el servicio caido.
      const response = await createClient(ctx.app).get("/healthz");
      assert.equal(response.status, 200);
      assert.deepEqual(response.body, { status: "ok" });
    });

    test("responde tambien bajo el prefijo", async () => {
      const response = await createClient(ctx.app).get("/quiz/healthz");
      assert.equal(response.status, 200);
    });
  });
});
