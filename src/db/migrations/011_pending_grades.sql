-- Notas importadas que todavia no tienen dueno en la plataforma.
--
-- Al subir las notas de un quiz en papel, parte de los estudiantes que lo
-- presentaron aun no se habian registrado. Sin este almacen la unica opcion
-- seria descartar esas filas y volver a importar el archivo mas tarde,
-- confiando en que alguien se acuerde.
--
-- Aqui la nota queda guardada tal como venia, atada a la evaluacion pero sin
-- estudiante. Cuando la persona se registre, se resuelve por nombre y pasa a
-- `manual_gradings` como cualquier otra.
--
-- `source_name` es el nombre TAL COMO APARECE EN EL ARCHIVO, sin normalizar:
-- es lo unico que permite volver a cruzarlo despues y, si el cruce falla, lo
-- unico que le dice a la docente de quien era esta nota.

CREATE TABLE pending_external_grades (
  id            INTEGER PRIMARY KEY,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  source_name   TEXT    NOT NULL,
  final_grade   REAL,
  feedback      TEXT,
  raw_json      TEXT,

  -- Se rellenan al resolverse; hasta entonces la fila esta a la espera.
  student_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  resolved_at   TEXT,

  created_at    TEXT NOT NULL DEFAULT (datetime('now')),

  -- Reimportar el mismo archivo no duplica filas.
  UNIQUE (assessment_id, source_name)
);

CREATE INDEX idx_pending_grades_unresolved
  ON pending_external_grades(assessment_id)
  WHERE resolved_at IS NULL;
