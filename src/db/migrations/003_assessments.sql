-- ============================================================
-- 003_assessments.sql — Evaluaciones
-- Los cuatro modulos comparten esta tabla; 'kind' decide las reglas.
-- ============================================================

CREATE TABLE assessments (
  id                INTEGER PRIMARY KEY,
  course_id         INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  course_group_id   INTEGER REFERENCES course_groups(id) ON DELETE CASCADE,

  kind              TEXT NOT NULL CHECK (kind IN ('quiz','diagnostic','manual','hybrid')),
  title             TEXT NOT NULL,
  instructions      TEXT,
  status            TEXT NOT NULL DEFAULT 'draft'
                         CHECK (status IN ('draft','scheduled','open','closed','archived')),

  -- Ponderacion respuesta/procedimiento (solo kind='hybrid'). Ver PLAN.md §5.4.3
  answer_weight     REAL NOT NULL DEFAULT 0.20 CHECK (answer_weight BETWEEN 0 AND 1),
  procedure_weight  REAL NOT NULL DEFAULT 0.80 CHECK (procedure_weight BETWEEN 0 AND 1),
  missing_procedure_policy TEXT NOT NULL DEFAULT 'zero_procedure'
                         CHECK (missing_procedure_policy IN ('zero_procedure','hold','void_attempt')),

  -- Aplicacion en linea
  duration_minutes  INTEGER CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  opens_at          TEXT,
  closes_at         TEXT,
  max_attempts      INTEGER NOT NULL DEFAULT 1 CHECK (max_attempts > 0),
  shuffle_questions INTEGER NOT NULL DEFAULT 1,
  shuffle_options   INTEGER NOT NULL DEFAULT 1,
  require_approval  INTEGER NOT NULL DEFAULT 0,
  max_violations    INTEGER NOT NULL DEFAULT 3,
  show_feedback     TEXT NOT NULL DEFAULT 'after_close'
                         CHECK (show_feedback IN ('never','immediate','after_submit','after_close')),
  one_item_at_a_time INTEGER NOT NULL DEFAULT 1,
  allow_back        INTEGER NOT NULL DEFAULT 0,

  -- Integridad academica. Ver EVALUACION_ANTITRAMPAS.md §9
  require_seb        INTEGER NOT NULL DEFAULT 0,
  seb_config_key     TEXT,
  requires_defense   INTEGER NOT NULL DEFAULT 0,
  defense_policy     TEXT NOT NULL DEFAULT 'confirm'
                          CHECK (defense_policy IN ('confirm','weighted')),
  defense_sample_pct INTEGER NOT NULL DEFAULT 25 CHECK (defense_sample_pct BETWEEN 0 AND 100),
  partial_factor     REAL NOT NULL DEFAULT 0.7 CHECK (partial_factor BETWEEN 0 AND 1),

  weight_in_course  REAL NOT NULL DEFAULT 0 CHECK (weight_in_course >= 0),

  created_by        INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now')),

  CHECK (kind <> 'hybrid' OR abs(answer_weight + procedure_weight - 1.0) < 0.001),
  CHECK (opens_at IS NULL OR closes_at IS NULL OR closes_at > opens_at)
);

CREATE INDEX idx_assessments_course ON assessments(course_id, status, kind);

-- Seleccion fija de preguntas
CREATE TABLE assessment_questions (
  id            INTEGER PRIMARY KEY,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  question_id   INTEGER NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
  position      INTEGER NOT NULL DEFAULT 0,
  points        REAL CHECK (points IS NULL OR points > 0),
  UNIQUE (assessment_id, question_id)
);

-- Seleccion por regla: "n preguntas faciles del banco X sobre el tema Y"
CREATE TABLE assessment_rules (
  id            INTEGER PRIMARY KEY,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  bank_id       INTEGER NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
  difficulty    TEXT CHECK (difficulty IS NULL OR difficulty IN ('facil','medio','dificil')),
  topic         TEXT,
  count         INTEGER NOT NULL CHECK (count > 0),
  position      INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_rules_assessment ON assessment_rules(assessment_id, position);
