"use strict";

const { sha256 } = require("../lib/crypto");

/**
 * Tokens de un solo uso.
 *
 * Solo se almacena el hash: una lectura de la base de datos no permite usar los
 * tokens pendientes. La verificacion busca por hash, nunca compara en memoria
 * recorriendo filas.
 */
function createTokenRepo(db) {
  const stmts = {
    insert: db.prepare(`
      INSERT INTO user_tokens (user_id, token_hash, purpose, expires_at, created_by)
      VALUES (@user_id, @token_hash, @purpose, @expires_at, @created_by)
    `),
    findValid: db.prepare(`
      SELECT * FROM user_tokens
      WHERE token_hash = ? AND purpose = ? AND used_at IS NULL
        AND expires_at > datetime('now')
    `),
    markUsed: db.prepare("UPDATE user_tokens SET used_at = datetime('now') WHERE id = ?"),
    invalidateFor: db.prepare(`
      UPDATE user_tokens SET used_at = datetime('now')
      WHERE user_id = ? AND purpose = ? AND used_at IS NULL
    `),
    purgeExpired: db.prepare("DELETE FROM user_tokens WHERE expires_at <= datetime('now')")
  };

  return {
    /**
     * Crea un token e invalida los anteriores del mismo proposito.
     * Devuelve el valor en claro: es la unica oportunidad de verlo.
     */
    issue({ userId, token, purpose, expiresInMinutes = 60, createdBy = null }) {
      stmts.invalidateFor.run(userId, purpose);
      stmts.insert.run({
        user_id: userId,
        token_hash: sha256(token),
        purpose,
        expires_at: new Date(Date.now() + expiresInMinutes * 60_000)
          .toISOString()
          .replace("T", " ")
          .slice(0, 19),
        created_by: createdBy
      });
      return token;
    },

    consume(token, purpose) {
      const row = stmts.findValid.get(sha256(token), purpose);
      if (!row) return null;
      stmts.markUsed.run(row.id);
      return row;
    },

    invalidateFor: (userId, purpose) => stmts.invalidateFor.run(userId, purpose).changes,
    purgeExpired: () => stmts.purgeExpired.run().changes
  };
}

module.exports = { createTokenRepo };
