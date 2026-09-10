"use strict";

const { load } = require("./config/env");
const { openDatabase } = require("./db/connection");
const { up } = require("./db/migrate");
const { createLogger } = require("./lib/logger");
const { buildApp } = require("./app");
const { ROLES } = require("./config/constants");
const { createUserRepo } = require("./repositories/user.repo");

function start() {
  const config = load();
  const logger = createLogger(config);

  const db = openDatabase(config.dbPath);

  // Las migraciones corren al arrancar: no hay forma de servir peticiones con
  // un esquema desactualizado.
  const applied = up(db, (msg) => logger.info(msg.trim()));
  if (applied.length) {
    logger.info({ count: applied.length }, "Migraciones aplicadas");
  }

  // Aviso operativo, no bloqueante: sin cuenta administradora el panel es
  // inaccesible, pero el quiz de estudiantes si funciona.
  const userRepo = createUserRepo(db);
  if (userRepo.countByRole(ROLES.ADMIN) === 0) {
    logger.warn(
      "No existe ninguna cuenta administradora. El panel docente no sera accesible. " +
        "Crea una con:  npm run seed:admin"
    );
  }

  const { app, sessionStore, services } = buildApp({ config, db, logger });

  /* ---------- Barrido de intentos vencidos ---------- */
  /**
   * Cierra los intentos cuyo plazo vencio sin que el cliente enviara nada.
   *
   * Hace falta porque el cierre por tiempo solo ocurre cuando el estudiante
   * TOCA la plataforma: quien cierra el portatil y se va deja su intento en
   * 'in_progress' para siempre, sin nota y apareciendo como "presentando" en el
   * monitor de la docente. Pasa el primer dia que alguien se marcha antes.
   *
   * Cada minuto es suficiente: el reloj real ya lo impone `deadline_at`, esto
   * solo pone al dia lo que nadie volvio a tocar.
   */
  const SWEEP_MS = 60_000;
  const sweep = setInterval(() => {
    try {
      const cerrados = services.attemptService.closeExpiredAttempts();
      if (cerrados > 0) logger.info({ cerrados }, "Intentos vencidos cerrados");

      // Plazo de seguridad de la congelacion: si la docente esta atendiendo el
      // salon y no ve el aviso, el estudiante no puede quedarse detenido hasta
      // que acabe el examen. Se reanuda solo y el incidente queda registrado.
      const reanudados = services.attemptService.releaseStaleFrozen(10);
      if (reanudados > 0) {
        logger.warn({ reanudados }, "Intentos reanudados por plazo de seguridad");
      }
    } catch (error) {
      // Un fallo del barrido no puede tumbar el servidor a mitad de un examen.
      logger.error({ err: error }, "Fallo el barrido de intentos vencidos");
    }
  }, SWEEP_MS);
  sweep.unref();

  const server = app.listen(config.PORT, () => {
    // APP_URL es la direccion publica y puede no coincidir con el puerto real
    // (por ejemplo detras de un proxy, o al arrancar con PORT= a mano). Anunciar
    // APP_URL a secas hace que el enlace del log no abra nada.
    const local = `http://localhost:${config.PORT}`;
    const donde = config.APP_URL.endsWith(`:${config.PORT}`)
      ? config.APP_URL
      : `${local}  (APP_URL publica: ${config.APP_URL})`;

    logger.info(
      { port: config.PORT, env: config.NODE_ENV, db: config.dbPath },
      `Plataforma disponible en ${donde}`
    );
  });

  /* ---------- Cierre ordenado ---------- */
  // Sin esto, un reinicio a mitad de examen puede dejar la BD a medias.

  let shuttingDown = false;

  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Cerrando el servidor...");

    clearInterval(sweep);

    server.close(() => {
      try {
        sessionStore.stop();
        db.close();
        logger.info("Cierre completo.");
        process.exit(0);
      } catch (error) {
        logger.error({ err: error }, "Error durante el cierre");
        process.exit(1);
      }
    });

    // Red de seguridad si alguna conexion no cierra.
    setTimeout(() => {
      logger.warn("Cierre forzado tras 10 s de espera.");
      process.exit(1);
    }, 10000).unref();
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  process.on("unhandledRejection", (reason) => {
    logger.error({ err: reason }, "Promesa rechazada sin manejar");
  });

  process.on("uncaughtException", (error) => {
    logger.fatal({ err: error }, "Excepcion no capturada; terminando");
    shutdown("uncaughtException");
  });

  return { app, server, db, config, logger };
}

if (require.main === module) {
  start();
}

module.exports = { start };
