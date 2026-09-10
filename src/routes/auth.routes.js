"use strict";

const express = require("express");
const { validate } = require("../middleware/validate");
const { loginLimiter, registerLimiter, accountLimiter } = require("../middleware/rateLimit");
const { regenerateSession, destroySession, requireAuth } = require("../middleware/auth");
const {
  loginSchema,
  registerSchema,
  changePasswordSchema,
  resetPasswordSchema,
  forgotPasswordSchema
} = require("../schemas/core.schema");
const { ROLES } = require("../config/constants");

function createAuthRoutes({
  authService,
  accountService,
  userRepo,
  auditRepo,
  mailerService,
  logger
}) {
  const router = express.Router();

  /**
   * Ruta de inicio segun el rol. Un solo lugar que lo decide.
   *
   * Lleva el prefijo de montaje delante: el navegador usa este valor tal cual
   * para navegar, y sin prefijo saldria de la aplicacion (ver lib/basePath.js).
   */
  const homeFor = (req, role) =>
    `${req.basePath || ""}${role === ROLES.STUDENT ? "/estudiante" : "/docente"}`;

  router.get("/csrf", (req, res) => {
    res.json({ csrfToken: req.session.csrfToken });
  });

  router.post("/login", loginLimiter(), validate({ body: loginSchema }), async (req, res, next) => {
    try {
      const user = await authService.authenticate({
        email: req.body.email,
        password: req.body.password,
        ipHash: req.ipHash
      });

      // Regenerar el id antes de elevar privilegios evita la fijacion de sesion.
      await regenerateSession(req);

      req.session.userId = user.id;
      req.session.role = user.role;
      req.session.fullName = user.fullName;

      res.json({
        ok: true,
        user: { id: user.id, fullName: user.fullName, role: user.role, email: user.email },
        redirectTo: homeFor(req, user.role)
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/register",
    registerLimiter(),
    validate({ body: registerSchema }),
    async (req, res, next) => {
      try {
        const { user, group } = await accountService.registerStudent({
          ...req.body,
          ipHash: req.ipHash
        });

        await regenerateSession(req);
        req.session.userId = user.id;
        req.session.role = user.role;
        req.session.fullName = user.full_name;

        res.status(201).json({
          ok: true,
          user: { id: user.id, fullName: user.full_name, role: user.role, email: user.email },
          course: { id: group.course_id, name: group.course_name, group: group.name },
          redirectTo: homeFor(req, user.role)
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/logout", async (req, res, next) => {
    try {
      const userId = req.session && req.session.userId;
      if (userId) {
        auditRepo.record({
          actorId: userId,
          actorRole: req.session.role,
          action: "auth.logout",
          entityType: "user",
          entityId: userId,
          ipHash: req.ipHash
        });
      }
      await destroySession(req);
      res.clearCookie(req.app.locals.sessionCookieName);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  router.get("/me", requireAuth, (req, res, next) => {
    try {
      const user = userRepo.findPublicById(req.session.userId);
      if (!user) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Sesion invalida." } });

      res.json({
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          documentId: user.document_id,
          role: user.role
        },
        redirectTo: homeFor(req, user.role)
      });
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/change-password",
    requireAuth,
    validate({ body: changePasswordSchema }),
    async (req, res, next) => {
      try {
        await accountService.changePassword({
          userId: req.session.userId,
          currentPassword: req.body.currentPassword,
          newPassword: req.body.newPassword,
          ipHash: req.ipHash,
          verifyCurrent: authService.verifyCurrentPassword
        });

        // Una credencial nueva invalida las sesiones abiertas con la anterior.
        req.app.locals.sessionStore.destroyByUserId(req.session.userId);
        await destroySession(req);

        res.json({ ok: true, message: "Contrasena actualizada. Inicia sesion de nuevo." });
      } catch (error) {
        next(error);
      }
    }
  );

  /**
   * Solicitud autonoma de restablecimiento: el estudiante pide su propio enlace.
   *
   * LA RESPUESTA ES SIEMPRE LA MISMA, exista o no la cuenta.
   *
   * Si contestara "ese correo no esta registrado", cualquiera podria averiguar
   * quien estudia aqui probando direcciones —y con el formato institucional
   * `inicial+apellido@correo.usbcali.edu.co` eso es enumerar un listado completo
   * en una tarde. Por el mismo motivo no se distingue un fallo de envio: todo
   * termina en el mismo mensaje.
   *
   * La entrega en mano por parte de la docente SIGUE existiendo
   * (`POST /students/:id/reset-password`) y es la via correcta cuando el correo
   * registrado es justo el que esta mal escrito.
   */
  const MISMA_RESPUESTA = {
    ok: true,
    message:
      "Si el correo esta registrado, recibiras un enlace para restablecer tu contrasena. Revisa tambien la carpeta de correo no deseado."
  };

  router.post(
    "/forgot-password",
    accountLimiter(),
    validate({ body: forgotPasswordSchema }),
    async (req, res, next) => {
      try {
        const email = String(req.body.email).trim().toLowerCase();
        const user = userRepo.findByEmail(email);

        // Solo estudiantes: el personal docente se restablece por otra via.
        if (user && user.role === ROLES.STUDENT) {
          const { token } = accountService.issuePasswordReset({
            studentId: user.id,
            actorId: user.id,          // se lo pide a si mismo
            actorRole: ROLES.STUDENT,
            ipHash: req.ipHash
          });

          // No se espera al envio para responder ni se propaga su error:
          // el tiempo de respuesta tambien filtraria si la cuenta existe.
          mailerService
            .sendPasswordReset({ to: user.email, fullName: user.full_name, token })
            .catch((error) =>
              logger.error({ err: error.message }, "Fallo el correo de restablecimiento")
            );
        }

        res.json(MISMA_RESPUESTA);
      } catch (error) {
        next(error);
      }
    }
  );

  /** Consumo del codigo de restablecimiento entregado por la docente. */
  router.post(
    "/reset-password",
    accountLimiter(),
    validate({ body: resetPasswordSchema }),
    async (req, res, next) => {
      try {
        await accountService.resetPasswordWithToken({
          token: req.body.token,
          newPassword: req.body.newPassword,
          ipHash: req.ipHash
        });
        res.json({ ok: true, message: "Contrasena restablecida. Ya puedes iniciar sesion." });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}

module.exports = { createAuthRoutes };
