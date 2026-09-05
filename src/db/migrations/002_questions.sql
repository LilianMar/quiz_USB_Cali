-- ============================================================
-- 002_questions.sql — Bancos de preguntas por materia
-- ============================================================

CREATE TABLE question_banks (
  id            INTEGER PRIMARY KEY,
  course_id     INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name          TEXT    NOT NULL,
  description   TEXT,
  is_diagnostic INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_banks_course ON question_banks(course_id);

CREATE TABLE questions (
  id                INTEGER PRIMARY KEY,
  bank_id           INTEGER NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
  type              TEXT    NOT NULL
                            CHECK (type IN ('multiple_choice','true_false','numeric','open','parametric')),
  difficulty        TEXT    NOT NULL DEFAULT 'medio'
                            CHECK (difficulty IN ('facil','medio','dificil')),
  topic             TEXT,
  learning_goal     TEXT,
  stem              TEXT,
  explanation       TEXT,
  correct_numeric   REAL,
  numeric_tolerance REAL    NOT NULL DEFAULT 0,
  points            REAL    NOT NULL DEFAULT 1.0 CHECK (points > 0),

  -- Items parametricos (ver EVALUACION_ANTITRAMPAS.md §7.2): el enunciado no es
  -- fijo, lo produce un generador con la semilla del intento.
  generator_key     TEXT,
  generator_params  TEXT,

  is_active         INTEGER NOT NULL DEFAULT 1,
  reviewed_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at       TEXT,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now')),

  -- Una pregunta tiene enunciado fijo o generador, nunca ninguno de los dos.
  CHECK ((stem IS NOT NULL) OR (generator_key IS NOT NULL))
);

CREATE INDEX idx_questions_bank ON questions(bank_id, is_active, difficulty);
CREATE INDEX idx_questions_topic ON questions(bank_id, topic);

CREATE TABLE question_options (
  id          INTEGER PRIMARY KEY,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label       TEXT    NOT NULL,
  is_correct  INTEGER NOT NULL DEFAULT 0,
  position    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_options_question ON question_options(question_id, position);
