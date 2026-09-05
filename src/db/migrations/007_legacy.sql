-- ============================================================
-- 007_legacy.sql — Datos del quiz anterior (transitorio)
-- ============================================================
--
-- Por que existen estas tablas en vez de migrar directo al esquema definitivo:
--
-- Los resultados historicos identifican al estudiante con texto libre, y varios
-- registros son de grupos ("Lau,sam y yosh", "Pinzon, Rosales, Vargas"). Mapear
-- eso a filas de users exigiria inventar identidades, y una identidad inventada
-- en un registro de notas es peor que un dato crudo bien conservado.
--
-- Por eso la Fase 0 traslada los JSON a SQLite tal cual (ganando transacciones y
-- concurrencia, que es lo que resuelve el hallazgo A4) y deja la reconciliacion
-- de identidades para la Fase 1, cuando existan cuentas reales y una interfaz
-- para decidir caso por caso.
--
-- Estas tablas se eliminan en la Fase 2, cuando el motor de intentos las sustituya.

CREATE TABLE legacy_results (
  id              INTEGER PRIMARY KEY,
  external_id     TEXT UNIQUE,
  submitted_at    TEXT NOT NULL,
  student_name    TEXT NOT NULL,
  total_questions INTEGER NOT NULL CHECK (total_questions > 0),
  correct_answers INTEGER NOT NULL CHECK (correct_answers >= 0),
  grade           REAL NOT NULL,
  violations      INTEGER NOT NULL DEFAULT 0,
  reconciled_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (correct_answers <= total_questions)
);

CREATE INDEX idx_legacy_results_date ON legacy_results(submitted_at);
CREATE INDEX idx_legacy_results_name ON legacy_results(student_name);

CREATE TABLE legacy_result_events (
  id               INTEGER PRIMARY KEY,
  result_id        INTEGER NOT NULL REFERENCES legacy_results(id) ON DELETE CASCADE,
  type             TEXT NOT NULL,
  occurred_at      TEXT,
  elapsed_seconds  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_legacy_events_result ON legacy_result_events(result_id);

CREATE TABLE legacy_approvals (
  id             INTEGER PRIMARY KEY,
  external_id    TEXT UNIQUE,
  student_name   TEXT NOT NULL,
  name_normalized TEXT NOT NULL UNIQUE,
  status         TEXT NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending','approved','declined')),
  registered_at  TEXT NOT NULL DEFAULT (datetime('now')),
  approved_at    TEXT,
  declined_at    TEXT
);

CREATE INDEX idx_legacy_approvals_status ON legacy_approvals(status);
