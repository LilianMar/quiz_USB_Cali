-- ============================================================
-- 001_core.sql — Identidad, periodos, materias y matriculas
-- ============================================================

CREATE TABLE users (
  id                INTEGER PRIMARY KEY,
  email             TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash     TEXT    NOT NULL,
  password_algo     TEXT    NOT NULL DEFAULT 'argon2id'
                            CHECK (password_algo IN ('argon2id','bcrypt')),
  full_name         TEXT    NOT NULL,
  document_id       TEXT,
  role              TEXT    NOT NULL CHECK (role IN ('admin','teacher','student')),
  status            TEXT    NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active','suspended','pending_verification')),
  failed_logins     INTEGER NOT NULL DEFAULT 0,
  locked_until      TEXT,
  last_login_at     TEXT,
  is_legacy         INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_users_role ON users(role, status);

CREATE TABLE terms (
  id          INTEGER PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  starts_on   TEXT NOT NULL,
  ends_on     TEXT NOT NULL,
  is_active   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE courses (
  id              INTEGER PRIMARY KEY,
  term_id         INTEGER NOT NULL REFERENCES terms(id) ON DELETE RESTRICT,
  teacher_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  code            TEXT    NOT NULL,
  name            TEXT    NOT NULL,
  description     TEXT,
  grade_scale_min REAL    NOT NULL DEFAULT 0.0,
  grade_scale_max REAL    NOT NULL DEFAULT 5.0,
  passing_grade   REAL    NOT NULL DEFAULT 3.0,
  archived_at     TEXT,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (term_id, code),
  CHECK (grade_scale_max > grade_scale_min),
  CHECK (passing_grade BETWEEN grade_scale_min AND grade_scale_max)
);

CREATE INDEX idx_courses_teacher ON courses(teacher_id, archived_at);

CREATE TABLE course_groups (
  id            INTEGER PRIMARY KEY,
  course_id     INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name          TEXT    NOT NULL,
  enroll_code   TEXT    NOT NULL UNIQUE,
  enroll_open   INTEGER NOT NULL DEFAULT 1,
  max_students  INTEGER,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_groups_course ON course_groups(course_id);

CREATE TABLE enrollments (
  id              INTEGER PRIMARY KEY,
  course_group_id INTEGER NOT NULL REFERENCES course_groups(id) ON DELETE CASCADE,
  student_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status          TEXT    NOT NULL DEFAULT 'active'
                          CHECK (status IN ('active','withdrawn')),
  enrolled_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (course_group_id, student_id)
);

CREATE INDEX idx_enrollments_student ON enrollments(student_id, status);
