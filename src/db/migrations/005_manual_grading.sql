-- ============================================================
-- 005_manual_grading.sql — Modulo 3: rubricas, procedimientos, notas manuales
-- ============================================================

CREATE TABLE rubrics (
  id            INTEGER PRIMARY KEY,
  course_id     INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  description   TEXT,
  is_template   INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_rubrics_course ON rubrics(course_id);

CREATE TABLE rubric_criteria (
  id          INTEGER PRIMARY KEY,
  rubric_id   INTEGER NOT NULL REFERENCES rubrics(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT,
  max_points  REAL NOT NULL CHECK (max_points > 0),
  position    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_criteria_rubric ON rubric_criteria(rubric_id, position);

ALTER TABLE assessments ADD COLUMN rubric_id INTEGER REFERENCES rubrics(id) ON DELETE SET NULL;

-- Una fila por estudiante y evaluacion manual o hibrida.
-- Escenario A (100% manual): attempt_id NULL, answer_grade NULL.
-- Escenario B (hibrida):     attempt_id apunta al intento en linea.
CREATE TABLE manual_gradings (
  id               INTEGER PRIMARY KEY,
  assessment_id    INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_id       INTEGER REFERENCES attempts(id) ON DELETE SET NULL,

  status           TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','in_review','graded','returned')),

  procedure_raw    REAL,
  procedure_max    REAL,
  procedure_grade  REAL,
  answer_grade     REAL,
  final_grade      REAL,
  formula_snapshot TEXT,

  feedback         TEXT,
  graded_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  graded_at        TEXT,
  published_at     TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (assessment_id, student_id)
);

CREATE INDEX idx_manual_assessment ON manual_gradings(assessment_id, status);
CREATE INDEX idx_manual_student ON manual_gradings(student_id, published_at);

CREATE TABLE criterion_scores (
  id                INTEGER PRIMARY KEY,
  manual_grading_id INTEGER NOT NULL REFERENCES manual_gradings(id) ON DELETE CASCADE,
  criterion_id      INTEGER NOT NULL REFERENCES rubric_criteria(id) ON DELETE CASCADE,
  points            REAL NOT NULL CHECK (points >= 0),
  comment           TEXT,
  UNIQUE (manual_grading_id, criterion_id)
);

-- Evidencia del procedimiento hecho a mano.
-- El archivo real vive fuera del webroot; aqui solo van los metadatos.
CREATE TABLE attachments (
  id                INTEGER PRIMARY KEY,
  manual_grading_id INTEGER NOT NULL REFERENCES manual_gradings(id) ON DELETE CASCADE,
  storage_key       TEXT NOT NULL UNIQUE,
  original_name     TEXT NOT NULL,
  mime_type         TEXT NOT NULL,
  size_bytes        INTEGER NOT NULL CHECK (size_bytes > 0),
  sha256            TEXT NOT NULL,
  page_number       INTEGER,
  uploaded_by       INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  uploaded_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_attachments_grading ON attachments(manual_grading_id, page_number);
