"use strict";

/**
 * Envio de correo.
 *
 * Existe por una sola razon: que un estudiante pueda recuperar su contrasena sin
 * acudir a la docente. Hasta ahora el codigo se entregaba en mano —lo que
 * verifica mejor la identidad, pero exige que las dos personas coincidan— y en
 * un grupo de 90 eso se convierte en trabajo manual repetido.
 *
 * DEGRADA EN VEZ DE ROMPER
 *
 * `nodemailer` se carga de forma perezosa y el servicio funciona sin el:
 *
 *   SMTP configurado y nodemailer presente -> se envia el correo
 *   cualquier otra cosa                    -> se registra el enlace en el log
 *
 * Asi la plataforma nunca se cae por un problema de correo, que es un servicio
 * externo del que no conviene depender para arrancar. Mientras no haya SMTP, la
 * docente puede sacar el enlace del log; con SMTP, deja de intervenir.
 *
 * NO SE FILTRA SI LA CUENTA EXISTE
 *
 * Quien llama a este servicio debe responder lo mismo exista o no la cuenta (ver
 * auth.routes.js). Aqui no se lanza si el envio falla: se registra y se sigue,
 * porque un error de SMTP no debe convertirse en una senal de que el correo si
 * estaba registrado.
 */

function createMailerService({ config, logger }) {
  const smtp = config.smtp || {};
  const configured = Boolean(smtp.host && smtp.user && smtp.pass);

  let transport = null;
  let transportFailed = false;

  /** Carga nodemailer solo si hace falta. Si no esta instalado, se sigue sin el. */
  function getTransport() {
    if (transport || transportFailed || !configured) return transport;

    try {
      // eslint-disable-next-line global-require
      const nodemailer = require("nodemailer");
      transport = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: { user: smtp.user, pass: smtp.pass }
      });
    } catch (error) {
      transportFailed = true;
      logger.warn(
        { err: error.message },
        "nodemailer no esta instalado: el correo se registrara en el log en vez de enviarse"
      );
    }

    return transport;
  }

  /**
   * Envia un correo. Nunca lanza.
   * @returns {Promise<{sent: boolean, reason?: string}>}
   */
  async function send({ to, subject, text }) {
    const t = getTransport();

    if (!t) {
      // Sin transporte, el contenido va al log para que no se pierda.
      logger.warn(
        { to, subject, body: text },
        configured
          ? "Correo NO enviado (falta nodemailer). Contenido en este registro."
          : "Correo NO enviado (SMTP sin configurar). Contenido en este registro."
      );
      return { sent: false, reason: configured ? "sin_nodemailer" : "sin_smtp" };
    }

    try {
      await t.sendMail({ from: smtp.from, to, subject, text });
      logger.info({ to, subject }, "Correo enviado");
      return { sent: true };
    } catch (error) {
      // No se relanza: un fallo de SMTP no puede tumbar la peticion ni revelar
      // que la direccion existia.
      logger.error({ to, subject, err: error.message }, "Fallo el envio de correo");
      return { sent: false, reason: "error_envio" };
    }
  }

  /** Correo de restablecimiento. El enlace lleva el token de un solo uso. */
  async function sendPasswordReset({ to, fullName, token }) {
    // `codigo` y no `token`: es el parametro que ya lee la vista /restablecer.
    const url = `${config.appUrl}/restablecer?codigo=${encodeURIComponent(token)}`;
    const nombre = (fullName || "").split(" ")[0] || "Hola";

    return send({
      to,
      subject: "Restablece tu contraseña · Buenaventura Quiz",
      text: [
        `${nombre},`,
        "",
        "Pediste restablecer tu contraseña de la plataforma de evaluaciones.",
        "Abre este enlace y elige una nueva:",
        "",
        url,
        "",
        "El enlace sirve una sola vez y caduca en 24 horas.",
        "",
        "Si no fuiste tú, no tienes que hacer nada: tu contraseña sigue igual.",
        "",
        "— Universidad de San Buenaventura Cali"
      ].join("\n")
    });
  }

  return { send, sendPasswordReset, isConfigured: () => configured };
}

module.exports = { createMailerService };
