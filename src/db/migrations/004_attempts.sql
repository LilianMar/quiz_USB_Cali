-- ============================================================
-- 004_attempts.sql — Intentos en linea, telemetria y sustentacion
-- ============================================================

CREATE TABLE attempts (
  id             INTEGER PRIMARY KEY,
  assessment_id  INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL DEFAULT 1 CHECK (attempt_number > 0),

  status         TEXT NOT NULL DEFAULT 'in_progress'
                      CHECK (status IN ('pending_approval','in_progress','submitted',
                                        'auto_submitted','provisional','voided')),
  -- 'provisional': calificado pero pendiente de sustentacion en clase.

  -- El servidor fija orden y reloj. El cliente no tiene autoridad sobre nada
  -- de esto (cierra C1, C2 y el hallazgo del parametro ?duration de la URL).
  question_order TEXT NOT NULL,
  option_orders  TEXT,
  started_at     TEXT NOT NULL DEFAULT (datetime('now')),
  deadline_at    TEXT NOT NULL,
  submitted_at   TEXT,

  raw_score      REAL,
  max_score      REAL,
  answer_grade   REAL,

  violations     INTEGER NOT NULL DEFAULT 0,
  focus_seconds  INTEGER NOT NULL DEFAULT 0,
  flagged        INTEGER NOT NULL DEFAULT 0,
  flag_reasons   TEXT,

  ip_hash        TEXT,
  user_agent     TEXT,
  device_hash    TEXT,
  session_id     TEXT,
  last_heartbeat_at TEXT,
  heartbeat_seq  INTEGER NOT NULL DEFAULT 0,

  voided_reason  TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),

  UNIQUE (assessment_id, student_id, attempt_number)
);

CREATE INDEX idx_attempts_student ON attempts(student_id, assessment_id);
CREATE INDEX idx_attempts_status ON attempts(assessment_id, status);

-- Items materializados del intento. Para preguntas parametricas guarda el
-- enunciado ya generado y la semilla que permite reproducirlo identico.
CREATE TABLE attempt_items (
  id           INTEGER PRIMARY KEY,
  attempt_id   INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id  INTEGER NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
  position     INTEGER NOT NULL,
  seed         TEXT,
  stem         TEXT NOT NULL,
  options_json TEXT,
  correct_key  TEXT NOT NULL,   -- nunca sale al cliente
  points       REAL NOT NULL DEFAULT 1.0,
  served_at    TEXT,            -- instante de entrega, base de la latencia
  UNIQUE (attempt_id, question_id),
  UNIQUE (attempt_id, position)
);

CREATE TABLE attempt_answers (
  id             INTEGER PRIMARY KEY,
  attempt_id     INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id    INTEGER NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
  option_id      INTEGER REFERENCES question_options(id) ON DELETE SET NULL,
  answer_key     TEXT,
  numeric_answer REAL,
  text_answer    TEXT,
  is_correct     INTEGER,       -- lo escribe el servidor al calificar
  points_awarded REAL,
  latency_ms     INTEGER,       -- served_at -> answered_at
  answered_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (attempt_id, question_id)
);

CREATE TABLE proctor_events (
  id              INTEGER PRIMARY KEY,
  attempt_id      INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  type            TEXT NOT NULL,
  occurred_at     TEXT NOT NULL DEFAULT (datetime('now')),
  elapsed_seconds INTEGER NOT NULL DEFAULT 0,
  duration_ms     INTEGER,      -- duracion del episodio de ausencia
  details         TEXT
);

CREATE INDEX idx_proctor_attempt ON proctor_events(attempt_id, occurred_at);

-- Lista de llegada (generaliza el sistema de aprobacion actual)
CREATE TABLE attempt_approvals (
  id            INTEGER PRIMARY KEY,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status        TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','approved','declined')),
  requested_at  TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at    TEXT,
  decided_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (assessment_id, student_id)
);

-- Sustentacion en clase. Ver EVALUACION_ANTITRAMPAS.md §9.3
CREATE TABLE defenses (
  id                INTEGER PRIMARY KEY,
  attempt_id        INTEGER NOT NULL UNIQUE REFERENCES attempts(id) ON DELETE CASCADE,
  student_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  selection         TEXT NOT NULL CHECK (selection IN ('flagged','random','manual')),
  flag_reasons      TEXT,
  probe_items       TEXT NOT NULL,

  outcome           TEXT CHECK (outcome IN ('confirmed','partial','not_confirmed','absent')),
  observation       TEXT,
  provisional_grade REAL NOT NULL,
  final_grade       REAL,
  policy_snapshot   TEXT,

  defended_at       TEXT,
  defended_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_defenses_pending ON defenses(student_id, outcome);
