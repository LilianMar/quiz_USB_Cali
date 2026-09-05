-- ============================================================
-- 006_audit.sql — Trazabilidad
-- Responde "quien cambio esta nota y cuando". Es la defensa ante una
-- reclamacion estudiantil, no un lujo.
-- ============================================================

CREATE TABLE audit_log (
  id           INTEGER PRIMARY KEY,
  actor_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_role   TEXT,
  action       TEXT NOT NULL,
  entity_type  TEXT NOT NULL,
  entity_id    INTEGER,
  old_value    TEXT,
  new_value    TEXT,
  ip_hash      TEXT,
  occurred_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id, occurred_at);
CREATE INDEX idx_audit_actor  ON audit_log(actor_id, occurred_at);
CREATE INDEX idx_audit_action ON audit_log(action, occurred_at);

-- Almacen de sesiones. Reemplaza el MemoryStore de express-session, que pierde
-- todas las sesiones al reiniciar y tiene fuga de memoria (hallazgo A1).
CREATE TABLE sessions (
  sid        TEXT PRIMARY KEY,
  data       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_sessions_expires ON sessions(expires_at);
