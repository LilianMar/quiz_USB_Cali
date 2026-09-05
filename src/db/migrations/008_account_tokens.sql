-- ============================================================
-- 008_account_tokens.sql — Tokens de cuenta (Fase 1)
-- ============================================================
--
-- Un token de un solo uso para verificacion de correo y restablecimiento de
-- contrasena.
--
-- Se guarda el HASH del token, no el token. Si alguien obtiene lectura de la
-- base de datos no puede usar los tokens pendientes para tomar cuentas: es el
-- mismo razonamiento que con las contrasenas.

CREATE TABLE user_tokens (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT    NOT NULL UNIQUE,
  purpose     TEXT    NOT NULL CHECK (purpose IN ('email_verification','password_reset')),
  expires_at  TEXT    NOT NULL,
  used_at     TEXT,
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_tokens_user ON user_tokens(user_id, purpose, used_at);
CREATE INDEX idx_tokens_expiry ON user_tokens(expires_at);

-- La reconciliacion de los registros heredados (ver PLAN.md §15 H-007) necesita
-- saber a que grupo pertenece cada resultado importado.
ALTER TABLE legacy_results ADD COLUMN course_group_id INTEGER
  REFERENCES course_groups(id) ON DELETE SET NULL;

ALTER TABLE legacy_results ADD COLUMN reconciled_at TEXT;

ALTER TABLE legacy_results ADD COLUMN reconciled_by INTEGER
  REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX idx_legacy_reconciliation ON legacy_results(reconciled_user_id, reconciled_at);
