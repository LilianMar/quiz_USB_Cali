"use strict";

const { verifyPassword, hashPassword } = require("../lib/crypto");
const { LOCKOUT } = require("../config/constants");
const { unauthorized } = require("../lib/httpError");

/**
 * Autenticacion.
 *
 * Dos propiedades que el codigo anterior no tenia:
 *
 * 1. No hay credencial por defecto. Las cuentas se crean con `npm run seed:admin`
 *    o mediante el registro con codigo de matricula. Antes habia un hash de
 *    "admin123" embebido en el fuente (hallazgo C3).
 *
 * 2. El tiempo de respuesta no revela si la cuenta existe. Cuando no hay
 *    usuario se verifica igual contra un hash senuelo, para que un atacante no
 *    pueda enumerar cuentas midiendo la latencia.
 */

// Hash real de una contrasena aleatoria descartada. Solo sirve para consumir el
// mismo tiempo de CPU que una verificacion legitima.
const DECOY_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$Y2FybmFkYS1zaW4tdmFsb3I$0hOFvcaAJt6oSJ1zL3lRCoUPzJz5nvsSg0BBQNhX9Kw";

function createAuthService({ userRepo, auditRepo, logger }) {
  /**
   * @param {object} params
   * @param {string} params.email
   * @param {string} params.password
   * @param {string[]} [params.allowedRoles] Restringe los roles que pueden entrar
   *   por esta via. Vacio o ausente = cualquiera.
   */
  async function authenticate({ email, password, allowedRoles = null, ipHash = null }) {
    const normalizedEmail = String(email || "").trim().toLowerCase();
    const user = normalizedEmail ? userRepo.findByEmail(normalizedEmail) : null;

    if (!user) {
      await verifyPassword(password, DECOY_HASH, "argon2id");
      auditRepo.record({
        action: "auth.login_failed",
        entityType: "user",
        newValue: { reason: "unknown_account", email: normalizedEmail || null },
        ipHash
      });
      throw unauthorized("Correo o contrasena incorrectos.");
    }

    if (user.status !== "active") {
      await verifyPassword(password, DECOY_HASH, "argon2id");
      auditRepo.record({
        action: "auth.login_blocked",
        entityType: "user",
        entityId: user.id,
        newValue: { reason: "inactive_account", status: user.status },
        ipHash
      });
      throw unauthorized("La cuenta no esta activa. Habla con tu docente.");
    }

    if (userRepo.isLocked(user)) {
      auditRepo.record({
        action: "auth.login_blocked",
        entityType: "user",
        entityId: user.id,
        newValue: { reason: "locked", until: user.locked_until },
        ipHash
      });
      throw unauthorized(
        `Cuenta bloqueada temporalmente por intentos fallidos. Intenta en ${LOCKOUT.lockMinutes} minutos.`
      );
    }

    const { ok, needsRehash } = await verifyPassword(password, user.password_hash, user.password_algo);

    if (!ok) {
      const nowLocked = userRepo.registerFailedLogin(user.id, {
        lockAfter: LOCKOUT.lockAfterAttempts,
        lockMinutes: LOCKOUT.lockMinutes
      });
      auditRepo.record({
        action: "auth.login_failed",
        entityType: "user",
        entityId: user.id,
        newValue: { reason: "bad_password", locked: nowLocked },
        ipHash
      });
      throw unauthorized("Correo o contrasena incorrectos.");
    }

    // La comprobacion de rol va DESPUES de validar la contrasena: hacerla antes
    // permitiria distinguir "existe pero es de otro rol" de "no existe".
    if (allowedRoles && allowedRoles.length && !allowedRoles.includes(user.role)) {
      auditRepo.record({
        action: "auth.login_blocked",
        entityType: "user",
        entityId: user.id,
        newValue: { reason: "role_not_allowed", role: user.role },
        ipHash
      });
      throw unauthorized("Esta cuenta no tiene acceso por esta via.");
    }

    // Migracion transparente de bcrypt heredado a argon2id.
    if (needsRehash) {
      try {
        userRepo.updatePassword(user.id, await hashPassword(password), "argon2id");
        logger.info({ userId: user.id }, "Contrasena re-hasheada a argon2id");
      } catch (error) {
        logger.warn({ userId: user.id, err: error }, "No se pudo re-hashear la contrasena");
      }
    }

    userRepo.registerSuccessfulLogin(user.id);
    auditRepo.record({
      action: "auth.login",
      entityType: "user",
      entityId: user.id,
      newValue: { role: user.role },
      ipHash
    });

    return { id: user.id, email: user.email, fullName: user.full_name, role: user.role };
  }

  /** Verificador de la contrasena actual, para el cambio de contrasena. */
  async function verifyCurrentPassword(password, user) {
    const { ok } = await verifyPassword(password, user.password_hash, user.password_algo);
    return ok;
  }

  return { authenticate, verifyCurrentPassword };
}

module.exports = { createAuthService, DECOY_HASH };
