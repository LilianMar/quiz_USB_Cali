"use strict";

const session = require("express-session");

/**
 * Almacen de sesiones sobre la misma base SQLite (hallazgo A1).
 *
 * Se escribe a mano en vez de usar connect-sqlite3 porque esa libreria depende
 * del driver `sqlite3`, y tener dos drivers de SQLite en el mismo proceso es
 * una fuente segura de problemas. Son ~60 lineas y usa la conexion que ya existe.
 */
class SqliteSessionStore extends session.Store {
  constructor(db, { cleanupIntervalMs = 15 * 60 * 1000 } = {}) {
    super();
    this.db = db;

    this.stmts = {
      get: db.prepare("SELECT data, expires_at FROM sessions WHERE sid = ?"),
      set: db.prepare(
        `INSERT INTO sessions (sid, data, expires_at) VALUES (?, ?, ?)
         ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at`
      ),
      touch: db.prepare("UPDATE sessions SET expires_at = ? WHERE sid = ?"),
      destroy: db.prepare("DELETE FROM sessions WHERE sid = ?"),
      clearExpired: db.prepare("DELETE FROM sessions WHERE expires_at <= ?"),
      all: db.prepare("SELECT sid, data FROM sessions WHERE expires_at > ?"),
      length: db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE expires_at > ?"),
      clear: db.prepare("DELETE FROM sessions"),
      destroyByUser: db.prepare("DELETE FROM sessions WHERE data LIKE ?")
    };

    if (cleanupIntervalMs > 0) {
      this.cleanupTimer = setInterval(() => this.clearExpired(), cleanupIntervalMs);
      // No debe mantener vivo el proceso ni bloquear el cierre en las pruebas.
      this.cleanupTimer.unref();
    }
  }

  expiryOf(sess) {
    const maxAge = sess && sess.cookie && sess.cookie.maxAge;
    const ms = typeof maxAge === "number" ? maxAge : 24 * 60 * 60 * 1000;
    return Date.now() + ms;
  }

  get(sid, callback) {
    try {
      const row = this.stmts.get.get(sid);
      if (!row) return callback(null, null);
      if (row.expires_at <= Date.now()) {
        this.stmts.destroy.run(sid);
        return callback(null, null);
      }
      return callback(null, JSON.parse(row.data));
    } catch (error) {
      return callback(error);
    }
  }

  set(sid, sess, callback = () => {}) {
    try {
      this.stmts.set.run(sid, JSON.stringify(sess), this.expiryOf(sess));
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  touch(sid, sess, callback = () => {}) {
    try {
      this.stmts.touch.run(this.expiryOf(sess), sid);
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  destroy(sid, callback = () => {}) {
    try {
      this.stmts.destroy.run(sid);
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  length(callback) {
    try {
      return callback(null, this.stmts.length.get(Date.now()).n);
    } catch (error) {
      return callback(error);
    }
  }

  clear(callback = () => {}) {
    try {
      this.stmts.clear.run();
      return callback(null);
    } catch (error) {
      return callback(error);
    }
  }

  clearExpired() {
    try {
      this.stmts.clearExpired.run(Date.now());
    } catch {
      // El barrido es best-effort; un fallo aqui no debe tumbar el proceso.
    }
  }

  /**
   * Cierra todas las sesiones de un usuario.
   * Se invoca al cambiar la contrasena: una credencial nueva debe invalidar
   * cualquier sesion abierta con la anterior.
   */
  destroyByUserId(userId) {
    this.stmts.destroyByUser.run(`%"userId":${Number(userId)}%`);
  }

  stop() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }
}

module.exports = { SqliteSessionStore };
