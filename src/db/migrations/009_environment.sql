-- ============================================================
-- 009_environment.sql — Entorno y disuasion (Fase 2D)
-- ============================================================
--
-- Cuatro medidas que NO impiden hacer trampa, sino que la encarecen o la
-- vuelven atribuible. Esa distincion importa: ninguna columna de aqui produce
-- prueba de fraude por si sola. Ver EVALUACION_ANTITRAMPAS.md §7.5 y §7.7.
--
--   1. Safe Exam Browser  -> las columnas ya existen desde 003. Faltaba el
--                            estado por intento: si se verifico y con que.
--   2. Declaracion        -> aceptacion explicita antes de empezar. Es ademas
--                            un requisito legal: monitorear sin avisar
--                            incumple la Ley 1581 de 2012.
--   3. Marca de agua      -> visible (disuade la captura) e invisible (la
--                            vuelve atribuible si igual ocurre).
--   4. Items canario      -> un item que no puntua y cuya clave correcta
--                            DIFIERE entre estudiantes.

/* ---------------- Configuracion de la evaluacion ---------------- */

ALTER TABLE assessments ADD COLUMN require_declaration INTEGER NOT NULL DEFAULT 1;

-- 'none'    sin marca
-- 'visible' superpone nombre y hora en pantalla: disuade la foto
-- 'both'    ademas marca invisible en los enunciados: vuelve atribuible la fuga
ALTER TABLE assessments ADD COLUMN watermark_mode TEXT NOT NULL DEFAULT 'visible';

-- Cuantos items canario insertar. 0 = ninguno. Mas de 2 desperdicia preguntas:
-- el canario ocupa un espacio del examen y no mide nada del estudiante.
ALTER TABLE assessments ADD COLUMN canary_count INTEGER NOT NULL DEFAULT 0;

/* ---------------- Estado por intento ---------------- */

-- Cuando acepto la declaracion. NULL = no ha aceptado, y sin esto no hay items.
ALTER TABLE attempts ADD COLUMN declaration_accepted_at TEXT;

-- Que texto acepto exactamente. Se guarda el hash y no el texto porque el
-- texto es el mismo para todos y ocuparia 26 veces lo mismo; el hash basta
-- para demostrar QUE version acepto si mas adelante se reescribe.
ALTER TABLE attempts ADD COLUMN declaration_hash TEXT;

-- Resultado de la verificacion de SEB al arrancar el intento:
-- NULL = no se exigia | 'verified' | 'missing' | 'mismatch'
ALTER TABLE attempts ADD COLUMN seb_status TEXT
     CHECK (seb_status IS NULL OR seb_status IN ('verified','missing','mismatch'));

-- Semilla de la marca invisible. Distinta de attempts.question_order y de la
-- semilla de parametrizacion a proposito: si la marca se dedujera de la semilla
-- de los items, conocer un enunciado permitiria falsificar la marca de otro.
ALTER TABLE attempts ADD COLUMN watermark_seed TEXT;

/* ---------------- Items canario ---------------- */

-- Un canario ocupa una fila de attempt_items como cualquier otro item, pero
-- no suma al maximo ni al puntaje. Marcarlo aqui —y no deducirlo del puntaje
-- 0— evita confundirlo con una pregunta que la docente puso sin valor.
ALTER TABLE attempt_items ADD COLUMN is_canary INTEGER NOT NULL DEFAULT 0;

-- Clave correcta de ESTE estudiante para el canario. Redundante con
-- correct_key, y a proposito: correct_key se usa para calificar y el canario
-- no califica. Separarlas evita que un cambio en el calificador altere la
-- deteccion, y viceversa.
ALTER TABLE attempt_items ADD COLUMN canary_variant TEXT;

/*
 * Coincidencias de canario.
 *
 * Se registra cuando un estudiante marca la variante que corresponde al canario
 * de OTRO. No es una acusacion automatica: dos estudiantes pueden coincidir por
 * azar, y por eso se guarda tambien la probabilidad de que ocurriera sin copia
 * (1/n opciones). Lo que hace util este registro es la coincidencia REPETIDA
 * entre el mismo par.
 */
CREATE TABLE canary_hits (
  id            INTEGER PRIMARY KEY,
  attempt_id    INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id   INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,

  chosen_key    TEXT NOT NULL,   -- lo que marco
  own_variant   TEXT NOT NULL,   -- lo que le correspondia
  matched_attempt_id INTEGER REFERENCES attempts(id) ON DELETE SET NULL,
  matched_student_id INTEGER REFERENCES users(id) ON DELETE SET NULL,

  -- Probabilidad de acertar la variante ajena por azar: 1/(numero de opciones).
  -- Guardarla obliga a leer el hallazgo con la cabeza fria.
  chance        REAL NOT NULL,

  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (attempt_id, question_id)
);

CREATE INDEX idx_canary_attempt ON canary_hits(attempt_id);
CREATE INDEX idx_canary_matched ON canary_hits(matched_attempt_id);
CREATE INDEX idx_attempts_declaration ON attempts(assessment_id, declaration_accepted_at);
