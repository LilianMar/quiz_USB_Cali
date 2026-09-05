# Plan de escalamiento — Plataforma Docente (USB Cali)

> De un quiz de una sola materia a una plataforma multi-materia con autenticación,
> módulos independientes y un libro de calificaciones auditable.

**Versión:** 1.0 · **Fecha:** 2026-07-27 · **Autora:** Lilian Maradiaga

---

## Índice

1. [Resumen ejecutivo](#1-resumen-ejecutivo)
2. [Diagnóstico del estado actual](#2-diagnóstico-del-estado-actual)
3. [Decisiones de arquitectura](#3-decisiones-de-arquitectura)
4. [Modelo de dominio y esquema de datos](#4-modelo-de-dominio-y-esquema-de-datos)
5. [Módulos funcionales](#5-módulos-funcionales)
6. [Diseño de la API](#6-diseño-de-la-api)
7. [Seguridad](#7-seguridad)
8. [Integridad académica](#8-integridad-académica)
9. [Estructura de carpetas](#9-estructura-de-carpetas)
10. [Plan por fases](#10-plan-por-fases)
11. [Migración de datos existentes](#11-migración-de-datos-existentes)
12. [Pruebas y calidad](#12-pruebas-y-calidad)
13. [Despliegue y operación](#13-despliegue-y-operación)
14. [Riesgos y mitigaciones](#14-riesgos-y-mitigaciones)
15. [Bitácora de hallazgos](#15-bitácora-de-hallazgos)
16. [Anexos](#16-anexos)
17. [Arquitectura limpia y separación frontend/backend](#17-arquitectura-limpia-y-separación-frontendbackend)

---

## 1. Resumen ejecutivo

### 1.1 Qué se construye

Una plataforma web de apoyo docente, autoalojada, con cuatro módulos sobre un núcleo común
de **cursos, matrículas y periodos académicos**:

| Módulo | Propósito |
|---|---|
| **M0 · Núcleo** | Cuentas, roles, materias, grupos, periodos, matrícula de estudiantes |
| **M1 · Quices** | Bancos de preguntas por materia, quices configurables, intentos con control de integridad |
| **M2 · Evaluación diagnóstica** | Generador de diagnósticos de saberes previos, aplicación y reporte por grupo |
| **M3 · Calificación manual** | Evaluaciones en papel (100% manual) e híbridas (respuesta 20% / procedimiento 80%) |
| **M4 · Libro de calificaciones** | Consolidado por estudiante/grupo, exportación, trazabilidad |

### 1.2 Principios que guían el plan

1. **Nada de calificación en el cliente.** Hoy las respuestas correctas viajan al navegador y la nota
   la calcula el estudiante. Esto se elimina por completo (§8.1).
2. **Un solo modelo de identidad.** Hoy el estudiante es una cadena de texto escrita a mano.
   Pasa a ser una entidad matriculada con credenciales (§5.1).
3. **Modular pero monolítico.** Un solo proceso Node, módulos separados por límites claros
   de dominio. No microservicios: la escala no lo justifica y el costo operativo sería absurdo.
4. **Migraciones versionadas, datos en SQL.** Los archivos JSON no soportan concurrencia,
   integridad referencial ni consultas del libro de calificaciones.
5. **Sin paso de build en el frontend.** JS moderno con módulos ES nativos. Mantenible por
   una sola persona en 2028 sin arqueología de dependencias.
6. **Auditable.** Toda modificación de nota queda registrada con quién, cuándo y valor anterior.
   Esto no es opcional: es la defensa ante una reclamación estudiantil.

### 1.3 Esfuerzo estimado

| Fase | Alcance | Estimación |
|---|---|---|
| F0 | Cimientos: SQLite, migraciones, endurecimiento de seguridad | 3–4 días |
| F1 | M0 Núcleo: auth, cursos, matrículas | 4–5 días |
| F2 | M1 Quices multi-materia con integridad completa ([detalle](EVALUACION_ANTITRAMPAS.md#11-backlog-priorizado)) | ~17 días |
| F3 | M3 Calificación manual (ambos escenarios) | 5–6 días |
| F4 | M2 Diagnósticos integrados | 3–4 días |
| F5 | M4 Libro de calificaciones y reportes | 3–4 días |
| F6 | Endurecimiento final, pruebas, despliegue | 3 días |
| | **Total** | **~38–44 días de trabajo efectivo** |

Cada fase termina en un estado desplegable y usable. Si el semestre empieza antes de terminar,
las fases F0–F2 ya cubren lo que hoy hace la herramienta, mejor.

---

## 2. Diagnóstico del estado actual

### 2.1 Lo que existe y funciona

- `server.js` — API Express de ~325 líneas: sesión de admin con bcrypt, envío de
  resultados, lista de aprobación de estudiantes, exportación CSV.
- [public/app.js](reference/legacy/app.js.old) — motor del quiz: aleatorización, temporizador, detección de
  pérdida de foco/visibilidad/pantalla completa, flujo de aprobación previa.
- [reference/legacy/questions.js.old](reference/legacy/questions.js.old) — banco de ~370 líneas dividido por nivel
  (`facil`, y los demás niveles previstos).
- [reference/diagnostico_saberes_previos.html](reference/diagnostico_saberes_previos.html) —
  generador de diagnósticos de 1074 líneas: 12 generadores de ítems matemáticos
  (`genFactNegativos`, `genFactFracciones`, `genFactPotencias`, …), plantillas para selección
  múltiple / verdadero-falso / gamificado, detección de dominio por palabras clave y un
  resolvedor con retroalimentación.
- `data/*.json` — 2 aprobaciones y ~N resultados reales del 26 de mayo y 2 de junio de 2026.

**Esto se conserva.** El generador de diagnósticos y el banco de preguntas son el activo
intelectual del proyecto; el plan los envuelve, no los reemplaza.

### 2.2 Hallazgos críticos de seguridad

Ordenados por severidad. Todos se cierran en la Fase 0 o en la fase que corresponda.

> **Nota (Fase 0 completada).** Esta sección es la foto del punto de partida y no
> se modifica. Las referencias a `server.js` apuntan al archivo original, que se
> retiró al portarlo a `src/`; queda una copia local sin versionar en
> `reference/legacy/server.js.old` y el original en el commit `722dcc3`.
> Lo descubierto **después** del diagnóstico está en la
> [§15 Bitácora de hallazgos](#15-bitácora-de-hallazgos).

| # | Hallazgo | Ubicación | Impacto |
|---|---|---|---|
| **C1** | **Las respuestas correctas se sirven al navegador.** `answerIndex` está en un archivo estático público. Cualquier estudiante abre DevTools → `questions.js` y ve todas las respuestas. | [reference/legacy/questions.js.old](reference/legacy/questions.js.old) servido por `express.static` en `server.js:31` | Invalida por completo la calificación |
| **C2** | **El cliente reporta su propia nota.** `/api/submit` acepta `correctAnswers` y `totalQuestions` del cuerpo de la petición sin verificar nada. Un `fetch` desde la consola otorga 5.0. | `server.js:120-165` | Invalida por completo la calificación |
| **C3** | **Contraseña de administrador por defecto en el código.** Hash de `admin123` embebido como *fallback*; si `ADMIN_PASSWORD_HASH` no está definida, el panel docente se abre con una contraseña pública en el repositorio. | `server.js:14` | Toma de control total del panel |
| **C4** | **Secreto de sesión por defecto en el código.** `"your-secret-key-change-in-production"` permite falsificar cookies de sesión firmadas. | `server.js:15` | Suplantación de la sesión docente |
| **C5** | **Sin autenticación en los endpoints de estudiante.** `/api/submit`, `/api/register-arrival` y `/api/check-approval` son anónimos y la identidad es texto libre. Un estudiante puede enviar notas a nombre de otro o borrar su turno. | `server.js:120`, `server.js:212`, `server.js:301` | Suplantación de identidad, notas falsas |
| **A1** | **Sesiones en MemoryStore.** El almacén por defecto de `express-session` pierde todas las sesiones al reiniciar y tiene fuga de memoria documentada; no es apto para producción. | `server.js:19-30` | Cierre de sesión en medio de un examen |
| **A2** | **Sin CSRF.** Todos los `POST` mutan estado con una cookie de sesión y sin token. Una página externa puede aprobar/rechazar estudiantes con la sesión docente activa. | Todos los `POST` | Acciones no autorizadas |
| **A3** | **Sin límite de intentos de inicio de sesión.** `/api/admin-login` acepta peticiones ilimitadas: fuerza bruta trivial. | `server.js:94` | Adivinación de la contraseña |
| **A4** | **Escrituras JSON con condición de carrera.** `readResults()` → `push` → `writeResults()` sin bloqueo. Dos envíos simultáneos (situación normal en un salón de 30 personas) pierden uno. | `server.js:45-63` | **Pérdida silenciosa de notas** |
| **A5** | **Sin cabeceras de seguridad.** Falta `helmet`: sin CSP, sin `X-Content-Type-Options`, sin `Referrer-Policy`. | `server.js` | XSS, filtrado de referente |
| **A6** | **Cookie sin `sameSite`.** Habilita el vector de A2 entre sitios. | `server.js:24-28` | CSRF entre sitios |
| **M1** | **PII de estudiantes rumbo al repositorio.** `.gitignore` excluye `data/results.json` pero **no** `data/approvals.json`, que contiene nombres completos reales. | [.gitignore](.gitignore) | Fuga de datos personales (Ley 1581 de 2012) |
| **M2** | **Sin registro de auditoría.** No hay forma de responder «¿quién cambió esta nota y cuándo?». | — | Indefensión ante reclamaciones |
| **M3** | **Errores genéricos sin registro.** Los `catch` devuelven un mensaje y descartan la excepción: los fallos en producción son invisibles. | Todo el archivo | Depuración imposible |

### 2.3 Limitaciones funcionales

- **Una sola materia.** No existe el concepto de curso, grupo ni periodo académico.
- **Un solo banco de preguntas** cargado globalmente desde un archivo estático.
- **El generador de diagnósticos está aislado**: HTML suelto con estado en `localStorage`,
  sin conexión con la plataforma ni con los estudiantes.
- **Sin calificación manual** de ningún tipo.
- **Sin histórico**: los resultados son una lista plana sin curso, sin evaluación, sin periodo.

---

## 3. Decisiones de arquitectura

### 3.1 Pila tecnológica

| Capa | Elección | Justificación |
|---|---|---|
| Runtime | **Node.js 20 LTS** | Ya en uso; soporte hasta 2026-04. Fijar en `engines`. |
| Framework HTTP | **Express 4** (continuidad) | Ya en uso; migrar a Fastify no aporta a esta escala. |
| Base de datos | **SQLite + `better-sqlite3`** (modo WAL) | Un archivo, cero servidor, transacciones ACID reales, API síncrona (sin *callback hell*). Resuelve A4. Soporta con holgura decenas de miles de intentos. |
| Migraciones | **Archivos SQL numerados + runner propio** (~60 líneas) | Sin dependencia pesada; `schema_migrations` como tabla de control. |
| Validación | **Zod** | Esquemas declarativos en el límite de la API; un solo lugar donde validar. |
| Contraseñas | **`@node-rs/argon2`** (Argon2id) | Recomendación OWASP actual. Se conserva `bcryptjs` para verificar hashes antiguos y re-hashear al iniciar sesión. |
| Sesiones | **`express-session` + `connect-sqlite3`** | Resuelve A1 sin añadir Redis. |
| Cabeceras | **`helmet`** con CSP explícita | Resuelve A5. |
| CSRF | **Token sincronizador propio** (~40 líneas) o `csrf-csrf` | Resuelve A2. |
| Límite de tasa | **`express-rate-limit`** | Resuelve A3. |
| Subida de archivos | **`multer`** con almacenamiento en disco fuera de `public/` | Procedimientos escaneados (§5.4). |
| Registro | **`pino`** + `pino-http` | Resuelve M3; JSON estructurado, rotación por `logrotate`. |
| Pruebas | **`node:test` + `supertest`** | Cero dependencias nuevas de peso. |
| Frontend | **JS con módulos ES nativos, sin build** | Mantenibilidad a largo plazo por una persona. |

> **Nota sobre PostgreSQL.** SQLite es la elección correcta para 1 docente y ~200 estudiantes
> concurrentes como máximo. La capa de repositorios (§9) aísla el SQL, de modo que migrar a
> Postgres más adelante toca ~8 archivos y no la lógica de negocio. No lo hagas ahora.

### 3.2 Arquitectura en capas

```
┌──────────────────────────────────────────────────────────┐
│  Navegador — módulos ES, sin build                       │
│  /app/estudiante/*        /app/docente/*                 │
└────────────────────────┬─────────────────────────────────┘
                         │ HTTPS + cookie de sesión + token CSRF
┌────────────────────────▼─────────────────────────────────┐
│  src/routes/       Encaminamiento + validación Zod        │
│                    Sin lógica de negocio                  │
├──────────────────────────────────────────────────────────┤
│  src/middleware/   auth · rbac · csrf · rateLimit ·       │
│                    errorHandler · audit                   │
├──────────────────────────────────────────────────────────┤
│  src/services/     Lógica de negocio y reglas de cálculo  │
│                    de notas. Único lugar donde se decide. │
├──────────────────────────────────────────────────────────┤
│  src/repositories/ SQL. Único lugar que conoce la BD.     │
├──────────────────────────────────────────────────────────┤
│  SQLite (WAL)  ·  storage/uploads/ (fuera del webroot)    │
└──────────────────────────────────────────────────────────┘
```

**Regla dura:** una ruta nunca escribe SQL; un repositorio nunca decide reglas de negocio.
Esto es lo que permite probar el cálculo de notas sin levantar el servidor.

### 3.3 Decisiones pendientes de confirmar

He asumido lo siguiente. Si algo no coincide, dímelo y ajusto el plan antes de codificar:

| # | Supuesto | Alternativa |
|---|---|---|
| D1 | **Escala de notas 0.0–5.0** con 2 decimales, aprobado ≥ 3.0 (estándar colombiano). | Configurable por curso desde el inicio. |
| D2 | **Los estudiantes tienen cuenta** con correo institucional + contraseña, y se autoinscriben a un curso con un código de matrícula que tú generas. | Alternativa ligera: acceso por *magic link* enviado por correo, sin contraseña. |
| D3 | **Despliegue en un VPS con dominio propio y HTTPS**, accesible desde internet. | Si es solo en red local del aula, la superficie de ataque baja mucho y se puede simplificar §7. |
| D4 | **Un solo docente** (tú) como administrador. El modelo soporta varios docentes desde el diseño, pero la interfaz no priorizará ese caso. | Multi-docente completo con permisos por curso. |
| D5 | **El procedimiento escaneado lo sube el docente** (tu escenario). El modelo permite además la subida por el estudiante con verificación docente, desactivada por defecto. | Activar subida por estudiante desde F3. |
| D6 | Los datos son de estudiantes universitarios en Colombia → aplica la **Ley 1581 de 2012** (Habeas Data). El plan incluye aviso de privacidad y política de retención. | — |

---

## 4. Modelo de dominio y esquema de datos

### 4.1 Diagrama de entidades

```mermaid
erDiagram
    users ||--o{ enrollments : "se matricula"
    users ||--o{ courses : "dicta"
    terms ||--o{ courses : "agrupa"
    courses ||--o{ course_groups : "tiene"
    course_groups ||--o{ enrollments : "contiene"
    courses ||--o{ question_banks : "posee"
    question_banks ||--o{ questions : "contiene"
    questions ||--o{ question_options : "ofrece"
    courses ||--o{ assessments : "define"
    assessments ||--o{ assessment_questions : "selecciona"
    assessments ||--o{ attempts : "recibe"
    attempts ||--o{ attempt_answers : "registra"
    attempts ||--o{ proctor_events : "audita"
    assessments ||--o{ rubrics : "evalúa con"
    rubrics ||--o{ rubric_criteria : "compone"
    assessments ||--o{ manual_gradings : "califica"
    manual_gradings ||--o{ criterion_scores : "detalla"
    manual_gradings ||--o{ attachments : "evidencia"
    users ||--o{ audit_log : "genera"
```

### 4.2 Esquema SQL

Migración inicial. Todas las claves foráneas con `ON DELETE` explícito; `PRAGMA foreign_keys = ON`
activado en cada conexión.

```sql
-- ============================================================
-- 001_core.sql — Identidad, cursos y matrículas
-- ============================================================

CREATE TABLE users (
  id                INTEGER PRIMARY KEY,
  email             TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash     TEXT    NOT NULL,
  full_name         TEXT    NOT NULL,
  document_id       TEXT,                        -- cédula/código estudiantil, opcional
  role              TEXT    NOT NULL CHECK (role IN ('admin','teacher','student')),
  status            TEXT    NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active','suspended','pending_verification')),
  failed_logins     INTEGER NOT NULL DEFAULT 0,
  locked_until      TEXT,                        -- ISO-8601; bloqueo temporal tras N fallos
  password_algo     TEXT    NOT NULL DEFAULT 'argon2id',
  last_login_at     TEXT,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_users_role ON users(role, status);

-- Periodos académicos: 2026-1, 2026-2, …
CREATE TABLE terms (
  id          INTEGER PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,              -- '2026-2'
  name        TEXT NOT NULL,
  starts_on   TEXT NOT NULL,
  ends_on     TEXT NOT NULL,
  is_active   INTEGER NOT NULL DEFAULT 1
);

-- Materias
CREATE TABLE courses (
  id              INTEGER PRIMARY KEY,
  term_id         INTEGER NOT NULL REFERENCES terms(id) ON DELETE RESTRICT,
  teacher_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  code            TEXT    NOT NULL,              -- 'MAT-101'
  name            TEXT    NOT NULL,              -- 'Matemáticas Fundamentales'
  description     TEXT,
  grade_scale_min REAL    NOT NULL DEFAULT 0.0,
  grade_scale_max REAL    NOT NULL DEFAULT 5.0,
  passing_grade   REAL    NOT NULL DEFAULT 3.0,
  archived_at     TEXT,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (term_id, code)
);

-- Grupos/secciones dentro de una materia
CREATE TABLE course_groups (
  id            INTEGER PRIMARY KEY,
  course_id     INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name          TEXT    NOT NULL,                -- 'Grupo 1 — Martes 7am'
  enroll_code   TEXT    NOT NULL UNIQUE,         -- código de autoinscripción, aleatorio
  enroll_open   INTEGER NOT NULL DEFAULT 1,
  max_students  INTEGER,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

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
```

```sql
-- ============================================================
-- 002_questions.sql — Bancos de preguntas por materia
-- ============================================================

CREATE TABLE question_banks (
  id          INTEGER PRIMARY KEY,
  course_id   INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,                  -- 'Trigonometría — Unidad 1'
  description TEXT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE questions (
  id             INTEGER PRIMARY KEY,
  bank_id        INTEGER NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
  type           TEXT    NOT NULL
                         CHECK (type IN ('multiple_choice','true_false','numeric','open')),
  difficulty     TEXT    NOT NULL DEFAULT 'medio'
                         CHECK (difficulty IN ('facil','medio','dificil')),
  topic          TEXT,                            -- para filtrar y para el reporte por tema
  learning_goal  TEXT,                            -- objetivo de aprendizaje asociado
  stem           TEXT    NOT NULL,                -- enunciado
  explanation    TEXT,                            -- retroalimentación, nunca se envía antes de responder
  correct_numeric REAL,                           -- para type='numeric'
  numeric_tolerance REAL DEFAULT 0,
  points         REAL    NOT NULL DEFAULT 1.0,
  is_active      INTEGER NOT NULL DEFAULT 1,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_questions_bank ON questions(bank_id, is_active, difficulty);

CREATE TABLE question_options (
  id          INTEGER PRIMARY KEY,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label       TEXT    NOT NULL,
  is_correct  INTEGER NOT NULL DEFAULT 0,        -- NUNCA sale al cliente antes de calificar
  position    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_options_question ON question_options(question_id);
```

```sql
-- ============================================================
-- 003_assessments.sql — Evaluaciones (los 3 módulos comparten esta tabla)
-- ============================================================

CREATE TABLE assessments (
  id                INTEGER PRIMARY KEY,
  course_id         INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  course_group_id   INTEGER REFERENCES course_groups(id) ON DELETE CASCADE, -- NULL = todos los grupos

  kind              TEXT NOT NULL CHECK (kind IN ('quiz','diagnostic','manual','hybrid')),
  --  quiz       → M1: en línea, autocalificado
  --  diagnostic → M2: en línea, no sumativo por defecto
  --  manual     → M3 escenario A: 100% en papel
  --  hybrid     → M3 escenario B: respuesta en línea 20% + procedimiento a mano 80%

  title             TEXT NOT NULL,
  instructions      TEXT,
  status            TEXT NOT NULL DEFAULT 'draft'
                         CHECK (status IN ('draft','scheduled','open','closed','archived')),

  -- Ponderación (solo aplica a kind='hybrid'; ver §5.4)
  answer_weight     REAL NOT NULL DEFAULT 0.20 CHECK (answer_weight BETWEEN 0 AND 1),
  procedure_weight  REAL NOT NULL DEFAULT 0.80 CHECK (procedure_weight BETWEEN 0 AND 1),
  missing_procedure_policy TEXT NOT NULL DEFAULT 'zero_procedure'
                         CHECK (missing_procedure_policy IN ('zero_procedure','hold','void_attempt')),

  -- Configuración de aplicación en línea
  duration_minutes  INTEGER,
  opens_at          TEXT,
  closes_at         TEXT,
  max_attempts      INTEGER NOT NULL DEFAULT 1,
  shuffle_questions INTEGER NOT NULL DEFAULT 1,
  shuffle_options   INTEGER NOT NULL DEFAULT 1,
  require_approval  INTEGER NOT NULL DEFAULT 0,  -- lista de llegada, comportamiento actual
  max_violations    INTEGER NOT NULL DEFAULT 5,

  -- Integridad: ver EVALUACION_ANTITRAMPAS.md §9
  require_seb       INTEGER NOT NULL DEFAULT 0,  -- exige Safe Exam Browser
  seb_config_key    TEXT,
  requires_defense  INTEGER NOT NULL DEFAULT 0,  -- sustentación en clase obligatoria
  defense_policy    TEXT NOT NULL DEFAULT 'confirm'
                         CHECK (defense_policy IN ('confirm','weighted')),
  defense_sample_pct INTEGER NOT NULL DEFAULT 25,
  partial_factor    REAL NOT NULL DEFAULT 0.7,

  show_feedback     TEXT NOT NULL DEFAULT 'after_close'
                         CHECK (show_feedback IN ('never','immediate','after_submit','after_close')),

  -- Peso en la nota final del curso
  weight_in_course  REAL NOT NULL DEFAULT 0,

  created_by        INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now')),

  CHECK (kind <> 'hybrid' OR abs(answer_weight + procedure_weight - 1.0) < 0.001)
);
CREATE INDEX idx_assessments_course ON assessments(course_id, status, kind);

-- Selección de preguntas: fija o por regla (n preguntas de tal banco/dificultad)
CREATE TABLE assessment_questions (
  id            INTEGER PRIMARY KEY,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  question_id   INTEGER NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
  position      INTEGER NOT NULL DEFAULT 0,
  points        REAL,                             -- anula questions.points si no es NULL
  UNIQUE (assessment_id, question_id)
);

CREATE TABLE assessment_rules (
  id            INTEGER PRIMARY KEY,
  assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  bank_id       INTEGER NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
  difficulty    TEXT,
  topic         TEXT,
  count         INTEGER NOT NULL CHECK (count > 0)
);
```

```sql
-- ============================================================
-- 004_attempts.sql — Intentos en línea
-- ============================================================

CREATE TABLE attempts (
  id             INTEGER PRIMARY KEY,
  assessment_id  INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL DEFAULT 1,

  status         TEXT NOT NULL DEFAULT 'in_progress'
                      CHECK (status IN ('pending_approval','in_progress','submitted',
                                        'auto_submitted','provisional','voided')),
                      -- 'provisional': calificado pero pendiente de sustentación

  -- El servidor fija el orden y el reloj. El cliente no decide nada de esto.
  question_order TEXT NOT NULL,                   -- JSON: [12, 7, 30, …]
  option_orders  TEXT,                            -- JSON: {"12":[2,0,1,3], …}
  started_at     TEXT NOT NULL DEFAULT (datetime('now')),
  deadline_at    TEXT NOT NULL,                   -- started_at + duration; autoridad del tiempo
  submitted_at   TEXT,

  -- Resultados: calculados EXCLUSIVAMENTE en el servidor
  raw_score      REAL,                            -- puntos obtenidos
  max_score      REAL,                            -- puntos posibles
  answer_grade   REAL,                            -- escalado a 0–5

  violations     INTEGER NOT NULL DEFAULT 0,
  ip_hash        TEXT,                            -- SHA-256(ip + sal); nunca la IP en claro
  user_agent     TEXT,
  voided_reason  TEXT,

  UNIQUE (assessment_id, student_id, attempt_number)
);
CREATE INDEX idx_attempts_student ON attempts(student_id, assessment_id);

CREATE TABLE attempt_answers (
  id             INTEGER PRIMARY KEY,
  attempt_id     INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id    INTEGER NOT NULL REFERENCES questions(id) ON DELETE RESTRICT,
  option_id      INTEGER REFERENCES question_options(id) ON DELETE SET NULL,
  numeric_answer REAL,
  text_answer    TEXT,
  is_correct     INTEGER,                         -- lo escribe el servidor al calificar
  points_awarded REAL,
  answered_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (attempt_id, question_id)
);

CREATE TABLE proctor_events (
  id              INTEGER PRIMARY KEY,
  attempt_id      INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  type            TEXT NOT NULL,                  -- window_blur, visibility_hidden, fullscreen_exit…
  occurred_at     TEXT NOT NULL DEFAULT (datetime('now')),
  elapsed_seconds INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_proctor_attempt ON proctor_events(attempt_id);

-- Lista de llegada (generalización del sistema de aprobación actual)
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
```

```sql
-- ============================================================
-- 005_manual_grading.sql — Módulo 3: rúbricas, procedimientos, notas manuales
-- ============================================================

CREATE TABLE rubrics (
  id            INTEGER PRIMARY KEY,
  course_id     INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  description   TEXT,
  is_template   INTEGER NOT NULL DEFAULT 0,      -- reutilizable entre evaluaciones
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE rubric_criteria (
  id          INTEGER PRIMARY KEY,
  rubric_id   INTEGER NOT NULL REFERENCES rubrics(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,                     -- 'Planteamiento', 'Desarrollo algebraico'…
  description TEXT,
  max_points  REAL NOT NULL CHECK (max_points > 0),
  position    INTEGER NOT NULL DEFAULT 0
);

-- Vincula una rúbrica a una evaluación (manual o híbrida)
ALTER TABLE assessments ADD COLUMN rubric_id INTEGER REFERENCES rubrics(id) ON DELETE SET NULL;

-- Una fila por estudiante y evaluación manual/híbrida
CREATE TABLE manual_gradings (
  id              INTEGER PRIMARY KEY,
  assessment_id   INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_id      INTEGER REFERENCES attempts(id) ON DELETE SET NULL, -- solo en híbrida

  status          TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','in_review','graded','returned')),

  procedure_raw   REAL,                           -- puntos de rúbrica obtenidos
  procedure_max   REAL,                           -- puntos de rúbrica posibles
  procedure_grade REAL,                           -- escalado a 0–5
  answer_grade    REAL,                           -- copiado de attempts, o NULL en 100% manual
  final_grade     REAL,                           -- resultado de la fórmula (§5.4.3)
  formula_snapshot TEXT,                          -- JSON con los pesos aplicados en ese momento

  feedback        TEXT,
  graded_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  graded_at       TEXT,
  published_at    TEXT,                           -- visible para el estudiante desde aquí
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (assessment_id, student_id)
);
CREATE INDEX idx_manual_assessment ON manual_gradings(assessment_id, status);

CREATE TABLE criterion_scores (
  id                INTEGER PRIMARY KEY,
  manual_grading_id INTEGER NOT NULL REFERENCES manual_gradings(id) ON DELETE CASCADE,
  criterion_id      INTEGER NOT NULL REFERENCES rubric_criteria(id) ON DELETE CASCADE,
  points            REAL NOT NULL,
  comment           TEXT,
  UNIQUE (manual_grading_id, criterion_id)
);

-- Evidencia: fotos/PDF del procedimiento a mano
CREATE TABLE attachments (
  id                INTEGER PRIMARY KEY,
  manual_grading_id INTEGER NOT NULL REFERENCES manual_gradings(id) ON DELETE CASCADE,
  storage_key       TEXT NOT NULL UNIQUE,         -- UUID; nombre real en disco
  original_name     TEXT NOT NULL,                -- solo para mostrar; jamás para rutas
  mime_type         TEXT NOT NULL,
  size_bytes        INTEGER NOT NULL,
  sha256            TEXT NOT NULL,                -- deduplicación e integridad
  page_number       INTEGER,                      -- procedimientos de varias hojas
  uploaded_by       INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  uploaded_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_attachments_grading ON attachments(manual_grading_id);
```

```sql
-- ============================================================
-- 006_audit.sql — Trazabilidad
-- ============================================================

CREATE TABLE audit_log (
  id           INTEGER PRIMARY KEY,
  actor_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_role   TEXT,
  action       TEXT NOT NULL,                     -- 'grade.update', 'attempt.void', 'user.login'…
  entity_type  TEXT NOT NULL,
  entity_id    INTEGER,
  old_value    TEXT,                              -- JSON
  new_value    TEXT,                              -- JSON
  ip_hash      TEXT,
  occurred_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id, occurred_at);
CREATE INDEX idx_audit_actor  ON audit_log(actor_id, occurred_at);
```

> **Nota de diseño.** `manual_gradings` es la tabla clave del Módulo 3: la **misma** tabla
> sirve para el escenario 100% manual (con `attempt_id = NULL` y `answer_grade = NULL`) y
> para el híbrido (con `attempt_id` apuntando al intento en línea). La fórmula lee `kind`
> de la evaluación y aplica la regla correspondiente. Una sola ruta de código, dos escenarios.

---

## 5. Módulos funcionales

### 5.1 M0 · Núcleo: cuentas, cursos y matrículas

**Objetivo:** que «Karen Sofía Ramos» deje de ser una cadena de texto y pase a ser una
estudiante matriculada en un grupo de una materia de un periodo.

#### Roles y permisos

| Acción | admin | teacher | student |
|---|:---:|:---:|:---:|
| Gestionar periodos y usuarios | ✅ | ❌ | ❌ |
| Crear/editar sus materias y grupos | ✅ | ✅ | ❌ |
| Gestionar bancos y evaluaciones de sus materias | ✅ | ✅ | ❌ |
| Calificar y publicar notas | ✅ | ✅ | ❌ |
| Ver todas las notas de un curso | ✅ | ✅ (solo el suyo) | ❌ |
| Presentar evaluaciones | ❌ | ❌ | ✅ |
| Ver **solo sus propias** notas publicadas | — | — | ✅ |

La autorización se implementa en dos niveles y **ambos** se aplican:
1. **Rol** — middleware `requireRole('teacher')`.
2. **Pertenencia al recurso** — middleware `requireCourseAccess`, que verifica que el
   `course_id` del recurso solicitado pertenezca al docente autenticado o que el estudiante
   esté matriculado. Sin esto se tiene una IDOR: `/api/courses/7/grades` devolvería el curso
   de otro docente.

#### Flujo de matrícula

1. La docente crea el grupo → el sistema genera un `enroll_code` aleatorio de 8 caracteres
   (alfabeto sin ambigüedades: sin `0/O`, `1/l/I`).
2. La docente comparte el código en clase.
3. El estudiante se registra con correo institucional → verifica el correo → introduce el código.
4. La matrícula queda `active`. La docente puede revisar la lista y retirar matrículas erróneas.

**Por qué así:** evita que crees 200 cuentas a mano y evita el registro totalmente abierto.
El código de matrícula es el control de acceso al curso; se puede cerrar (`enroll_open = 0`)
después de la primera semana.

#### Entregables

- Registro, inicio de sesión, cierre de sesión, verificación de correo, recuperación de contraseña.
- CRUD de periodos, materias, grupos.
- Autoinscripción con código + gestión de la lista de matriculados.
- Importación de estudiantes por CSV (respaldo si el correo institucional falla).

---

### 5.2 M1 · Quices por materia

**Objetivo:** el motor actual de quices, multiplicado por materia y con la calificación
trasladada al servidor.

#### Cambios respecto de lo actual

| Hoy | Después |
|---|---|
| `questions.js` estático en `public/` | Preguntas en BD, agrupadas en bancos por materia |
| El cliente conoce `answerIndex` | El servidor nunca envía `is_correct` antes de calificar |
| El cliente envía `correctAnswers` | El cliente envía la **opción elegida**; el servidor califica |
| Aleatorización en el cliente | `question_order` y `option_orders` los fija el servidor al iniciar |
| Temporizador en el cliente | `deadline_at` en BD; el servidor rechaza envíos tardíos |
| Nivel `facil`/`medio`/`dificil` global | `difficulty` + `topic` + `learning_goal` por pregunta |
| Un solo quiz | Evaluaciones con ventana de apertura, intentos, pesos |

#### Ciclo de vida de un intento

```
[Estudiante abre el quiz]
        │
        ├─► ¿require_approval? ──sí──► attempt_approvals (pending)
        │                                    │ docente aprueba
        │◄───────────────────────────────────┘
        ▼
POST /api/attempts  ──► el servidor:
        1. verifica matrícula, ventana temporal e intentos restantes
        2. resuelve las preguntas (fijas o por regla)
        3. genera y guarda question_order y option_orders
        4. fija deadline_at = now + duration_minutes
        5. devuelve las preguntas SIN is_correct ni explanation
        ▼
PATCH /api/attempts/:id/answers  (autoguardado por pregunta)
        └─► si now > deadline_at → 409 y autoenvío
        ▼
POST /api/attempts/:id/submit  ──► el servidor:
        1. relee las respuestas DESDE LA BD (ignora todo lo del cuerpo)
        2. compara con question_options.is_correct
        3. calcula raw_score, max_score, answer_grade
        4. marca submitted; según show_feedback devuelve o no el detalle
```

El autoguardado por pregunta también resuelve un problema práctico: si al estudiante se le
cae el internet o se cierra el navegador, no pierde el intento.

#### Editor de preguntas

Interfaz docente para crear/editar preguntas con: enunciado, opciones, marca de correcta,
explicación, dificultad, tema, objetivo de aprendizaje y puntaje. Más:

- **Importar/exportar JSON** con el formato actual de `questions.js` (para no reescribir el banco).
- **Vista previa** tal como la ve el estudiante.
- **Duplicar** pregunta y banco entre materias.

---

### 5.3 M2 · Evaluación diagnóstica

**Objetivo:** integrar el generador de `reference/diagnostico_saberes_previos.html` al núcleo,
conservando toda su lógica de generación.

#### Estrategia de integración

El generador tiene ~600 líneas de lógica valiosa (generadores de ítems, plantillas, detección
de dominio). **Se extrae, no se reescribe:**

1. Aislar la lógica pura en `src/services/diagnostic/generator/` como módulos ES:
   `factGenerators.js`, `templates.js`, `domainDetection.js`, `generate.js`.
   Son funciones puras — entran objetivo/temática/tipo/cantidad, salen ítems.
2. **Se ejecutan en el servidor.** El cliente pide `POST /api/diagnostics/generate` y recibe
   ítems ya persistidos. Motivo: si la generación ocurre en el navegador, las respuestas
   correctas vuelven a estar del lado del estudiante (regresión de C1).
3. Los ítems generados se guardan como `questions` en un banco marcado
   `is_diagnostic = 1`, revisables y editables antes de publicar.
4. La aplicación al estudiante reutiliza **el mismo motor de intentos de M1**. Cero código duplicado.

#### Flujo docente

```
1. Configurar   → objetivo de aprendizaje, temática, tipo (mc/vf/gamificado), cantidad
2. Generar      → el servidor produce N ítems y los guarda como borrador
3. Revisar      → editar, eliminar o regenerar ítems individuales   ← paso NUEVO, clave
4. Publicar     → crear una assessment kind='diagnostic' para un grupo
5. Analizar     → reporte de saberes previos por tema y por objetivo
```

El paso 3 es la mejora más importante sobre la herramienta actual: la generación por
plantillas produce ítems aceptables pero no infalibles, y publicar sin revisar es riesgoso
frente a un grupo. Además marca el ítem como `reviewed_by`/`reviewed_at`.

#### Reporte diagnóstico

Como el diagnóstico es formativo, el valor está en el agregado, no en la nota individual:

- % de acierto **por tema** y **por objetivo de aprendizaje** para el grupo.
- Mapa de calor tema × estudiante para detectar quién necesita refuerzo.
- Lista de vacíos más frecuentes, ordenada, para planear la primera semana.
- Comparación diagnóstico inicial vs. final del periodo (mismo banco, dos aplicaciones).

Por defecto `weight_in_course = 0`: el diagnóstico informa, no castiga.

---

### 5.4 M3 · Calificación de evaluaciones manuales

El módulo con más reglas de negocio. Dos escenarios sobre el mismo modelo de datos.

#### 5.4.1 Escenario A — Evaluación 100% manual

Examen en papel, resuelto y calificado a mano. La plataforma es el registro y el respaldo.

```
1. Crear evaluación  kind='manual', asociar rúbrica, asignar a grupo
2. El sistema genera automáticamente una fila manual_gradings
   por cada estudiante matriculado, en estado 'pending'
3. Calificar: pantalla de trabajo por lote — un estudiante por vista, con
   navegación por teclado (↓ siguiente, ↑ anterior) para no perder ritmo
      · puntaje por criterio de rúbrica
      · comentario por criterio
      · adjuntar foto del examen (opcional, como respaldo)
4. Nota = (Σ puntos criterios / Σ max criterios) × 5.0
5. Publicar en bloque → los estudiantes ven nota y retroalimentación
```

Sin rúbrica configurada, la interfaz cae a un campo único de nota directa (0–5). Es el modo
más rápido, pensado para cuando ya calificaste en papel y solo estás transcribiendo.

#### 5.4.2 Escenario B — Evaluación híbrida (respuesta 20% / procedimiento 80%)

Este es tu caso: el estudiante responde en línea, pero la nota depende de que el
procedimiento hecho a mano respalde la respuesta.

```
FASE 1 — Aplicación en línea
  El estudiante presenta la evaluación con el motor de M1.
  El servidor calcula answer_grade (0–5).
  ⚠️ La nota NO se publica todavía: status='pending', published_at=NULL.

FASE 2 — Recolección del procedimiento
  Recoges las hojas físicas y subes las fotos/escaneos.
  · Subida masiva: arrastras 30 fotos, la interfaz te deja asignarlas por estudiante.
  · Varias páginas por estudiante (attachments.page_number).
  · La lista muestra en rojo quién no tiene procedimiento cargado.

FASE 3 — Verificación y calificación del procedimiento
  Pantalla dividida:
  ┌─────────────────────────┬──────────────────────────┐
  │  Imagen del             │  Respuestas del          │
  │  procedimiento          │  estudiante (en línea)    │
  │  (zoom, rotar,          │  con ✓/✗ del servidor     │
  │   página 1 de 3)        │                          │
  │                         │  Rúbrica del procedimiento│
  │                         │  ├ Planteamiento   _/2    │
  │                         │  ├ Desarrollo      _/4    │
  │                         │  ├ Justificación   _/2    │
  │                         │  └ Notación        _/2    │
  └─────────────────────────┴──────────────────────────┘
  Ves la respuesta y el procedimiento lado a lado: es exactamente la verificación
  que describes — que el resultado esté respaldado por el desarrollo a mano.

FASE 4 — Cálculo y publicación
  final_grade = 0.20 × answer_grade + 0.80 × procedure_grade
  Publicación individual o en bloque.
```

#### 5.4.3 Fórmula de calificación

Implementada en `src/services/grading/formula.js`, sin dependencias, y probada de forma unitaria:

```js
/**
 * Calcula la nota final de una evaluación manual o híbrida.
 * Todos los valores están en la escala del curso (por defecto 0–5).
 */
export function computeFinalGrade({ kind, answerGrade, procedureRaw, procedureMax,
                                    answerWeight, procedureWeight,
                                    missingProcedurePolicy, scaleMax }) {

  const hasProcedure = procedureRaw !== null && procedureMax > 0;

  const procedureGrade = hasProcedure
    ? round2((procedureRaw / procedureMax) * scaleMax)
    : null;

  // Escenario A: la nota es el procedimiento; no hay componente en línea.
  if (kind === 'manual') {
    return { procedureGrade, finalGrade: procedureGrade, status: hasProcedure ? 'graded' : 'pending' };
  }

  // Escenario B: ponderación 20/80.
  if (!hasProcedure) {
    switch (missingProcedurePolicy) {
      case 'hold':          // no publicar hasta recibir el procedimiento
        return { procedureGrade: null, finalGrade: null, status: 'pending' };
      case 'void_attempt':  // sin procedimiento, la evaluación se anula
        return { procedureGrade: 0, finalGrade: 0, status: 'graded' };
      case 'zero_procedure': // el 80% se pierde; se conserva el 20% de la respuesta
      default:
        return {
          procedureGrade: 0,
          finalGrade: round2(answerWeight * answerGrade),
          status: 'graded'
        };
    }
  }

  return {
    procedureGrade,
    finalGrade: round2(answerWeight * answerGrade + procedureWeight * procedureGrade),
    status: 'graded'
  };
}

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
```

**Decisiones incorporadas y por qué:**

- **Los pesos son por evaluación, no globales.** 20/80 es tu política actual, pero quedará
  como valor por defecto configurable. Un parcial y un taller pueden requerir 30/70.
- **`formula_snapshot` guarda los pesos aplicados.** Si cambias la política a mitad de
  semestre, las notas ya publicadas conservan la fórmula con la que se calcularon.
  Esto es lo que te protege ante una reclamación.
- **Política de procedimiento faltante explícita.** El caso «respondió en línea pero no
  entregó la hoja» es frecuente y necesita una regla escrita, no una decisión improvisada
  por estudiante. `zero_procedure` es el valor por defecto y el más justo: conserva el 20%
  ganado y pierde el 80% no evidenciado.
- **Publicación en dos pasos.** Calificar ≠ publicar. Permite terminar todo el grupo y
  liberar las notas de una sola vez, que es lo que evita comparaciones prematuras entre
  estudiantes.

#### 5.4.4 Manejo de archivos de procedimiento

Requisitos de seguridad (detalle completo en §7.6):

| Aspecto | Regla |
|---|---|
| Ubicación | `storage/uploads/{año}/{assessment_id}/` — **fuera** de `public/` |
| Nombre en disco | UUID v4; el nombre original solo se guarda como metadato |
| Tipos permitidos | `image/jpeg`, `image/png`, `image/webp`, `application/pdf` — validados por **contenido** (números mágicos), no por extensión ni por el `Content-Type` del cliente |
| Tamaño | 10 MB por archivo, 20 archivos por petición |
| Servido | Nunca como estático. Ruta `GET /api/attachments/:id` con verificación de autorización y `Content-Disposition: attachment` |
| Cabeceras | `X-Content-Type-Options: nosniff` y CSP `sandbox` en la respuesta |
| Integridad | SHA-256 al subir; detecta duplicados y corrupción |
| Normalización | Reescribir imágenes con `sharp` para eliminar metadatos EXIF (incluye ubicación GPS) y cualquier carga útil embebida |

---

### 5.5 M4 · Libro de calificaciones

**Objetivo:** responder «¿cómo va este estudiante?» y «¿cómo va el grupo?» sin abrir una hoja de cálculo.

- **Vista matriz** estudiante × evaluación, con la nota final ponderada por curso.
- **Nota definitiva** = Σ (nota_evaluación × weight_in_course), con validación de que los
  pesos del curso sumen 100% (advertencia visible si no).
- **Exportación CSV/XLSX** por grupo, lista para el sistema institucional.
- **Vista del estudiante**: solo sus notas publicadas, con la retroalimentación y el desglose
  20/80 cuando aplique. Transparencia sobre de dónde salió cada punto.
- **Estadísticas de grupo**: promedio, mediana, desviación, distribución, % de aprobación,
  ítems con más error (útil para replanear clase).
- **Historial de cambios** de cada nota, tomado de `audit_log`.

---

## 6. Diseño de la API

Convenciones: prefijo `/api/v1`, JSON en ambos sentidos, cookie de sesión + cabecera
`X-CSRF-Token` en toda mutación, errores con la forma
`{ error: { code, message, details? } }` y códigos HTTP correctos.

### Autenticación
```
POST   /api/v1/auth/register            público (rate-limited)
POST   /api/v1/auth/login               público (rate-limited, bloqueo progresivo)
POST   /api/v1/auth/logout              autenticado
GET    /api/v1/auth/me                  autenticado
POST   /api/v1/auth/verify-email        público con token
POST   /api/v1/auth/forgot-password     público (rate-limited, respuesta genérica)
POST   /api/v1/auth/reset-password      público con token de un solo uso
POST   /api/v1/auth/change-password     autenticado (exige contraseña actual)
GET    /api/v1/auth/csrf                autenticado
```

### Núcleo
```
GET    /api/v1/terms                                docente
CRUD   /api/v1/courses                              docente (propios)
CRUD   /api/v1/courses/:id/groups                   docente
GET    /api/v1/courses/:id/groups/:gid/students     docente
POST   /api/v1/enrollments/join       { enrollCode } estudiante
DELETE /api/v1/enrollments/:id                      docente
POST   /api/v1/courses/:id/students/import          docente (CSV)
```

### M1 · Quices
```
CRUD   /api/v1/courses/:id/banks                    docente
CRUD   /api/v1/banks/:id/questions                  docente
POST   /api/v1/banks/:id/questions/import           docente (JSON)
CRUD   /api/v1/courses/:id/assessments              docente
POST   /api/v1/assessments/:id/publish              docente
GET    /api/v1/assessments/:id/monitor              docente (intentos en vivo)

GET    /api/v1/my/assessments                       estudiante
POST   /api/v1/assessments/:id/attempts             estudiante → inicia intento
GET    /api/v1/attempts/:id                         estudiante (dueño) — SIN respuestas
PATCH  /api/v1/attempts/:id/answers                 estudiante — autoguardado
POST   /api/v1/attempts/:id/events                  estudiante — eventos de integridad
POST   /api/v1/attempts/:id/submit                  estudiante → califica el servidor
POST   /api/v1/attempts/:id/void                    docente — anular intento
```

### M2 · Diagnósticos
```
POST   /api/v1/courses/:id/diagnostics/generate     docente → genera y persiste borrador
GET    /api/v1/diagnostics/:id/items                docente
PATCH  /api/v1/diagnostics/:id/items/:itemId        docente — editar/aprobar ítem
POST   /api/v1/diagnostics/:id/items/:itemId/regenerate  docente
POST   /api/v1/diagnostics/:id/publish              docente → crea la assessment
GET    /api/v1/diagnostics/:id/report               docente — agregados por tema/objetivo
```

### M3 · Calificación manual
```
CRUD   /api/v1/courses/:id/rubrics                  docente
POST   /api/v1/assessments/:id/gradings/init        docente → crea filas para el grupo
GET    /api/v1/assessments/:id/gradings             docente — tablero con estados
GET    /api/v1/gradings/:id                         docente — detalle + adjuntos + respuestas
PUT    /api/v1/gradings/:id/scores                  docente → recalcula la nota
POST   /api/v1/gradings/:id/attachments             docente — multipart, máx 20 archivos
DELETE /api/v1/attachments/:id                      docente
GET    /api/v1/attachments/:id                      docente o estudiante dueño
POST   /api/v1/assessments/:id/gradings/publish     docente — publicación en bloque
```

### M4 · Calificaciones
```
GET    /api/v1/courses/:id/gradebook                docente
GET    /api/v1/courses/:id/gradebook.csv            docente
GET    /api/v1/courses/:id/statistics               docente
GET    /api/v1/my/grades                            estudiante — solo publicadas
GET    /api/v1/gradings/:id/history                 docente — desde audit_log
```

---

## 7. Seguridad

Cada control se mapea al hallazgo que cierra (§2.2) y al riesgo OWASP correspondiente.

### 7.1 Autenticación

| Control | Detalle |
|---|---|
| Hash de contraseña | **Argon2id**, `memoryCost=19456 KiB`, `timeCost=2`, `parallelism=1` (OWASP 2024). Re-hash automático de los hashes bcrypt heredados al iniciar sesión. |
| Política de contraseña | Mínimo 12 caracteres; se verifica contra la lista de las 10 000 más comunes. **Sin** exigencia de símbolos ni caducidad forzada (contraproducentes según NIST 800-63B). |
| Bloqueo | Retardo exponencial desde el 3er fallo; bloqueo de 15 min al 10º (`failed_logins`, `locked_until`). Cierra **A3**. |
| Enumeración de usuarios | Respuesta y tiempo idénticos existan o no la cuenta, en login y en recuperación. |
| Sin credenciales por defecto | El arranque **falla** si faltan `SESSION_SECRET` o el usuario administrador. Se elimina todo hash embebido. Cierra **C3** y **C4**. |
| Semilla del administrador | Comando `npm run seed:admin` que pide la contraseña por stdin y nunca la escribe en disco ni en el historial del shell. |
| 2FA (opcional, F6) | TOTP para cuentas docentes. Recomendado si el despliegue es público. |

### 7.2 Sesiones

```js
session({
  name: '__Host-sid',                  // prefijo __Host-: fija dominio y ruta
  secret: requireEnv('SESSION_SECRET'), // ≥32 bytes aleatorios; falla si no existe
  store: new SQLiteStore({ db: 'sessions.db', dir: './storage' }), // cierra A1
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: true,                      // siempre; en desarrollo, HTTPS local
    sameSite: 'lax',                   // cierra A6
    maxAge: 8 * 60 * 60 * 1000,
    path: '/'
  }
});
```

Además: **regeneración del id de sesión** al iniciar sesión y al cambiar de privilegio
(previene fijación de sesión), y destrucción de todas las sesiones al cambiar la contraseña.

### 7.3 Autorización

- `requireAuth` → hay sesión válida.
- `requireRole(...roles)` → el rol coincide.
- `requireCourseAccess` → **el recurso pertenece al usuario**. Se aplica a *todo* endpoint que
  reciba un id. Sin este middleware existe IDOR (OWASP A01) en prácticamente cada ruta. Cierra **C5**.
- Los datos del estudiante se filtran **en la consulta SQL**, no en el cliente:
  `WHERE student_id = ? AND published_at IS NOT NULL`.

### 7.4 Entrada, salida e inyección

- **Zod en toda entrada** (cuerpo, parámetros, cadena de consulta). Lo que no valida, no entra.
- **Sentencias preparadas exclusivamente.** Cero concatenación de SQL. `better-sqlite3`
  parametriza por diseño; prohibido construir SQL con plantillas de cadena.
- **Escape en el DOM del cliente**: `textContent`, nunca `innerHTML` con datos del servidor.
  El enunciado de una pregunta escrito por un docente no es confiable frente a XSS almacenado.
- **Inyección en CSV**: los valores que empiezan por `= + - @ TAB CR` se prefijan con `'`.
  Sin esto, un nombre como `=HYPERLINK(...)` ejecuta código al abrir el CSV en Excel.
  El código actual en `server.js:188-195` es vulnerable.

### 7.5 Cabeceras y CSRF

```js
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc:  ["'self'"],            // sin 'unsafe-inline': todo JS en archivos
      styleSrc:   ["'self'"],
      imgSrc:     ["'self'", 'blob:'],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
      objectSrc:  ["'none'"],
      baseUri:    ["'self'"],
      formAction: ["'self'"]
    }
  },
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
  referrerPolicy: { policy: 'same-origin' }
}));
```

Cierra **A5**. La CSP sin `unsafe-inline` obliga a eliminar los `onclick=` en línea que hoy
usa el generador de diagnósticos — se reemplazan por `addEventListener` durante la extracción (§5.3).

**CSRF** (cierra **A2**): token sincronizador por sesión, enviado en `X-CSRF-Token` y validado
con comparación en tiempo constante en todo `POST/PUT/PATCH/DELETE`. `sameSite=lax` es defensa
en profundidad, no sustituto.

### 7.6 Subida de archivos

Vector de ataque clásico y el punto más delicado del Módulo 3.

1. Límites de `multer`: `fileSize: 10MB`, `files: 20`, `fields: 50`.
2. Validación del **tipo real** leyendo los números mágicos del archivo (`file-type`),
   descartando extensión y `Content-Type` declarado.
3. Lista blanca estricta: JPEG, PNG, WebP, PDF. Nada más.
4. Nombre en disco = UUID v4. El `original_name` se guarda como texto y se escapa al mostrar;
   **jamás** participa en una ruta del sistema de archivos (previene travesía de directorios).
5. Almacenamiento en `storage/uploads/`, **fuera** del directorio servido estáticamente.
   Es la diferencia entre «una imagen» y «un endpoint que ejecuta lo que suban».
6. Reprocesamiento de imágenes con `sharp` → elimina EXIF (incluida ubicación GPS del celular)
   y cualquier carga útil embebida.
7. Los PDF se sirven solo como descarga, nunca embebidos; se renderiza una miniatura en su lugar.
8. Descarga por `GET /api/v1/attachments/:id` con verificación de autorización, `nosniff`,
   `Content-Disposition: attachment` y CSP `sandbox`.
9. Cuota por evaluación para evitar agotamiento de disco.

### 7.7 Límite de tasa

| Endpoint | Límite |
|---|---|
| `POST /auth/login` | 5 / 15 min por IP **y** 10 / hora por cuenta |
| `POST /auth/register`, `/forgot-password` | 3 / hora por IP |
| `POST /attempts/:id/submit` | 10 / min por usuario |
| `POST /gradings/:id/attachments` | 30 / hora por usuario |
| API general | 300 / min por sesión |

Con `trust proxy` configurado correctamente detrás del proxy inverso — mal configurado, el
límite por IP se puede eludir con una cabecera `X-Forwarded-For` falsa.

### 7.8 Registro y auditoría

- **`pino`** con JSON estructurado y **redacción** de campos sensibles (`password`, `token`, `cookie`).
- **Nunca** se registra el cuerpo completo de una petición de autenticación.
- **`audit_log`** obligatorio para: inicio/cierre de sesión, fallos de autenticación,
  creación y modificación de notas, publicación, anulación de intentos, cambios de matrícula,
  subida y borrado de adjuntos, cambios de rol.
- Las IP se guardan **hasheadas** con sal (`sha256(ip + APP_SALT)`): permite detectar patrones
  sin conservar datos personales innecesarios.
- Retención: registros de aplicación 90 días; auditoría, todo el periodo académico + 1 año.

### 7.9 Secretos y configuración

- Todo por variables de entorno, cargadas con `node --env-file=.env` (nativo en Node 20+).
- `.env` en `.gitignore`; `.env.example` versionado sin valores reales.
- **Validación de configuración al arrancar** con Zod: si falta o es inválida una variable
  requerida, el proceso termina con un mensaje claro. Nada de valores por defecto silenciosos.
- Rotación documentada de `SESSION_SECRET` (invalida todas las sesiones — hacerlo entre periodos).

### 7.10 Privacidad y datos personales

Aplica la **Ley 1581 de 2012** y el Decreto 1377 de 2013 (Colombia):

- **Corregir M1 de inmediato**: `.gitignore` debe excluir `data/` y `storage/` completos.
  `data/approvals.json` contiene nombres reales y hoy está a un `git add .` de quedar
  publicado de forma permanente en el historial.
- **Aviso de privacidad** en el registro: finalidad (evaluación académica), responsable
  (docente/institución), derechos del titular, tiempo de conservación.
- **Minimización**: no se pide más que correo, nombre y documento (opcional).
- **Derechos del titular**: exportación de los datos propios y solicitud de eliminación,
  desde el perfil del estudiante.
- **Retención**: anonimizar los datos de un periodo 2 años después de su cierre
  (`full_name` → `Estudiante #N`), conservando los agregados estadísticos.
- **Cifrado en reposo**: recomendado cifrar el volumen del servidor; el archivo SQLite y
  `storage/uploads/` contienen datos personales y evidencia académica.

### 7.11 Copias de respaldo

- `sqlite3 .backup` diario (respeta WAL, es consistente) + `tar` de `storage/uploads/`.
- Retención 30 días, con al menos una copia **fuera del servidor**.
- **Prueba de restauración documentada y ejecutada** antes del primer uso real.
  Una copia no verificada no es una copia.

---

## 8. Integridad académica

> ⚠️ **Esta sección quedó superada.** Como los quices serán 100% en línea, se hizo una
> auditoría dedicada del módulo: **[EVALUACION_ANTITRAMPAS.md](EVALUACION_ANTITRAMPAS.md)**.
> Ese documento reemplaza lo que sigue y amplía la Fase 2 de 5–6 a ~15 días. Lo de abajo
> se conserva como resumen del fundamento (Capa 0).

### 8.1 Lo que se corrige (crítico)

Las respuestas correctas **nunca** salen del servidor antes de calificar:

```js
// Lo que se envía al iniciar un intento
{ id, stem, type, options: [{ id, label }] }   // sin is_correct, sin explanation

// Lo que el estudiante envía
{ questionId, optionId }                        // sin nota, sin corrección

// La calificación ocurre solo aquí, leyendo de la BD
attemptService.submit(attemptId)
```

Cierra **C1** y **C2** — sin esto, ningún otro control anti-trampa tiene sentido.

### 8.2 Controles adicionales

| Control | Implementación |
|---|---|
| **Autoridad del tiempo en el servidor** | `deadline_at` en BD. Manipular el reloj del cliente no sirve; el envío tardío se rechaza y se autoenvía lo guardado. |
| **Orden fijado en el servidor** | `question_order` y `option_orders` se guardan al iniciar: recargar la página no reordena ni permite «pescar» variantes. |
| **Bancos grandes con selección por regla** | 15 preguntas tomadas de un banco de 60 → compartir respuestas entre compañeros deja de ser rentable. |
| **Eventos de integridad en el servidor** | Los eventos actuales de foco/visibilidad/pantalla completa se envían y persisten en `proctor_events`, no solo al final del intento. |
| **Correlación de sesión** | `ip_hash` + `user_agent` por intento: detecta a alguien presentando desde dos dispositivos. |
| **Tablero de monitoreo en vivo** | Quién está presentando, tiempo restante, violaciones acumuladas, en tiempo real durante el examen. |
| **Bloqueo del sistema de tiempo** | Detección de `Date` alterado comparando la deriva entre reloj del cliente y del servidor. |

**Límite honesto que ya documenta tu README y conviene mantener:** ningún navegador puede
impedir el cambio de pestaña o el uso de un segundo dispositivo. Estos controles **elevan el
costo y dejan evidencia**; no producen un examen inviolable. Para evaluación de alto riesgo,
la combinación híbrida del Módulo 3 —donde el procedimiento a mano vale el 80%— es una
defensa mucho más sólida que cualquier control del navegador. Es, de hecho, el argumento
pedagógico más fuerte de todo el diseño.

---

## 9. Estructura de carpetas

```
quiz/
├── src/
│   ├── server.js                    # composición y arranque
│   ├── app.js                       # ensamblado de Express
│   ├── config/
│   │   ├── env.js                   # validación Zod de variables de entorno
│   │   └── constants.js
│   ├── db/
│   │   ├── connection.js            # better-sqlite3, WAL, foreign_keys=ON
│   │   ├── migrate.js               # runner de migraciones
│   │   └── migrations/
│   │       ├── 001_core.sql
│   │       ├── 002_questions.sql
│   │       ├── 003_assessments.sql
│   │       ├── 004_attempts.sql
│   │       ├── 005_manual_grading.sql
│   │       └── 006_audit.sql
│   ├── middleware/
│   │   ├── auth.js  rbac.js  csrf.js  rateLimit.js
│   │   ├── validate.js  audit.js  errorHandler.js
│   ├── routes/
│   │   ├── index.js
│   │   ├── auth.routes.js       courses.routes.js    enrollments.routes.js
│   │   ├── banks.routes.js      assessments.routes.js attempts.routes.js
│   │   ├── diagnostics.routes.js gradings.routes.js   gradebook.routes.js
│   ├── services/
│   │   ├── auth/            password.js  session.js  tokens.js
│   │   ├── assessment/      builder.js   attempt.js  autoGrade.js
│   │   ├── grading/         formula.js   rubric.js   publish.js
│   │   ├── diagnostic/      generator/{factGenerators,templates,domainDetection,generate}.js
│   │   ├── storage/         upload.js    scan.js     serve.js
│   │   └── report/          gradebook.js statistics.js  csv.js
│   ├── repositories/        user. course. question. assessment. attempt.
│   │                        grading. attachment. audit.repo.js
│   ├── schemas/             *.schema.js        # Zod, compartidos por rutas y pruebas
│   └── lib/                 result.js  ids.js  dates.js  csvSafe.js  logger.js
├── public/
│   ├── index.html                   # portal / inicio de sesión
│   ├── assets/  css/  js/lib/
│   ├── student/                     # dashboard, quiz, diagnóstico, mis notas
│   └── teacher/                     # cursos, bancos, evaluaciones, calificar, libro
├── storage/                         # ← NO servido, NO versionado
│   ├── app.db  sessions.db  uploads/  backups/
├── tests/
│   ├── unit/                        # formula, autoGrade, csvSafe…
│   ├── integration/                 # rutas con supertest
│   ├── security/                    # authz, IDOR, CSRF, subidas
│   └── fixtures/
├── scripts/
│   ├── seed-admin.js  migrate-legacy-data.js  backup.sh
├── docs/
│   ├── PLAN.md (este archivo)  API.md  SECURITY.md  OPERACION.md  MANUAL_DOCENTE.md
├── .env.example  .gitignore  package.json  README.md
```

---

## 10. Plan por fases

Cada fase deja el sistema **desplegable y usable**. No hay «gran integración» al final.

> **Al cerrar cada fase:** revisar los criterios de aceptación y registrar en la
> [§15 Bitácora de hallazgos](#15-bitácora-de-hallazgos) lo que apareció durante
> la implementación — defectos nuevos, desviaciones del plan, decisiones tomadas
> sobre la marcha y deuda técnica asumida. Es el paso que evita que el plan se
> vuelva ficción a las dos fases.

### Fase 0 — Cimientos y seguridad (3–4 días)

> Puede ejecutarse hoy mismo y ya mejora la herramienta actual.

- [ ] `.gitignore` → `data/`, `storage/`, `.env`, `*.db` — **hacer primero** (M1). Verificado
      que `data/` aún no está versionado, así que no requiere reescritura de historial
- [ ] Estructura de carpetas y `src/` con configuración validada por Zod
- [ ] SQLite + runner de migraciones + `001`…`006`
- [ ] Eliminar credenciales por defecto; arranque que falla sin `SESSION_SECRET` (C3, C4)
- [ ] `connect-sqlite3`, cookies endurecidas, regeneración de sesión (A1, A6)
- [ ] `helmet` + CSP, CSRF, `express-rate-limit` (A2, A3, A5)
- [ ] `pino` + manejador de errores central (M3)
- [ ] `scripts/seed-admin.js`
- [ ] Migración de `data/*.json` → SQLite (§11)

**Criterio de aceptación:** el servidor no arranca sin configuración válida; los datos actuales
están en SQLite; C3, C4, A1, A2, A3, A5, A6 y M1 cerrados y verificados con pruebas.

### Fase 1 — M0 Núcleo (4–5 días)

- [ ] Tabla `users`, Argon2id, registro, login, verificación de correo, recuperación
- [ ] Middleware `requireAuth` / `requireRole` / `requireCourseAccess`
- [ ] CRUD de periodos, materias, grupos
- [ ] Autoinscripción con código + gestión de matriculados + importación CSV
- [ ] Interfaz: portal, panel docente, panel estudiante
- [ ] `audit_log` conectado a autenticación y matrículas

**Criterio de aceptación:** dos materias con grupos distintos; un estudiante matriculado en una
no puede ver nada de la otra (verificado con prueba de IDOR).

### Fase 2 — M1 Quices con integridad completa (~17 días)

Desglose completo en **[EVALUACION_ANTITRAMPAS.md §11](EVALUACION_ANTITRAMPAS.md#11-backlog-priorizado)**.
Resumen:

- **2A · Fundamento (5–6 d)** — bancos y editor, constructor de evaluaciones, calificación en
  servidor, reloj del servidor, persistencia y reanudación del intento, entrega escalonada,
  latido firmado, vinculación de sesión y dispositivo
- **2B · Ítems parametrizados (4–5 d)** — extraer los 12 generadores del diagnóstico,
  `attempt_items` con semilla determinista, 8–10 generadores de trigonometría nuevos
- **2C · Detección (3 d)** — latencia por ítem, panel de anomalías, contraste en línea vs.
  presencial, índice de errores compartidos, monitoreo en vivo
- **2D · Entorno y disuasión (2 d)** — Safe Exam Browser con verificación de Config Key,
  declaración de integridad, marcas de agua, ítems canario
- **2E · Sustentación en clase (2 d)** — estado `provisional`, tabla `defenses`, selección por
  muestreo (marcados + 25 % aleatorio), ficha de sustentación con ítems sonda

**Criterio de aceptación:** un estudiante con DevTools abierto y tiempo ilimitado no puede
obtener una nota superior a la que obtendría respondiendo; prueba automatizada que lo
demuestra. Dos estudiantes del mismo quiz reciben ítems con valores numéricos distintos.

### Fase 3 — M3 Calificación manual (5–6 días)

- [ ] Constructor de rúbricas + plantillas reutilizables
- [ ] Escenario A: creación por lote, pantalla de calificación rápida, publicación
- [ ] Escenario B: subida masiva de procedimientos con asignación por estudiante
- [ ] Vista dividida procedimiento ↔ respuestas + rúbrica
- [ ] `computeFinalGrade` con pruebas unitarias exhaustivas (§16.1)
- [ ] Almacenamiento seguro de archivos completo (§7.6)
- [ ] Publicación individual y en bloque + auditoría de cada cambio de nota

**Criterio de aceptación:** una evaluación híbrida de 30 estudiantes calificada de extremo a
extremo; la nota final coincide con el cálculo manual 0.2·R + 0.8·P en los 30 casos, incluidos
los de procedimiento faltante.

### Fase 4 — M2 Diagnósticos (3–4 días)

- [ ] Extraer la lógica del generador a módulos del servidor, con pruebas
- [ ] Endpoint de generación + persistencia como borrador
- [ ] Interfaz de revisión y edición de ítems antes de publicar
- [ ] Publicación reutilizando el motor de intentos de M1
- [ ] Reporte agregado por tema y objetivo de aprendizaje

**Criterio de aceptación:** un diagnóstico generado, revisado, aplicado a un grupo y con
reporte de vacíos por tema; los 12 generadores de ítems producen resultados correctos
(verificado con pruebas por generador).

### Fase 5 — M4 Libro de calificaciones (3–4 días)

- [ ] Matriz del libro + nota definitiva ponderada + validación de suma de pesos
- [ ] Exportación CSV/XLSX con protección contra inyección de fórmulas
- [ ] Vista del estudiante con desglose 20/80
- [ ] Estadísticas de grupo e ítems con más error
- [ ] Historial de cambios por nota

**Criterio de aceptación:** exportación que cuadra con el cálculo manual; un nombre que empieza
por `=` no ejecuta nada al abrir el archivo en Excel.

### Fase 6 — Endurecimiento y despliegue (3 días)

- [ ] Revisión de seguridad completa contra el checklist de §7
- [ ] Pruebas de carga: 40 intentos simultáneos (tamaño real de tu grupo)
- [ ] Copias automatizadas + **restauración probada**
- [ ] Proxy inverso, HTTPS, systemd, rotación de logs
- [ ] `MANUAL_DOCENTE.md` y guía breve para estudiantes
- [ ] Repaso de accesibilidad (contraste, navegación por teclado, etiquetas ARIA)
- [ ] 2FA para cuentas docentes (si el despliegue es público)

---

## 11. Migración de datos existentes

`scripts/migrate-legacy-data.js`, idempotente y sin pérdida:

1. Crear el periodo `2026-1` y la materia `Matemáticas Fundamentales` con un grupo.
2. Por cada nombre único en `results.json` y `approvals.json`, crear un usuario `student`
   con `status = 'pending_verification'`, correo sintético `legacy-{n}@pendiente.local`
   y contraseña aleatoria inutilizable. Se marcan `legacy = 1` para que reclames identidad
   luego. **Los nombres grupales** que aparecen en los datos actuales
   (`"Lau,sam y yosh"`, `"Pinzon, Rosales, Vargas"`) requieren decisión manual: el script
   los lista aparte en lugar de adivinar.
3. Crear una `assessment` histórica `kind='quiz'`, `status='archived'`.
4. Importar cada resultado como un `attempt` con `status='submitted'`, conservando
   `submittedAt`, `correctAnswers`, `totalQuestions`, `grade` y `violations`, y sus
   `proctor_events`.
5. Importar `approvals.json` como `attempt_approvals`.
6. Importar `public/questions.js` como banco `Trigonometría — Nivel fácil`, mapeando
   `answerIndex` → `question_options.is_correct`.
7. **Verificar**: contar filas origen vs. destino y comparar la suma de notas.
   El script falla y revierte si no coinciden.
8. Conservar `data/*.json` como `data/legacy-backup/` (fuera de git) hasta confirmar todo.

---

## 12. Pruebas y calidad

| Tipo | Alcance | Meta |
|---|---|---|
| **Unitarias** | `computeFinalGrade`, autocalificación, generadores de diagnóstico, `csvSafe`, fechas | 100% en `services/grading` — es dinero y reclamaciones |
| **Integración** | Cada ruta con `supertest` sobre una BD SQLite en memoria | Camino feliz + errores de cada endpoint |
| **Seguridad** | Suite dedicada, obligatoria en CI | Ver abajo |
| **Extremo a extremo** | Flujos completos: presentar quiz, calificar híbrida | Los 3 recorridos principales |

**Suite de seguridad — casos mínimos:**
- Estudiante A no puede leer el intento, la nota ni el adjunto de B (IDOR).
- Docente A no puede tocar el curso de docente B.
- La respuesta del endpoint de intento nunca contiene `is_correct` ni `explanation`.
- Un `submit` con `correctAnswers` inyectado en el cuerpo se ignora por completo.
- Un `POST` sin token CSRF devuelve 403.
- Subir un `.php` renombrado a `.jpg` es rechazado por validación de contenido.
- `../../etc/passwd` como nombre de archivo no escapa del directorio de subidas.
- Un nombre `=cmd|'/c calc'!A1` sale escapado en el CSV.
- 6 intentos de login fallidos activan el límite de tasa.
- Un envío después de `deadline_at` se rechaza.

**Herramientas:** ESLint + Prettier, `npm audit` en CI, GitHub Actions ejecutando pruebas
y auditoría en cada push.

---

## 13. Despliegue y operación

### Variables de entorno (`.env.example`)

```bash
NODE_ENV=production
PORT=3000
APP_URL=https://cursos.tudominio.edu.co

SESSION_SECRET=            # openssl rand -base64 48
APP_SALT=                  # openssl rand -base64 32  (sal para hashear IPs)

DB_PATH=./storage/app.db
UPLOAD_DIR=./storage/uploads
MAX_UPLOAD_MB=10

SMTP_HOST=                 # verificación de correo y recuperación
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
MAIL_FROM="Cursos <no-reply@tudominio.edu.co>"

LOG_LEVEL=info
TRUST_PROXY=1
```

### Topología

```
Internet → Caddy/nginx (TLS, HSTS, límite de tasa) → Node (systemd, 127.0.0.1:3000)
                                                       └→ storage/ (respaldo diario)
```

Caddy se recomienda sobre nginx: certificados automáticos de Let's Encrypt sin configuración.

### Operación

- `systemd` con `Restart=always`, `NoNewPrivileges=yes`, `ProtectSystem=strict`,
  `ReadWritePaths=/opt/quiz/storage`.
- Endpoint `/healthz` (sin autenticación, sin datos) para monitoreo.
- Copia diaria a las 3:00 con verificación de integridad y notificación por correo si falla.
- **Antes de cada examen**: copia manual + verificación de espacio en disco.

---

## 14. Riesgos y mitigaciones

| Riesgo | Prob. | Impacto | Mitigación |
|---|---|---|---|
| El sistema falla durante un examen real | Media | Alto | Autoguardado por pregunta + reanudación; modo degradado que permite reanudar tras reinicio; ensayo con un grupo pequeño antes del primer uso oficial |
| La migración pierde notas históricas | Baja | Alto | Script idempotente con verificación de conteos y sumas; respaldo de los JSON originales; migración probada en copia |
| Alcance que crece sin control | **Alta** | Medio | Fases cerradas con criterios de aceptación; toda idea nueva va a un `BACKLOG.md`, no a la fase en curso |
| Los estudiantes no logran registrarse | Media | Medio | Importación CSV como respaldo; código de matrícula sin caracteres ambiguos; guía de 1 página con capturas |
| Reclamación por una nota | Media | Alto | `audit_log` + `formula_snapshot` + rúbrica visible + adjunto del procedimiento: la evidencia completa queda en el sistema |
| Fuga de datos personales | Baja | **Alto** | §7.10; corregir `.gitignore` en el primer día; cifrado del volumen; retención limitada |
| Disco lleno por adjuntos | Media | Medio | Cuota por evaluación, compresión de imágenes al subir, alerta al 80% de uso |
| Correo institucional bloquea el SMTP | Media | Bajo | Verificación de correo opcional; el docente puede activar cuentas manualmente |

---

## 15. Bitácora de hallazgos

> **Documento vivo.** Se actualiza durante la implementación de cada fase, no al
> planificarla. Aquí va lo que aparece al construir: defectos que el diagnóstico
> inicial no vio, desviaciones del plan con su justificación, decisiones tomadas
> sobre la marcha y deuda técnica asumida a conciencia.
>
> La §2.2 es el **diagnóstico inicial** (hallazgos C1–C4, A1–A6, M1–M3) y no se
> modifica: es la foto del punto de partida. Esta bitácora es lo que se descubre
> **después**, y usa numeración propia `H-nnn`.

### 15.1 Cómo registrar un hallazgo

Al terminar cada fase —o en cuanto aparezca algo relevante— añadir una fila al
registro y, si merece explicación, una entrada detallada abajo.

| Campo | Valores |
|---|---|
| **ID** | `H-001`, `H-002`, … correlativo, nunca se reutiliza |
| **Tipo** | 🔒 Seguridad · 🐛 Defecto · 🔀 Desviación del plan · ⚖️ Decisión técnica · 💳 Deuda técnica · ⚙️ Operación |
| **Severidad** | Crítica · Alta · Media · Baja · — (para decisiones) |
| **Estado** | Abierto · Cerrado · Aceptado (deuda/desviación consciente) · Diferido (con fase destino) |

Criterio para registrar algo: **¿lo lamentaría dentro de seis meses si no
estuviera escrito?** Un defecto que se descubre y se corrige en la misma hora no
necesita entrada; uno que cambia una decisión, revela un supuesto equivocado o
deja deuda, sí.

### 15.2 Registro

| ID | Tipo | Hallazgo | Fase | Sev. | Estado |
|---|:--:|---|:--:|:--:|---|
| [H-001](#h-001) | 🔒 | XSS almacenado en el panel docente | F0 | **Crítica** | ✅ Cerrado |
| [H-002](#h-002) | ⚙️ | Los límites de tasa por IP bloquearían un aula completa | F0 | **Alta** | ✅ Cerrado |
| [H-003](#h-003) | 🔒 | `/admin.html` accesible como estático, saltando la autenticación | F0 | Media | ✅ Cerrado |
| [H-004](#h-004) | 🔒 | El script de hash recibía la contraseña por argumento | F0 | Media | ✅ Cerrado |
| [H-005](#h-005) | 🔒 | El token CSRF sobrevivía a la regeneración de sesión | F0 | Baja | ✅ Cerrado |
| [H-006](#h-006) | 🐛 | CSS del login roto por ruta relativa | F0 | Baja | ✅ Cerrado |
| [H-007](#h-007) | 🔀 | Migración legacy a tablas propias, no al esquema definitivo | F0 | — | ✅ Aceptado |
| [H-008](#h-008) | 💳 | Concesión de CSP: `style-src-attr 'unsafe-inline'` | F0 | Baja | ⏳ Diferido → F2 |
| [H-009](#h-009) | 💳 | Sondeo de aprobación cada 2 s | F0 | Baja | ⏳ Diferido → F2 |
| [H-010](#h-010) | 🔒 | El rol `admin` esquivaba la comprobación de pertenencia | F1 | **Alta** | ✅ Cerrado |
| [H-011](#h-011) | ⚖️ | Sin SMTP: el código de matrícula sustituye a la verificación por correo | F1 | — | ✅ Aceptado |
| [H-012](#h-012) | ⚙️ | El límite de registro (3/hora por IP) bloquearía a un curso entero | F1 | **Alta** | ✅ Cerrado |
| [H-013](#h-013) | 🐛 | Pruebas intermitentes por el cubo de tasa compartido por IP | F1 | Baja | ✅ Cerrado |
| [H-014](#h-014) | 💳 | El quiz heredado sigue con identidad por texto libre | F1 | Media | ✅ Cerrado en F2C |
| [H-015](#h-015) | 🐛 | El calificador numérico no parseaba la clave `valor\|tolerancia` | F2A | **Alta** | ✅ Cerrado |
| [H-016](#h-016) | ⚖️ | La primera prueba de mutación de C1 resultó inocua | F2A | — | ✅ Aceptado |
| [H-017](#h-017) | ⚖️ | El límite de foco marca el intento pero nunca lo cierra | F2A | — | 🔄 Revertido en F2B ([H-020](#h-020)) |
| [H-018](#h-018) | ⚖️ | Los generadores usaban `Math.random()`: items irreproducibles | F2B | — | ✅ Cerrado |
| [H-019](#h-019) | 🐛 | Una prueba exigía variación del enunciado donde varían las opciones | F2B | Baja | ✅ Cerrado |
| [H-020](#h-020) | ⚖️ | Cierre automático por agotar vidas: se revierte H-017 | F2B | — | ✅ Aceptado |
| [H-021](#h-021) | ⚙️ | «La suite tarda 5 minutos» — el diagnóstico era falso | F2B | Media | ✅ Cerrado |
| [H-022](#h-022) | 🐛 | Seis generadores de trigonometría tenían muy poca variedad | F2B | **Alta** | ✅ Cerrado |
| [H-023](#h-023) | 🐛 | La métrica de variedad medía el enunciado, no el ítem | F2B | Media | ✅ Cerrado |
| [H-024](#h-024) | 🔒 | `Number(null)` es `0`: la analítica acusaba a quien no tenía datos | F2C | **Alta** | ✅ Cerrado |
| [H-025](#h-025) | 🐛 | Una señal que afecta a todo el grupo marcaba a los 40 en rojo | F2C | **Alta** | ✅ Cerrado |
| [H-026](#h-026) | ⚖️ | El contraste «en línea vs. presencial» se generalizó a dos evaluaciones | F2C | — | ✅ Aceptado |
| [H-027](#h-027) | ⚖️ | La analítica se registra en auditoría: consultarla deja rastro | F2C | — | ✅ Aceptado |
| [H-028](#h-028) | 🐛 | Fallo intermitente en la suite: era el entorno, no el código | F2B–F2E | Media | ✅ Cerrado |
| [H-029](#h-029) | 🔒 | Baja del quiz heredado: `/` y tres endpoints sin autenticar | F2C | **Alta** | ✅ Cerrado |
| [H-030](#h-030) | ⚖️ | El banco de 60 preguntas nunca se importó a la plataforma | F2C | Media | ⏳ Abierto |
| [H-031](#h-031) | 🔒 | La marca de agua no cabía en enunciados cortos y acusaba a quien no fue | F2D | **Alta** | ✅ Cerrado |
| [H-032](#h-032) | 🔒 | El ítem canario se delataba solo: valía cero puntos | F2D | **Alta** | ✅ Cerrado |
| [H-033](#h-033) | 🔒 | El canario caía en una pregunta distinta por estudiante: no detectaba nada | F2D | **Alta** | ✅ Cerrado |
| [H-034](#h-034) | ⚖️ | Una condición nueva para iniciar rompe a todos los clientes a la vez | F2D | Media | ✅ Cerrado |
| [H-035](#h-035) | 🐛 | Los archivos `._*` de macOS en el SSD rompen `node --test` | F2D | Baja | ✅ Cerrado |
| [H-036](#h-036) | 🔒 | El canario se delataba en la revisión de notas del estudiante | F2E | **Alta** | ✅ Cerrado |
| [H-037](#h-037) | 🔒 | `Number(null)` volvió a aparecer, ahora en las notas de sustentación | F2E | **Alta** | ✅ Cerrado |
| [H-038](#h-038) | ⚖️ | El sorteo tenía que ser reproducible, no aleatorio | F2E | — | ✅ Aceptado |
| [H-039](#h-039) | ⚖️ | «No se presentó» no puede resolverse como «no sustentó» | F2E | — | ✅ Aceptado |
| [H-040](#h-040) | 🔒 | El tipo de archivo se deduce del contenido, no de lo que diga el cliente | F3 | **Alta** | ✅ Cerrado |
| [H-041](#h-041) | 🐛 | `kind` estaba cerrado a quiz y diagnóstica: el Módulo 3 era inalcanzable | F3 | **Alta** | ✅ Cerrado |
| [H-042](#h-042) | 🐛 | Las pruebas escribían en el almacén real de procedimientos | F3 | Media | ✅ Cerrado |
| [H-043](#h-043) | ⚖️ | Una nota publicada no se puede cambiar sin retirarla antes | F3 | — | ✅ Aceptado |
| [H-044](#h-044) | ⚖️ | El generador por plantillas produce ítems que apenas evalúan | F4 | Media | ⏳ Abierto |
| [H-045](#h-045) | 🐛 | Las preguntas sin revisar se descartaban en silencio al publicar | F4 | Media | ✅ Cerrado |
| [H-046](#h-046) | 🔒 | Corregir la respuesta correcta al revisar no hacía nada | F4 | **Alta** | ✅ Cerrado |
| [H-047](#h-047) | 🐛 | `percentile()` aceptaba porcentajes y devolvía el máximo | F5 | Media | ✅ Cerrado |
| [H-048](#h-048) | 🐛 | El estudiante veía «100 % cursado» a mitad de semestre | F5 | Media | ✅ Cerrado |
| [H-049](#h-049) | 🐛 | «No presentó» se mostraba como «calificada, sin publicar» | F5 | Media | ✅ Cerrado |
| [H-050](#h-050) | 🐛 | Una prueba de la Fase 2B era frágil por diseño | F2B/F5 | Media | ✅ Cerrado |
| [H-051](#h-051) | 🐛 | `storage.js` era binario para grep, diffs y linters | Revisión | Media | ✅ Cerrado |
| [H-052](#h-052) | ⚙️ | Consulta repetida por criterio en la vista del estudiante | Revisión | Baja | ✅ Cerrado |
| [H-053](#h-053) | ⚙️ | Cinco copias del mismo `toNumber`, y no por estilo | Revisión | Media | ✅ Cerrado |
| [H-054](#h-054) | ⚙️ | El único archivo de rutas con SQL propio | Revisión | Baja | ✅ Cerrado |
| [H-055](#h-055) | ⚠️ | Sin copia de respaldo ni linter para producción | Revisión | **Alta** | 🟡 Parcial |
| [H-056](#h-056) | 🐛 | El cierre de intentos vencidos no lo llamaba nadie | Despliegue | **Alta** | ✅ Cerrado |
| [H-057](#h-057) | ⚠️ | `TRUST_PROXY` mal puesto bloquea el acceso a todo el campus | Despliegue | **Alta** | ⏳ Abierto |
| [H-058](#h-058) | 🐛 | Reiniciar la evaluación de un estudiante daba error 500 | Operación | **Alta** | ✅ Cerrado |
| [H-059](#h-059) | 🐛 | El servidor no arrancaba sin `pino-pretty`, una devDependency | Docker | Media | ✅ Cerrado |
| [H-060](#h-060) | ⚙️ | Los permisos del disco exFAT viajaban dentro de la imagen | Docker | Media | ✅ Cerrado |

**Estado de C1 y C2 (diagnóstico inicial):** ✅ **cerrados en la Fase 2A.**
Verificados con 30 pruebas y comprobados por mutación (§15.3, H-016).

---

### 15.3 Detalle

#### H-001

**XSS almacenado en el panel docente** · 🔒 Crítica · Fase 0 · ✅ Cerrado

El panel construía las filas de las tablas con `innerHTML` interpolando datos del
servidor:

```js
// Código anterior en admin.html
approvalsBody.innerHTML = data.map((student) => `
  <tr><td>${student.name}</td> ... </tr>
`).join("");
```

Un estudiante que se registrara con el nombre `<img src=x onerror=...>`
ejecutaba código arbitrario **en el navegador de la docente**, con su sesión
activa. El vector era trivial: el endpoint de registro de llegada es público y
acepta texto libre.

**Por qué el diagnóstico inicial no lo vio:** la §2.2 se centró en el servidor.
El panel se revisó al extraer su JavaScript por exigencia de la CSP.

**Resolución:** todo el render pasó a `textContent` y creación de nodos con
`document.createElement` ([public/js/admin.js](public/js/admin.js)). La CSP sin
`unsafe-inline` es la segunda barrera. Cubierto por prueba en
`tests/security/injection.test.js`.

**Lección para las fases siguientes:** cualquier dato que escriba un estudiante
—nombre, respuesta abierta, nombre de archivo— es entrada no confiable **también
cuando la ve la docente**. En los Módulos 3 y 4 esto aplica a `original_name` de
los adjuntos y a la retroalimentación.

---

#### H-002

**Los límites de tasa por IP bloquearían un aula completa** · ⚙️ Alta · Fase 0 · ✅ Cerrado

El plan (§7.7) especificaba límites por IP. Al implementarlo apareció el
problema: **un salón entero comparte una sola IP pública** por el NAT del campus.

Con el sondeo de aprobación de [public/app.js](reference/legacy/app.js.old) cada 2 segundos:

```
30 peticiones/min por estudiante  ×  40 estudiantes  =  1200 peticiones/min
límite del plan: 300/min por IP   →  el aula se bloquea a los 15 segundos
```

El sistema habría cerrado el examen a un grupo entero, en clase, sin que nadie
hiciera nada indebido.

**Resolución:** la clave del limitador pasó a ser **la sesión, con la IP como
respaldo** ([src/middleware/rateLimit.js](src/middleware/rateLimit.js)). Los
endpoints de autenticación siguen por IP —ahí es lo correcto, y solo la docente
inicia sesión—. La prueba de concurrencia exige explícitamente que 30 envíos
simultáneos pasen sin un solo 429.

**Compromiso asumido:** la clave por sesión se elude rotando cookies, así que no
sirve como defensa anti-DoS. Esa corresponde al proxy inverso (§13). El objetivo
aquí es contener el abuso de endpoints concretos sin romper el uso legítimo.

**Lección:** todo umbral pensado «por usuario» debe revisarse contra el escenario
real de **40 personas en un aula tras una sola IP**. Aplica a las Fases 2C y 2D.

---

#### H-003

**`/admin.html` accesible como estático** · 🔒 Media · Fase 0 · ✅ Cerrado

`express.static("public")` servía `admin.html` y `admin-login.html`
directamente, saltándose el middleware de autenticación de la ruta `/admin`. Los
datos venían de la API protegida, así que no había fuga de notas, pero la
estructura del panel quedaba expuesta y la protección resultaba engañosa.

**Resolución:** las vistas del panel se movieron a `src/views/`, fuera del
directorio servido estáticamente, y se entregan con `res.sendFile` tras validar
la sesión. Verificado con prueba: `GET /admin.html` → 404.

**Regla que queda:** ninguna página que requiera autenticación puede vivir en
`public/`.

---

#### H-004

**El script de hash recibía la contraseña por argumento** · 🔒 Media · Fase 0 · ✅ Cerrado

`generate-password-hash.js` tomaba la contraseña de `process.argv`. Un argumento
de línea de comandos queda en el historial del shell y es visible para cualquier
usuario del sistema con `ps`. Además su valor por defecto era `admin123`.

**Resolución:** eliminado. Lo reemplaza
[scripts/seed-admin.js](scripts/seed-admin.js), que lee por entrada estándar con
el eco desactivado y valida la política de contraseñas.

---

#### H-005

**El token CSRF sobrevivía a la regeneración de sesión** · 🔒 Baja · Fase 0 · ✅ Cerrado

`regenerateSession` copiaba todo el contenido de la sesión anterior, incluido el
token CSRF. El id de sesión sí cambiaba —la fijación de sesión estaba cubierta—
pero conservar el token mantenía vivo un valor que pudo conocerse antes de
autenticar.

**Detectado por:** una prueba de la propia suite de seguridad, no por revisión
manual. Argumento a favor de escribir las pruebas de seguridad como parte de la
fase y no después.

**Resolución:** `csrfToken` se añadió a la lista de claves no transferibles en
[src/middleware/auth.js](src/middleware/auth.js). Se emite uno nuevo tras el
login.

---

#### H-006

**CSS del login roto por ruta relativa** · 🐛 Baja · Fase 0 · ✅ Cerrado

`admin-login.html` enlazaba `href="styles.css"`, pero la página se sirve en
`/admin/login`, así que el navegador resolvía `/admin/styles.css` → 404. La
pantalla de inicio de sesión llevaba tiempo mostrándose sin estilos.

**Resolución:** rutas absolutas (`/styles.css`) en las vistas.

---

#### H-007

**Migración legacy a tablas propias, no al esquema definitivo** · 🔀 Fase 0 · ✅ Aceptado

**Desviación respecto de §11**, que planteaba migrar los JSON directamente a
`users` + `attempts`.

Al inspeccionar los datos reales: **13 de los 26 registros identifican a un grupo,
no a una persona** (`"Pinzon, Rosales, Vargas"`, `"Lau,sam y yosh"`,
`"Juan Diego y David colonia a"`…). Mapearlos al esquema definitivo exigiría
inventar identidades, y un dato inventado dentro de un registro de notas es peor
que un dato crudo bien conservado.

**Decisión:** migración 1:1 a tablas `legacy_*` ([007_legacy.sql](src/db/migrations/007_legacy.sql)),
ganando transacciones y concurrencia (que era el objetivo de la Fase 0), y
aplazando la reconciliación de identidades a la Fase 1, cuando existan cuentas
reales y una interfaz para decidir caso por caso. El script lista los 13 nombres
aparte.

**Verificación:** 26 registros, 30 eventos, 2 aprobaciones, suma de notas 74.34 —
coincide exactamente con el origen. El script revierte si no cuadra.

**Deuda que deja:** la Fase 1 debe incluir una pantalla de reconciliación
legacy → estudiantes, y la Fase 2 debe eliminar las tablas `legacy_*`.

---

#### H-008

**Concesión de CSP: `style-src-attr 'unsafe-inline'`** · 💳 Baja · Fase 0 · ⏳ Diferido → F2

`public/index.html` conserva 14 atributos `style="..."` que una CSP estricta
bloquearía, dejando la interfaz del estudiante rota.

**Decisión:** permitir `style-src-attr 'unsafe-inline'` y mantener
`script-src 'self'` estricto —sin `unsafe-inline` ni `unsafe-eval`—, que es la
directiva que realmente contiene un XSS. La concesión afecta solo a atributos de
estilo: no permite ejecutar JavaScript.

**Cierre previsto:** Fase 2, al reconstruir las vistas del estudiante. Retirar
entonces `styleSrcAttr` de [src/app.js](src/app.js).

---

#### H-009

**Sondeo de aprobación cada 2 segundos** · 💳 Baja · Fase 0 · ⏳ Diferido → F2

`public/app.js` consulta `/api/check-approval` cada 2 s mientras el estudiante
espera aprobación: 30 peticiones/minuto por estudiante para un evento que ocurre
una vez. Es la causa raíz de H-002.

**Por qué no se corrige ahora:** funciona, y la Fase 2 reescribe por completo el
cliente del estudiante. Cambiarlo en la Fase 0 sería trabajo desechable.

**Cierre previsto:** Fase 2A, junto con el latido del intento (§7.3 de
[EVALUACION_ANTITRAMPAS.md](EVALUACION_ANTITRAMPAS.md)) — el mismo canal puede
transportar el estado de aprobación, con backoff progresivo.

---

#### H-010

**El rol `admin` esquivaba la comprobación de pertenencia** · 🔒 Alta · Fase 1 · ✅ Cerrado

La primera versión de las guardas de autorización incluía un rodeo por rol:

```js
if (course.teacher_id !== session.userId && session.role !== ROLES.ADMIN) {
  return next(notFound("Materia no encontrada."));
}
```

Es el patrón habitual de «administrador ve todo», copiado por inercia. Aquí no
tiene sentido: **la cuenta de administración es la de la propia docente**, no
hay un equipo de soporte separado. Lo único que aportaba era un camino
silencioso a los datos personales de estudiantes de otros cursos.

**Cómo apareció:** las pruebas de IDOR fallaron 9 de 25 en su primera ejecución.
No porque las pruebas estuvieran mal, sino porque exponían que la propiedad de
seguridad enunciada —«nadie accede a la materia de otro»— tenía una excepción no
declarada.

**Resolución:** la pertenencia deja de tener excepciones. El rol habilita
acciones de plataforma (crear periodos, materias, cuentas); leer o modificar una
materia exige ser su docente. Se eliminó el rodeo en
[rbac.js](src/middleware/rbac.js) y en las cuatro rutas que lo replicaban.
Las 25 pruebas de IDOR pasan.

**Lección:** un permiso de superusuario que nadie necesita es solo superficie de
ataque. En las fases siguientes, cualquier `|| esAdmin` debe justificarse por un
caso de uso real, no añadirse «por si acaso».

---

#### H-011

**Sin SMTP: el código de matrícula sustituye a la verificación por correo** · ⚖️ Fase 1 · ✅ Aceptado

El plan (§5.1) preveía verificación de correo como control de admisión. No hay
servidor SMTP configurado ni garantía de que el correo institucional acepte
envíos desde la plataforma (riesgo ya anotado en §14).

**Decisión:** el **código de matrícula es la puerta de acceso**. Sin un código
válido de un grupo con inscripción abierta no se crea ninguna cuenta. El control
lo ejerce la docente, que reparte el código en clase — más fiable que un correo
en un curso presencial.

Consecuencias asumidas:

| Función | Cómo queda resuelta |
|---|---|
| Verificación de correo | Diferida. La tabla `user_tokens` ya la soporta cuando haya SMTP |
| Recuperación de contraseña | La docente genera un código de un solo uso (24 h) y lo entrega en persona. Verifica la identidad mejor que un correo |
| Alta sin autoservicio | Importación CSV, que genera contraseñas temporales entregables en mano |

**Riesgo residual:** un correo no verificado puede estar mal escrito y el
estudiante quedaría sin forma de recuperar su cuenta por su cuenta. Lo mitiga
que la docente siempre puede emitir un restablecimiento.

---

#### H-012

**El límite de registro bloquearía a un curso entero** · ⚙️ Alta · Fase 1 · ✅ Cerrado

El plan (§7.7) fijaba 3 registros por hora y por IP. Al probar el registro
aparecieron 429 en cadena, y con ellos el mismo error de razonamiento de
[H-002](#h-002): **el primer día de clase un grupo entero se registra a la vez
desde la misma IP del campus**. Con 3/hora, 37 de 40 estudiantes se quedan
fuera.

**Resolución:** el límite sube a 60/hora por IP en
[rateLimit.js](src/middleware/rateLimit.js). La contención real no es el
contador sino el código de matrícula (H-011): sin él no se crea ninguna cuenta,
así que 60/hora sobra para un aula y no habilita ningún abuso útil. El
restablecimiento de contraseña queda en 10/hora.

**Lección — es la segunda vez que ocurre:** cualquier umbral pensado «por
persona» debe revisarse contra **40 personas tras una sola IP** antes de darlo
por bueno. Está anotado en H-002 y volvió a pasar. Para las Fases 2C y 2D
conviene revisarlo como paso explícito, no como intuición.

---

#### H-013

**Pruebas intermitentes por el cubo de tasa compartido** · 🐛 Baja · Fase 1 · ✅ Cerrado

Una prueba de inyección SQL falló una vez y pasó al repetirla, sin cambios de
código. Causa: `saveUninitialized: false` hace que la primera petición de cada
sesión no lleve cookie, así que el limitador general cae a su respaldo por IP.
Todos los archivos de prueba comparten `127.0.0.1` y se ejecutan en paralelo,
de modo que entre todos agotaban ese cubo.

**Por qué importa registrarlo:** una prueba de seguridad que falla de forma
intermitente es peor que no tenerla — enseña a ignorar los fallos rojos.

**Resolución:** el máximo del limitador general es configurable y en el entorno
de prueba se eleva. El límite real se sigue verificando en su propia prueba
dedicada, no de forma incidental en las demás. Verificado con tres ejecuciones
consecutivas de la suite completa en verde.

---

#### H-014

**El quiz heredado sigue con identidad por texto libre** · 💳 Media · Fase 1 · ⏳ Diferido → F2

La Fase 1 introduce cuentas reales, pero los endpoints del quiz anterior
(`/api/submit`, `/api/register-arrival`, `/api/check-approval`) siguen siendo
anónimos y con el nombre escrito a mano. Conviven dos modelos de identidad.

**Por qué no se unificó ahora:** la Fase 2 reemplaza ese motor por completo.
Reconectar el quiz heredado a las cuentas sería trabajo que se borra en la fase
siguiente, y mientras tanto la herramienta actual sigue funcionando si hay que
aplicar un quiz esta semana.

**Riesgo mientras dure:** los resultados del quiz heredado siguen sin ser
confiables como nota (C1 y C2 siguen abiertos). No es una regresión: es el mismo
estado que antes, ahora explícito.

**Cierre previsto:** Fase 2A, al sustituir estos endpoints por el motor de
intentos autenticado. Entonces se eliminan también las tablas `legacy_*`.

**Cierre real:** tras la Fase 2C, con la baja del cliente y de sus tres vías de
escritura. Ver [H-029](#h-029). Con una corrección sobre lo previsto: **las
tablas `legacy_*` NO se eliminaron**. Se retiró la escritura, no el historial —
son 26 resultados reales de mayo y junio de 2026, y borrarlos sería destruir el
único registro de esas sesiones.

---

#### H-015

**El calificador numérico no parseaba la clave** · 🐛 Alta · Fase 2A · ✅ Cerrado

Los ítems numéricos guardan su respuesta como `"3.14|0.01"` (valor y tolerancia)
para que el ítem materializado sea autosuficiente. El calificador hacía:

```js
const expected = Number(item.correct_key);   // Number("3.14|0") === NaN
```

Convertía **antes** de separar. Resultado: `NaN`, la comparación siempre falsa y
**toda pregunta numérica se calificaba como incorrecta**, incluso respondida bien.

**Por qué importa el modo en que apareció:** lo detectaron las pruebas unitarias
del calificador antes de que existiera una sola pregunta numérica en el sistema.
De haber salido a producción, el síntoma habría sido «a todos les fue mal en esa
pregunta» — fácil de atribuir a la dificultad del ítem y no a un defecto.

**Resolución:** separar y luego convertir, con validación de que el valor
esperado sea finito. Cubierto por 7 pruebas del bloque numérico en
[grading.test.js](tests/unit/grading.test.js), incluidos los casos que más se
prestan a error: cero, negativos y tolerancia en ambos sentidos.

---

#### H-016

**La primera prueba de mutación de C1 resultó inocua** · ⚖️ Fase 2A · ✅ Aceptado

Antes de dar C1 y C2 por cerrados se comprobó que las pruebas realmente detectan
la vulnerabilidad, reintroduciéndola a propósito. La primera mutación —añadir
`correctKey: item.correct_key` al ítem que se envía al estudiante— **no rompió
ninguna prueba**.

No era un fallo de las pruebas: la consulta que sirve ítems al estudiante no
selecciona esa columna, así que `item.correct_key` valía `undefined` y
`JSON.stringify` la descartaba. La defensa en profundidad del repositorio hizo
literalmente imposible el escape que se intentaba simular.

La segunda mutación, más realista —usar `listItemsWithAnswers` en lugar de
`findItemAt`, el error que cometería alguien «simplificando» el código sin notar
la diferencia entre los dos métodos— **sí fue detectada**, igual que la mutación
de C2 (aceptar la nota del cuerpo de la petición).

**Lo que queda registrado:**

1. **Las pruebas de C1 y C2 sirven.** Se verificó, no se supuso.
2. **La separación en el repositorio entre métodos "para servir" y métodos
   "con respuestas" no es cosmética:** convirtió un error del servicio en un
   no-evento. Merece conservarse tal cual en las fases siguientes.
3. Una prueba de mutación que pasa puede significar «la prueba es mala» **o**
   «la mutación no era explotable». Hay que distinguirlo antes de concluir.

---

#### H-017

**El límite de foco marca el intento pero nunca lo cierra** · ⚖️ Fase 2A · ✅ Aceptado

El sistema anterior cerraba el examen automáticamente a las 5 violaciones. Con
el conteo duplicado de [H-004](#h-004) y los detectores defectuosos de la §3.4
del análisis anti-trampas, eso significaba que un estudiante honesto podía perder
el examen por rotar el teléfono.

**Decisión:** el servidor **marca** el intento (`flagged` + `flag_reasons`) y
avisa al estudiante, pero **nunca lo cierra**. La decisión queda para la docente,
después, con la evidencia completa a la vista.

**Razonamiento:** un falso positivo que cuesta un examen es un daño inmediato e
irreversible para una persona concreta; un verdadero positivo que no cierra el
examen solo aplaza la decisión unos minutos y la deja mejor informada. La
asimetría es evidente en cuanto se plantea así.

Coherente con los umbrales del §12.3 de
[EVALUACION_ANTITRAMPAS.md](EVALUACION_ANTITRAMPAS.md), que ya recomendaban
desactivar el cierre automático en ambas configuraciones.

> **Revertido en la Fase 2B.** Ver [H-020](#h-020): la docente pidió el cierre
> automático y la decisión cambió porque cambió el sustrato.

---

#### H-018

**Los generadores usaban `Math.random()`** · ⚖️ Fase 2B · ✅ Cerrado

Los 12 generadores del diagnóstico producían sus valores con `Math.random()`.
Servía para su propósito original —generar un diagnóstico desechable— pero hace
**imposible reproducir un ítem**.

Por qué importa: si un estudiante reclama su nota tres meses después, hay que
poder mostrarle la pregunta exacta que le tocó. Con `Math.random()` esa pregunta
no existe en ninguna parte una vez cerrada la sesión.

**Resolución:** [rng.js](src/services/items/rng.js) con un generador determinista
por semilla (SHA-256 encadenado), inyectado en cada generador. La semilla se
guarda en `attempt_items.seed` y deriva de `${semillaDelIntento}:${idPregunta}`,
de modo que:

- El mismo estudiante ve siempre el mismo ítem al recargar.
- Dos preguntas del mismo generador en un examen no salen idénticas.
- El ítem se regenera igual meses después, sin guardar el enunciado duplicado.

Cubierto por prueba: «es reproducible: misma semilla, ítem idéntico», para los
23 generadores.

---

#### H-019

**Una prueba exigía variación donde no la hay** · 🐛 Baja · Fase 2B · ✅ Cerrado

La prueba «varía entre estudiantes» comparaba solo el **enunciado**. Falló con
`fund.primos`, cuya pregunta es fija por diseño —«¿cuál de estos números es
primo?»— y cuya variación está en las **opciones**.

No era un defecto del generador: era una aserción que medía lo que no debía.

**Resolución:** la prueba compara ahora la firma completa del ítem
(enunciado + respuesta + distractores). Lo relevante para el antiplagio es que
cambie el conjunto, no la frase.

**Lección:** al escribir una prueba de propiedad, verificar que mide la propiedad
enunciada y no una aproximación cómoda de ella.

---

#### H-020

**Cierre automático por agotar vidas: se revierte H-017** · ⚖️ Fase 2B · ✅ Aceptado

En la Fase 2A concluí que el intento debía **marcarse pero nunca cerrarse**
([H-017](#h-017)), por el riesgo de que un falso positivo costara el examen.
La docente pidió explícitamente lo contrario: 5 vidas, aviso en cada pérdida y
cierre al agotarlas.

**Se implementa como lo pidió, y la decisión es sólida ahora aunque no lo fuera
antes.** El razonamiento de H-017 dependía de un sustrato que ya cambió:

| Entonces | Ahora |
|---|---|
| Cada salida contaba doble ([H-004](#h-004)) | Deduplicación en ventana de 1 s |
| Detectores con falsos positivos (§3.4 del análisis) | Retirados |
| Sin aviso previo: cierre sorpresivo | Aviso en cada vida perdida |
| Se descartaba el intento | Se cierra **calificando lo respondido** |

No es que se ignore la advertencia: es que la advertencia era sobre un sistema
que ya no existe. Con detección limpia y aviso, 5 vidas es defendible.

**Salvaguarda que se conserva:** fallar una pregunta **no** cuesta vidas. Las
vidas miden salidas de la evaluación, no desempeño académico. Hay una prueba
dedicada a esa distinción.

---

#### H-021

**«La suite tarda más de 5 minutos» — el diagnóstico era falso** · ⚙️ Media · Fase 2B · ✅ Cerrado

Este hallazgo afirmaba que la suite completa excedía los cinco minutos y que
había que ejecutarla por directorio. Estuvo abierto tres fases, con tres
propuestas de optimización que nunca hicieron falta.

**La medición real, con el doble de pruebas:**

```
$ npm test
# tests 616
# pass 616
real 7.89
```

**Ocho segundos.** El diagnóstico original venía de una corrida que pareció
colgarse; la causa real era otra —el ejecutor tropezaba con archivos `._*` de
macOS ([H-035](#h-035)) y con la interferencia de red del entorno
([H-028](#h-028))— y en algún momento lo atribuí al volumen de pruebas sin
cronometrarlo.

**Las tres optimizaciones propuestas se descartan**, y conviene decir por qué:

- Bajar los parámetros de Argon2 en pruebas habría debilitado justo lo que
  comprueban.
- Reutilizar un hash precalculado habría dejado de ejercitar el hasheo real.
- Recortar de 50 a 15 semillas por generador habría reducido la cobertura de la
  parametrización, que es lo que sostiene el argumento anti-copia.

Las tres habrían empeorado la suite para resolver un problema inexistente.

**Lección, y es la más incómoda de la bitácora:** un diagnóstico sin medición se
convierte en un hecho aceptado en cuanto se escribe. Este llevaba tres fases
citándose a sí mismo, y bastaron ocho segundos de cronómetro para desmentirlo.
Antes de optimizar, medir; antes de registrar un problema de rendimiento, medirlo
también.

---

#### H-022

**Seis generadores de trigonometría tenían muy poca variedad** · 🐛 Alta · Fase 2B · ✅ Cerrado

Al medir cuántas variantes distintas produce cada generador apareció un defecto
en los once de trigonometría que escribí: varios producían **decenas** de ítems,
no miles.

| Generador | Antes | Después |
|---|---:|---:|
| `trig.leyDeCosenos` | 4 | 321 |
| `trig.gradosARadianes` | 7 | 143 enunciados |
| `trig.radianesAGrados` | 7 | 143 enunciados |
| `trig.hipotenusa` | 12 | 774 |
| `trig.identidadPitagorica` | 12 | 172 |
| `trig.razonEnTriangulo` | 54 | 1 548 |
| `trig.conversionNumerica` | 10 | 341 |
| `fund.valorAbsoluto` | 40 | 6 429 |
| `fund.potencias` | 27 | 320 |
| `fund.primos` | 17 | 60 primos × opciones variables |

**Causa:** los restringí a conjuntos de respuesta exacta escritos a mano —seis
ternas pitagóricas, ocho ángulos notables, cuatro casos de ley de cosenos— para
evitar el problema del redondeo. El criterio era correcto; la implementación,
demasiado conservadora.

**Un generador con 4 variantes es, en la práctica, un banco estático de 4
preguntas.** Anulaba justo la propiedad que justifica la parametrización.

**Resolución:** [triples.js](src/services/items/generators/triples.js) precalcula
las familias por fórmula en vez de listarlas a mano:

- 43 ternas pitagóricas primitivas (fórmula de Euclides) × 6 escalas
- 176 triángulos con ángulo de 60° y 145 con 120° (ternas de Eisenstein)
- 143 ángulos múltiplos de 5° con su fracción de π simplificada

Coste: 2 ms una sola vez al arrancar. Se conserva el criterio de respuesta
exacta: ningún ítem depende de un redondeo.

**Límite honesto que queda:** `trig.valorNotable` tiene 49 combinaciones porque
**esas son las que existen** (17 ángulos × 3 funciones). No es un defecto: es el
tamaño de la tabla. Ahí la variedad no la da el generador sino tener varias
preguntas distintas en el examen.

---

#### H-023

**La métrica de variedad medía el enunciado, no el ítem** · 🐛 Media · Fase 2B · ✅ Cerrado

La primera medición usaba como identidad `enunciado + respuesta`. Con esa firma,
`fund.primos` aparecía con 17 variantes «porque siempre pregunta lo mismo»
—«¿cuál de los siguientes números es primo?»— cuando lo que cambia son las
opciones, que es justo lo que un estudiante ve y podría copiar.

Al corregir la firma a `enunciado + respuesta + distractores`, el riesgo real de
copia cayó de un aparente 4,6 % a **0,1 %**.

**Las dos cifras son útiles y conviene no confundirlas:**

| Escenario | Métrica | Resultado |
|---|---|---|
| «Le digo la respuesta en voz alta» | mismo **enunciado** | 0,69 de 15 · **0,23 puntos** de ventaja máxima |
| «Miro su pantalla y copio la opción» | **ítem idéntico** | 0,01 de 15 · ventaja ≈ 0 |

La primera es la conservadora y la que conviene citar: incluso en el peor
supuesto, copiarle al vecino vale **0,23 puntos sobre 5,0**.

**Lección:** una métrica de seguridad debe medir lo que el atacante puede
aprovechar, no lo que es cómodo de calcular. La primera versión medía una
aproximación y daba una cifra pesimista por el motivo equivocado.

---

#### H-024

**`Number(null)` es `0`: la analítica acusaba a quien no tenía datos** · 🔒 Alta · Fase 2C · ✅ Cerrado

Las funciones estadísticas usaban `Number()` para limpiar la entrada. En
JavaScript, `Number(null)` y `Number("")` devuelven **0**, no `NaN`. Con eso:

- Una **latencia no registrada** entraba en las estadísticas como «respondió en
  0 ms» — es decir, como el caso más sospechoso posible.
- Un estudiante **sin nota** en una de las dos evaluaciones comparadas entraba
  con un cero real, generando una brecha enorme y apareciendo señalado.

En un módulo cuyo trabajo es señalar personas, ese descuido **produce
acusaciones contra quien no hizo nada**. El estudiante que faltó a un examen
habría salido primero en la lista de sospechosos.

**Cómo apareció:** dos pruebas unitarias fallaron con la misma raíz —una sobre
`median` con valores nulos, otra sobre el contraste con una nota ausente—.
Escribirlas antes de conectar nada a la base de datos fue lo que evitó que
llegara a un panel real.

**Resolución:** un `toNumber()` explícito en
[stats.js](src/services/analytics/stats.js) que trata la ausencia como ausencia,
aplicado en los tres módulos de analítica.

**Lección:** en código que decide sobre personas, la diferencia entre «cero» y
«no hay dato» no es un detalle de tipos. Es la diferencia entre un informe y una
acusación falsa.

---

#### H-025

**Una señal que afecta a todo el grupo marcaba a los 40 en rojo** · 🐛 Alta · Fase 2C · ✅ Cerrado

Al probar el panel con ocho entregas, **las ocho salieron con prioridad «alta»**
por el mismo indicador. El detector funcionaba: lo que fallaba era el diseño.

Si el 100 % de la clase dispara la misma señal, esa señal no está describiendo
comportamiento individual — está diciendo que el umbral no encaja con ese examen.
Un quiz de cálculo mental con enunciados largos hace que casi todos respondan
«más rápido de lo que se puede leer», y ninguno está haciendo trampa.

**Un panel que marca a los 40 estudiantes es exactamente igual de útil que uno
que no marca a ninguno**, con el agravante de que invita a sospechar de todo el
grupo.

**Resolución:** `suppressGroupWideSignals()` calcula la prevalencia de cada
señal; si supera el 60 % del grupo, deja de contar para la puntuación individual
y pasa a informarse como contexto (`groupWide` en la respuesta). Tras el cambio,
el mismo escenario da 1 prioridad alta, 2 bajas y 5 sin señales.

**Excepción deliberada:** las salidas de la evaluación **nunca** se suprimen. Son
un hecho registrado, no una inferencia estadística; aunque medio grupo salga,
sigue siendo información que la docente debe ver. Hay una prueba dedicada.

---

#### H-026

**El contraste «en línea vs. presencial» se generalizó** · ⚖️ Fase 2C · ✅ Aceptado

El §7.4 del análisis anti-trampas describe el mejor indicador disponible como el
contraste entre la nota en línea y la del **componente presencial verificado**.
Ese componente es el Módulo 3, que todavía no existe.

**Decisión:** implementar el contraste entre **dos evaluaciones cualesquiera de
la misma materia**, en vez de esperar al Módulo 3. Cuando exista, la comparación
en línea/presencial es un caso particular de lo ya construido y no requiere
código nuevo.

Mientras tanto ya sirve para lo que la docente hará de verdad: comparar un quiz
hecho en casa contra uno hecho en aula.

**Detalle que importa:** se compara la brecha de cada estudiante contra la
**brecha típica del grupo**, no contra cero. Si toda la clase sacó mejor nota en
una de las dos porque era más fácil, eso no es sospechoso: es que era más fácil.
Hay una prueba que verifica justamente ese caso.

---

#### H-027

**Consultar la analítica deja rastro** · ⚖️ Fase 2C · ✅ Aceptado

El endpoint registra en `audit_log` cada consulta al panel de anomalías, con
cuántos intentos se analizaron y cuántos quedaron señalados.

**Por qué:** este panel dice «estos estudiantes son sospechosos». Es la
información más sensible que produce la plataforma, y la que más daño hace si se
usa mal. Que quede registro de quién la consultó y cuándo protege a las dos
partes: a la docente ante una acusación de arbitrariedad, y al estudiante ante
un uso indebido.

Además, la respuesta de la API incluye un campo `disclaimer` explícito. No es
decorativo: quien integre este endpoint más adelante —un informe, una
exportación— recibe el recordatorio en los datos, no solo en la interfaz.

---

#### H-028

**Fallo intermitente: ya no es un misterio, es un caso concreto** · 🐛 Media · Fases 2B/2E · ⏳ Abierto

Registrado como «una corrida falla de vez en cuando y nunca se captura», con la
hipótesis de que fuera contención entre los procesos que `node --test` lanza en
paralelo.

**Esa hipótesis era falsa.** Medido durante la revisión de Docker:

```
defense.test.js EN SOLITARIO:   2 fallos de 8 corridas  (25 %)
suite completa en paralelo:     1 fallo de 3 corridas
```

Falla **sola**, así que no es contención entre procesos. Es una condición de
carrera dentro de la propia prueba.

**Estado capturado en el momento del fallo:**

```
intento 118 · HTTP 404 · cuerpo {}
en BD  : {"id":118,"student_id":7,"status":"in_progress","assessment_id":15}
sesión : estudiante 7, sust5@prueba.co   ← el correcto
iteración i = 3
```

El intento **existe**, está **en curso**, y la sesión es **su dueño**. La guarda
de pertenencia debería dejarlo pasar — y si no lo hiciera, devolvería un 404 con
cuerpo JSON. **El cuerpo vacío dice que este 404 no sale de la guarda**, sino de
algo anterior en la cadena.

**Por qué importa más de lo que parecía:** es exactamente el síntoma que un
estudiante describiría como «se me cortó el examen». No es solo ruido en la
suite.

**Siguiente paso, ya acotado:** capturar `content-type` y el cuerpo crudo de esa
respuesta. Con un 25 % de reproducción bastan unas pocas corridas; el intento de
capturarlo agotó el tiempo disponible, no las ideas.

---

#### H-029

**Baja del quiz heredado: `/` y tres endpoints sin autenticar** · 🔒 Alta · Fase 2C · ✅ Cerrado

Cierra [H-014](#h-014), y con él C1 y C2 en su última superficie.

**Lo que había.** La raíz del sitio seguía sirviendo `public/index.html`: el quiz
de trigonometría de un solo tema, con su banco completo —incluido `answerIndex`—
descargándose al navegador. Junto a él, tres endpoints que aceptaban escrituras
**sin ninguna autenticación**:

| Endpoint | Qué permitía |
|---|---|
| `POST /api/submit` | Enviar una nota calculada por el propio cliente (C2) |
| `POST /api/register-arrival` | Crear una identidad escribiendo un nombre |
| `POST /api/check-approval` | Consultar ese registro sin credencial alguna |

**Por qué importaba más de lo que parecía.** Todo el trabajo de las Fases 2A–2C
—autoridad del servidor, una pregunta a la vez, ítems paramétricos, corazones,
analítica— corría por una puerta. La otra seguía abierta, sin identidad y sin
límite de intentos. Un estudiante que quisiera una nota no necesitaba vencer el
motor nuevo: le bastaba con no usarlo.

Un control se mide por su vía más débil, no por la mejor.

**Resolución.**

- `/` pasa a ser un desvío por rol: sin sesión al login, estudiante a
  `/estudiante`, docente a `/docente`. No es un `redirect` fijo al login porque
  mandar allí a quien ya tiene sesión es un bucle.
- `express.static` pasa a `index: false`, para que ningún archivo suelto en
  `public/` vuelva a publicarse como portada.
- Se eliminan los cuatro archivos del cliente (`index.html`, `app.js`,
  `questions.js`, `styles.css`) y las tres rutas de escritura.
- `submitLimiter` desaparece con ellas: el motor de intentos no lo necesita,
  porque es el servidor quien decide qué ítem sigue y cuándo vence el plazo.

**Lo que NO se tocó.** Las tablas `legacy_*` y los endpoints de lectura
(`/api/results`, `/api/results.csv`, `/api/pending-students`, aprobar/rechazar),
que exigen sesión docente. Son los 26 resultados de mayo–junio de 2026 y
alimentan la reconciliación de `/docente/histórico`. **Dar de baja la escritura
no es motivo para borrar el historial.**

**Verificación previa a borrar nada:** los 26 registros se compararon campo por
campo contra `data/results.json` —nombre, correctas, total, nota y violaciones—
más los 30 eventos y las 2 aprobaciones. Coinciden exactamente, y `external_id`
conserva el identificador original, así que volver a correr `migrate:legacy` no
duplicaría nada.

**Cobertura.** Las pruebas que vivían sobre los endpoints retirados se
**portaron, no se borraron**: inyección CSV/SQL/XSS al motor nuevo, y la prueba
de escritura concurrente (hallazgo A4) a `tests/integration/concurrency.test.js`
con 25 estudiantes entregando a la vez. Se añadió
`tests/security/legacy-retired.test.js`, que falla si alguien reactiva el
cliente o cualquiera de las rutas. Total tras el cambio: **366 pruebas**.

**Detalle que se conserva a propósito:** el token CSRF se exige *antes* de
resolver la ruta, así que un endpoint retirado responde 403 sin token y 404 con
él, nunca al revés. Si contestara 404 primero, se podría sondear desde fuera qué
rutas existen sin tener token. Hay una prueba para ese orden.

---

#### H-030

**El banco de 60 preguntas nunca se importó a la plataforma** · ⚖️ Media · Fase 2C · ⏳ Abierto

Al preparar la baja del cliente heredado apareció algo que no se había notado:
la tabla `questions` de la base real está **vacía**. Las 60 preguntas de
trigonometría existían únicamente dentro de `public/questions.js`, el archivo que
se iba a borrar.

Borrarlo sin más habría dejado el material docente solo en el historial de git.

**Resolución parcial:** el banco se convirtió a
`seeds/banco-trigonometria.json` —30 preguntas de nivel fácil y 30 de nivel
medio-alto, validadas contra `importQuestionsSchema`, con `difficulty` y `topic`
ya asignados— y se colocó en `seeds/`, que **sí se versiona**. No en `data/`,
que está excluido de git por contener datos personales (Ley 1581).

**Por qué queda abierto:** el archivo existe pero **nadie lo ha importado**. Hasta
que se cree el banco desde el panel docente y se importe, la plataforma no tiene
ni una pregunta propia.

**Siguiente paso:** en la materia → *Nuevo banco* → *Importar JSON* → pegar
`seeds/banco-trigonometria.json`.

---

#### H-031

**La marca de agua no cabía en enunciados cortos** · 🔒 Alta · Fase 2D · ✅ Cerrado

La primera versión insertaba **un bit por espacio** entre palabras. Un enunciado
de trece palabras tiene doce espacios, así que de una marca de dieciséis bits
solo entraban doce.

Y una marca incompleta **coincide con la de otra persona**. La primera prueba lo
enseñó de inmediato: un texto marcado para el intento 101 fue atribuido a 101,
pero por una coincidencia parcial que con otro reparto habría señalado a
cualquiera.

Este módulo produce la frase «de aquí salió el examen filtrado». Con una marca
truncada, esa frase es una acusación falsa contra un estudiante concreto.

**Resolución:** la secuencia completa se reparte entre los espacios disponibles;
si hay pocos, cada espacio lleva varios caracteres. Además se repite **tres
veces**, y `identify` exige una marca **entera** —con menos de 16 bits devuelve
«no concluyo» en vez de un nombre—.

**Medido, no supuesto:** basta con **un tercio** del enunciado copiado para
atribuirlo, y con 40 estudiantes hay **cero falsos positivos**. Hay una prueba
para cada una de las dos afirmaciones.

**Lo que sigue sin cubrir, y está documentado en el propio módulo:** una FOTO de
la pantalla no conserva la marca —solo sobrevive al copiar y pegar—, y quien sepa
que existe puede borrarla con una expresión regular.

---

#### H-032

**El ítem canario se delataba solo** · 🔒 Alta · Fase 2D · ✅ Cerrado

El diseño inicial ponía `points = 0` al canario para que no puntuara. Correcto en
la intención y desastroso en la ejecución: **el ítem viaja al cliente con su
puntaje**. Un ítem que vale cero entre otros que valen uno se distingue a simple
vista abriendo la respuesta de la API —o comparando dos exámenes—.

Un canario reconocible no vale nada. Es la calle falsa del mapa dibujada en rojo.

**Resolución:** el puntaje se deja intacto; quien decide que no cuenta es el
**calificador**, que salta los ítems marcados como canario. La base guarda la
verdad, la nota la decide quien califica, y el cliente ve un examen homogéneo.

Hay una prueba que recorre los ocho ítems servidos y exige que **todos declaren
el mismo puntaje**. Y otras dos que verifican lo que el canario nunca debe hacer:
ni sumar ni **restar** nota. Un control cuyo único propósito es vigilar no puede
costarle puntos a quien no hizo nada.

---

#### H-033

**El canario caía en una pregunta distinta para cada estudiante** · 🔒 Alta · Fase 2D · ✅ Cerrado

El error más serio de la fase, y el más silencioso: **la función existía, corría
sin fallar, y no podía detectar absolutamente nada.**

`pickCanaryPositions` elegía la *posición* del canario usando la semilla del
**intento**, que es un UUID distinto por estudiante. Resultado: a Ana le tocaba
el canario en la pregunta 3 y a Luis en la 7. La detección consiste justamente en
que dos personas respondan **la misma pregunta** y una reproduzca la variante de
la otra — con preguntas distintas no hay nada que comparar, y la consulta de
coincidencias devolvía siempre vacío.

**Cómo apareció:** la prueba de integración falló con «debe quedar registrada la
coincidencia». Sin esa prueba, el canario habría llegado a un examen real
pareciendo funcionar.

**Resolución:** `pickCanaryQuestions` elige **qué preguntas** son canario a partir
de la semilla de la **evaluación**. Todos los estudiantes comparten la misma
pregunta; lo que cambia entre ellos es la variante correcta. Al elegir por
identificador de pregunta y no por posición, además sigue funcionando con las
preguntas barajadas.

**Lo que se perdió en el camino, y por qué está bien:** la regla anterior de
«nunca la primera ni la última pregunta» —pensada para evitar los dos momentos
con más respuestas al azar— dejó de tener sentido: con las preguntas barajadas,
la misma pregunta ocupa una posición distinta en cada examen, así que no existe
una posición que evitar.

**Lección:** una función que corre sin errores no es una función que funciona. Lo
que la delató no fue el código sino la prueba que la usaba como se usa de verdad,
con dos estudiantes en vez de uno.

---

#### H-034

**Una condición nueva para iniciar rompe a todos los clientes a la vez** · ⚖️ Media · Fase 2D · ✅ Cerrado

Activar la declaración **por defecto** (`require_declaration = 1`) dejó en rojo
las 25 entregas simultáneas y buena parte de la suite: ningún cliente enviaba la
aceptación, y el servidor la exigía.

No fue un error, fue el aviso barato de un problema caro. Sin ese aviso, lo
mismo habría ocurrido **en clase**, con el grupo entero delante y el examen sin
poder empezar.

**Dos decisiones que salieron de ahí:**

- **La comprobación ocurre antes de consumir un intento.** Si alguien llega sin
  aceptar —o sin Safe Exam Browser— se le niega la entrada, pero no se le gasta
  su único intento. Castigarlo por una casilla sin marcar sería castigarlo por la
  interfaz, no por su conducta. Hay una prueba dedicada.
- **La declaración se pide con el hash de su versión**, no con un `true`. Si el
  texto se actualiza a mitad de semestre, una pestaña abierta con la redacción
  anterior no puede dar por aceptado algo que el estudiante nunca vio. El intento
  guarda qué versión exacta aceptó.

Las 39 llamadas de las pruebas se centralizaron en un helper `startAttempt()` en
vez de repetir el hash en cada una: así las pruebas siguen hablando de lo que
prueban, y quien quiera comprobar el rechazo usa `post` directamente.

---

#### H-035

**Los archivos `._*` de macOS rompen `node --test`** · 🐛 Baja · Fase 2D · ✅ Cerrado

El proyecto vive en un SSD externo con formato exFAT. macOS no puede guardar ahí
los atributos extendidos, así que escribe un archivo AppleDouble paralelo por
cada archivo tocado: `._environment.test.js` junto a `environment.test.js`.

`node --test` los toma por pruebas, intenta ejecutarlos y falla con
`SyntaxError: Invalid or unexpected token` — **tres fallos que no corresponden a
ninguna prueba real**, y cuyo mensaje no sugiere en absoluto la causa.

Aparecieron 94 en total, incluidos algunos dentro de `tests/`.

**Resolución:** un `pretest` en `package.json` los borra antes de cada ejecución.
Ya estaban en `.gitignore`, pero eso solo evitaba versionarlos, no que el
ejecutor de pruebas los leyera.

**Por qué se registra algo tan menor:** porque el síntoma —tres archivos de
prueba con error de sintaxis que nadie escribió— es de los que hacen perder media
hora buscando en el sitio equivocado. Va a volver a pasar en cuanto se escriba
desde otra herramienta.

En su momento se propuso como explicación de [H-028](#h-028), el fallo
intermitente. **No lo era**: eran dos problemas distintos que producían fallos
intermitentes en la misma suite, y H-028 resultó ser interferencia del entorno.

---

#### H-036

**El canario se delataba en la revisión de notas** · 🔒 Alta · Fase 2E · ✅ Cerrado

[H-032](#h-032) tapó la fuga en la entrega del examen, pero quedó abierta la
otra puerta: **la revisión de notas**.

Un estudiante que respondió su propia variante del canario veía esto:

```
  pos 0  correcta: sí
  pos 1  correcta: sí
  pos 2  correcta: NO      ← el canario
  pos 3  correcta: sí
  pos 4  correcta: sí
  pos 5  correcta: sí

  nota: 5,0 / 5,0
```

**Cinco de seis correctas y nota perfecta.** Cualquiera lo nota. Y basta con
comparar esa pregunta con un compañero para descubrir que a cada uno le dieron
una «correcta» distinta — el mecanismo entero, expuesto en la primera revisión.

**Resolución:** los canarios se excluyen de `result.detail`. El estudiante ve las
preguntas que se le calificaron, y las cuentas cuadran.

**El precio, que conviene conocer:** quien cuente las preguntas verá una menos de
las que respondió.

**Lo que enseña sobre el diseño:** canario y retroalimentación detallada están en
tensión permanente. Cada superficie nueva que muestre corrección por ítem es una
puerta nueva por la que el canario puede escaparse. Conviene revisarlo cada vez
que se añada una.

---

#### H-037

**`Number(null)` volvió a aparecer, ahora en las notas de sustentación** · 🔒 Alta · Fase 2E · ✅ Cerrado

El mismo descuido de [H-024](#h-024), en un módulo distinto, escrito meses
después, por la misma persona que ya lo había corregido una vez.

`resolveDefense` hacía `Number(provisionalGrade)`. Como `Number(null)` es **0**,
un intento sin nota calculada entraba como si hubiera sacado cero — y la
sustentación lo **confirmaba**, dejando ese cero firme. El estudiante recibía una
nota que nadie calculó, respaldada por un acto formal de verificación.

Había una **segunda copia** del mismo error en la ruta: `entry.grade ?? 0` al
crear la ficha convertía la ausencia de nota en un cero antes incluso de llegar
al cálculo.

**Cómo apareció:** la prueba `rechaza una nota provisional que no es numero`
falló. La escribí esperando que pasara sin más.

**Resolución:** comprobación explícita de ausencia antes de convertir, en las dos
capas. Las entregas sin nota se **apartan del muestreo** y se informan aparte:
necesitan que la docente las mire, no un sorteo.

**Lección, y no es sobre JavaScript:** una corrección puntual no vacuna contra el
patrón. `Number()` sobre datos que pueden faltar es una trampa que va a reaparecer
cada vez que se escriba un módulo nuevo que decida sobre personas. Lo que la
detectó las dos veces fue la misma costumbre: escribir primero la prueba del caso
ausente.

---

#### H-038

**El sorteo tenía que ser reproducible, no aleatorio** · ⚖️ Fase 2E · ✅ Aceptado

La selección por muestreo usa un hash determinista sobre el identificador del
intento y el de la evaluación, no `Math.random()`.

**Por qué:** un estudiante sorteado va a preguntar «¿por qué a mí y no a otro?».
Con un aleatorio del sistema, la única respuesta posible es «porque sí» — y esa
respuesta no sostiene nada si la pregunta la hace un acudiente o una dirección de
programa. Con un sorteo reproducible, la lista se puede rehacer meses después y
sale idéntica.

Se comprueba además que el valor del sorteo **no siga el orden de la lista**: si
lo siguiera, sustentar tocaría siempre a los primeros del salón y el muestreo
dejaría de ser impredecible, que es de donde sale todo su efecto.

**Consecuencia de [H-025](#h-025) que solo se ve aquí:** el muestreo reutiliza la
supresión de señales del grupo. Sin ella, un umbral mal calibrado marcaría a
todo el curso, los marcados entran siempre, y la sustentación volvería a costar
una clase entera — exactamente lo que el muestreo existe para evitar.

---

#### H-039

**«No se presentó» no puede resolverse como «no sustentó»** · ⚖️ Fase 2E · ✅ Aceptado

El resultado `absent` **no pone cero y no cierra el intento**. Deja la nota en
suspenso y devuelve una explicación que lo dice.

**Por qué:** quien no se presenta puede haber estado enfermo, haber tenido un
choque de horario o no haberse enterado. Un cero automático convertiría una
inasistencia en una sanción por fraude — una acusación que el sistema no tiene
con qué sostener, y que además quedaría escrita en el registro de auditoría como
si fuera un hallazgo.

Es la misma línea que atraviesa las fases 2C y 2D: el sistema **prioriza y
registra**; quien acusa, si hay que acusar, es una persona.

**Regla emparentada, y esta sí es del cálculo:** bajo la política de confirmación
la sustentación **nunca sube** la nota. Verificar que el trabajo es suyo confirma
lo que ya obtuvo; no es una segunda oportunidad de mejorarlo. Hay una prueba que
lo recorre para cada combinación de nota y resultado. Si se quiere que la
sustentación sume, esa es exactamente la política `weighted`, y se elige a
propósito.

---

#### H-040

**El tipo de archivo se deduce del contenido, no de lo que diga el cliente** · 🔒 Alta · Fase 3 · ✅ Cerrado

La subida de procedimientos es la primera vez que la plataforma acepta un
**archivo de fuera**. Es la superficie de ataque más clásica que existe, así que
se cerró antes de escribirla y no después:

| Riesgo | Qué se hace |
|---|---|
| `foto.jpg` que en realidad es `<?php …>` | El tipo se identifica por los **primeros bytes**, con lista blanca. La cabecera `Content-Type` la elige quien sube; la firma del archivo, no |
| `../../../etc/passwd` como nombre | El nombre en disco lo pone el servidor: un **UUID**. El original solo se guarda como texto |
| Archivo servido como estático | Viven en `storage/uploads/`, **fuera del webroot**. La única vía es una ruta autenticada |
| Clave de almacenamiento manipulada | `resolveStoragePath` valida el formato **y** comprueba que la ruta resultante caiga dentro del directorio de subidas |
| Nombre con comillas en `Content-Disposition` | Se sanea antes de ponerlo en la cabecera: uno con comillas o saltos de línea permite inyectar cabeceras |
| Archivo de 2 GB | El tamaño se comprueba sobre los bytes **ya decodificados**, antes de escribir nada |

Se aceptan solo JPG, PNG, HEIC, WebP y PDF: es lo que sale de la cámara de un
teléfono o de un escáner, y cada formato de más es superficie de ataque sin
contrapartida.

**Detalle que casi se escapa:** WebP es un contenedor RIFF. Comprobar solo los
cuatro bytes `RIFF` habría dejado entrar cualquier `.wav` como imagen, así que se
verifica también el subtipo.

**Además, dos decisiones sobre los datos personales:** los archivos se escriben
con permisos `0600` —llevan el nombre y la letra de un estudiante, no tienen por
qué ser legibles para otros usuarios de la máquina— y se guarda el **SHA-256** de
cada uno, que permite demostrar que el archivo sobre el que se calificó es el
mismo que sigue en disco.

---

#### H-041

**El Módulo 3 era inalcanzable desde la interfaz** · 🐛 Alta · Fase 3 · ✅ Cerrado

El esquema de validación de evaluaciones tenía
`kind: z.enum(["quiz", "diagnostic"])` desde la Fase 2A. La tabla sí admitía
`manual` e `hybrid` —están en la migración 003 desde el principio— pero **la API
rechazaba crearlas**.

Es decir: se podía construir el módulo entero, con su fórmula, sus rúbricas y su
almacenamiento, y no habría servido para nada porque no había forma de crear una
evaluación que lo usara. Lo encontré al añadir el enlace «Calificar» y darme
cuenta de que nunca aparecería.

**Resolución:** se abrió el enum y se añadieron los campos que faltaban —
`rubricId`, `answerWeight`, `procedureWeight`, `missingProcedurePolicy`— en el
esquema, en el `UPDATE` del repositorio y en la respuesta de la API, además del
formulario en el panel.

**Lección:** un módulo se termina cuando se puede *usar*, no cuando compila y
pasa las pruebas. Las pruebas de la Fase 3 creaban las evaluaciones llamando
directamente al repositorio, así que ninguna habría detectado esto.

---

#### H-042

**Las pruebas escribían en el almacén real de procedimientos** · 🐛 Media · Fase 3 · ✅ Cerrado

`TEST_CONFIG` apuntaba `uploadDir` a `storage/uploads`, el directorio de
producción. Las pruebas de adjuntos habrían ido dejando fotos falsas mezcladas
con los procedimientos reales de estudiantes, sin borrarlas nunca.

**Resolución:** cada `createTestApp()` crea su propio directorio temporal y lo
borra al cerrar. Se hace por app y no uno global porque las suites corren en
paralelo: con carpeta compartida, terminar una borraría los archivos de otra.

**Por qué se registra:** el bug no habría roto ninguna prueba —habrían pasado
todas—, solo habría ido ensuciando un directorio con datos personales reales. Los
fallos que no fallan son los que sobreviven.

---

#### H-043

**Una nota publicada no se puede cambiar sin retirarla antes** · ⚖️ Fase 3 · ✅ Aceptado

Calificar una ficha ya publicada devuelve `409` y pide retirarla primero.

**Por qué el paso extra:** entre publicar y cambiar hay una diferencia que el
estudiante ya vivió. Si la nota cambia sin más, alguien vio un 4,2 y al día
siguiente ve un 3,1 sin que nada lo marque. El paso de «retirar» obliga a un acto
consciente y —esto es lo que importa— deja en auditoría **quién** la retiró,
**cuándo** y **cuál era** la nota anterior.

`grading.unpublished` guarda más detalle que `grading.published` a propósito:
retirar una nota que el estudiante ya vio es lo que genera reclamaciones.

**Regla emparentada:** la nota final **nunca** llega del cliente. Se recalcula
siempre desde la rúbrica guardada; hay una prueba que envía a la vez una rúbrica
que da 1,0 y un `finalGrade: 5` y verifica que se guarda 1,0. Es el hallazgo C2
aplicado al módulo que decide el acta.

**Lo que sostiene una reclamación**, y por eso se guarda entero: `formula_snapshot`
congela con qué números se calculó —notas, pesos, política y el momento—, así que
la nota se puede reconstruir meses después aunque la evaluación se haya
reconfigurado.

---

#### H-044

**El generador por plantillas produce ítems que apenas evalúan** · ⚖️ Media · Fase 4 · ⏳ Abierto

Al portar el generador aparecieron **dos caminos con calidades incomparables**:

**Matemáticas** — pasa por los generadores paramétricos de la Fase 2B:

> ¿Cuánto es el 50 % de 250? → **125**
> Resuelve para x: −9x + 9 = −72 → **9**

Ejercicios reales, con respuesta verificable y distractores calculados.

**Cualquier otra área** — pasa por plantillas:

> Según el caso presentado, ¿cuál de las siguientes opciones aplica correctamente
> el concepto de "Probabilidad básica" en Estadística?
> → *Integra correctamente el concepto de "Probabilidad básica" con las exigencias
> del caso descrito.*

Ese ítem **parece** una pregunta y no evalúa casi nada: las opciones hablan de
«aplicar correctamente el concepto» sin decir nunca cuál sería esa aplicación, así
que se responden por forma —la afirmativa suele ser la correcta— y no por saber.

**No es un defecto de la extracción.** Es cómo funciona la herramienta original,
y se portó tal cual a propósito: reescribir las plantillas al migrar habría hecho
imposible comparar los resultados de la versión nueva con los de la vieja.

**Lo que sí se hizo:**

- El servicio devuelve `quality: "templated" | "generated"` y la API un `warning`
  explícito cuando toca plantillas.
- La interfaz lo adelanta **antes** de generar, mientras se escribe la temática,
  para no descubrirlo después de producir treinta ítems.
- La revisión ítem por ítem es obligatoria, y con estos ítems no es un trámite:
  es donde se convierten en preguntas de verdad.

**Sigue abierto** porque la solución de fondo es otra: más familias de
generadores paramétricos, como los 23 que ya existen para matemáticas y
trigonometría. Mientras tanto, para áreas fuera de matemáticas conviene tratar el
resultado como un **borrador para editar**, no como un examen.

---

#### H-045

**Las preguntas sin revisar se descartaban en silencio** · 🐛 Media · Fase 4 · ✅ Cerrado

`publish()` contaba las descartadas así:

```js
const questions = questionRepo.listQuestions(bankId);   // ← solo las ACTIVAS
const revisadas = questions.filter((q) => q.reviewed_at && q.is_active);
// skipped = questions.length - revisadas.length  →  siempre 0
```

Como `listQuestions` devuelve por defecto solo las activas —y activas son
justamente las ya revisadas— el recuento de descartadas daba **cero siempre**.
Con 8 preguntas generadas y 6 revisadas, la plataforma publicaba 6 y decía «todas
revisadas».

Lo vi en la demostración de extremo a extremo, no en una prueba: el número
cuadraba consigo mismo y solo al comparar con el borrador se notaba que faltaban
dos.

**Resolución:** `{ includeInactive: true }` al contar, y el aviso ahora dice
«2 pregunta(s) quedaron fuera por no estar revisadas» — en la respuesta de la API
y en el diálogo de publicación, antes de confirmar.

**Lección:** un valor por defecto pensado para el caso común («no me muestres las
inactivas») se vuelve un error cuando el código que lo usa necesita justo lo
contrario. Los recuentos que se comparan contra sí mismos no detectan que les
falta la mitad de los datos.

---

#### H-046

**Corregir la respuesta correcta al revisar no hacía nada** · 🔒 Alta · Fase 4 · ✅ Cerrado

El fallo más serio de la fase, y el más silencioso.

`updateQuestion(id, fields, options)` reemplaza las opciones **solo si se le
pasan como tercer argumento**. El servicio las metía dentro de `fields`:

```js
questionRepo.updateQuestion(questionId, changes);   // changes.options se ignora
```

Resultado: durante la revisión se podía editar el enunciado y el tema —eso sí
funcionaba— pero **cambiar cuál era la opción correcta no tenía ningún efecto**.
La interfaz confirmaba el guardado, la pregunta se marcaba como revisada, y
conservaba la clave anterior.

Es exactamente el peor modo de fallar de este módulo: la revisión existe para
corregir ítems generados automáticamente, y la corrección más importante —cuál
es la respuesta— era la única que no se aplicaba. Un diagnóstico entero podía
salir con las claves originales después de haberse revisado una por una.

**Cómo apareció:** la prueba «se puede editar al revisar» comparaba la opción
correcta después de editarla y encontró `'-96' !== '4'`.

**Resolución:** desestructurar las opciones fuera de los campos y pasarlas como
corresponde. Tres líneas.

**Lección:** una firma con un parámetro opcional en tercera posición es una
trampa esperando a alguien. Ignorar en silencio una propiedad que no se
reconoce —en vez de fallar— es lo que convierte un descuido de llamada en un
error de datos. Si `updateQuestion` hubiera rechazado un campo `options`
inesperado, esto no habría llegado a existir.

---

#### H-047

**`percentile()` aceptaba porcentajes y devolvía el máximo** · 🐛 Media · Fase 5 · ✅ Cerrado

La función de la Fase 2C espera una **fracción** entre 0 y 1, y recortaba la
entrada con `Math.min(1, Math.max(0, p))`. Al reutilizarla en el libro la llamé
con `25` y `75` — porcentajes, que es como se piensan los percentiles— y los dos
se recortaron a `1`:

```
promedio 3.67   mediana 4.13   p25 5   p75 5
```

Un percentil 25 igual al 75 **y** igual al máximo. No salta a la vista en una
pantalla de estadísticas: hay que estar mirándolo, y lo vi por casualidad al
revisar la salida de la demostración.

**Resolución, en dos partes:**

1. Llamarla bien: `0.25` y `0.75`.
2. Que **falle en vez de mentir**. Ahora lanza `RangeError` si recibe algo fuera
   de `[0, 1]`. Los tres callers previos ya pasaban fracciones, así que el cambio
   no rompe nada — solo cierra la puerta.

**Lección, y es la misma de [H-046](#h-046):** recortar una entrada fuera de rango
es aceptar un error en silencio. `Math.min` parece defensivo y en realidad
convierte una llamada equivocada en un resultado plausible, que es mucho peor que
una excepción.

---

#### H-048

**El estudiante veía «100 % cursado» a mitad de semestre** · 🐛 Media · Fase 5 · ✅ Cerrado

La vista del estudiante calculaba el porcentaje cursado **sobre lo publicado**.
Como solo trae lo publicado, el cociente daba siempre 1:

> Matemáticas Fundamentales — actual 5/5 **(100 % cursado)**

…con dos de cuatro evaluaciones hechas. El estudiante entendía que había
terminado el curso.

**Resolución:** una consulta aparte trae el peso **total configurado** del curso,
incluidas las evaluaciones que aún no se aplican. La cobertura se calcula contra
ese total.

**Por qué importa más de lo que parece:** todo el módulo se sostiene en distinguir
«actual» de «proyectada». Un 5,0 con el 50 % cursado no es lo mismo que un 5,0 con
el curso terminado, y si la cobertura miente, las dos cifras dejan de significar
nada.

---

#### H-049

**«No presentó» se mostraba como «calificada, sin publicar»** · 🐛 Media · Fase 5 · ✅ Cerrado

La consulta de la matriz usa `LEFT JOIN` triple, así que devuelve fila para cada
par (estudiante, evaluación) **aunque no haya entrega**. En esas filas
`published` sale `0`, y la matriz las pintaba como «calificada, sin publicar».

Son dos cosas distintas y la diferencia decide a quién buscar:

| Estado | De quién es | Qué hacer |
|---|---|---|
| No presentó | Del estudiante | Hablar con él |
| Calificada, sin publicar | De la docente | Publicarla |

Mostrarlas igual hace perseguir a la persona equivocada.

**Resolución:** el repositorio descarta las filas sin `source` —sin intento, sin
calificación manual y sin sustentación—, y entonces la celda simplemente no
existe y se pinta como ausente. Se filtra en el repositorio y no en la vista
porque es una propiedad del dato, no de cómo se dibuja.

---

#### H-050

**Una prueba de la Fase 2B era frágil por diseño** · 🐛 Media · Fases 2B/5 · ✅ Cerrado

`tests/security/parametric.test.js` comparaba **un par** de estudiantes y exigía
que copiar la respuesta del otro fallara **siempre**.

Pero la afirmación que sostiene la parametrización es **estadística, no
absoluta**: con un generador de rango finito, dos estudiantes pueden recibir por
azar el mismo ejercicio, y entonces copiar sí funciona. La prueba fallaba
legítimamente una vez cada varias corridas.

Ese es el peor tipo de prueba: **la que enseña a ignorar los fallos rojos**. Y
durante dos fases contribuyó a que atribuyera a [H-028](#h-028) fallos que no
eran del entorno.

**Resolución:** se mide sobre **276 pares** (24 estudiantes) y se exige que la
tasa de éxito al copiar quede muy por debajo del azar. La prueba imprime el
número real, porque la afirmación «la parametrización sirve» tiene que poder
comprobarse y no solo pasar:

```
copiar acierta en 0.7 % de 276 pares (azar con 4 opciones: 25 %)
```

**Lección:** cuando lo que se afirma es una tendencia, la prueba tiene que medir
una tendencia. Una aserción absoluta sobre una muestra de uno no prueba la
afirmación **y además** falla sola.

---

#### H-051

**`storage.js` era binario para grep, diffs y linters** · 🐛 Media · Revisión general · ✅ Cerrado

Al buscar exportaciones sin usar, `sniffType` no aparecía **ni en su propio
archivo**. La causa: la expresión regular de `safeFileName` contenía tres
**bytes de control literales** —NUL, 0x1F y DEL— en vez de sus escapes.

```
$ file src/services/grading/storage.js
src/services/grading/storage.js: data          ← no "UTF-8 text"
```

Funcionaba perfectamente: como regex, un rango de bytes literales equivale al
mismo rango escrito con escapes, y las 23 pruebas del módulo pasaban.

**Lo que rompía era todo lo demás.** `grep` lo salta por binario, los diffs lo
muestran como bloque opaco, y cualquier linter que respete la detección de
binarios no lo analiza — **precisamente en el archivo que valida las subidas de
archivos**, que es donde más falta hace una revisión.

**Resolución:** `\u0000-\u001f\u007f` en lugar de los bytes crudos.
Comportamiento verificado idéntico en los tres casos de saneamiento.

**Lección:** un archivo puede estar correcto y ser invisible para las
herramientas. Vale la pena comprobar de vez en cuando que todo el código fuente
es texto: `file` sobre el árbol tarda un segundo.

---

#### H-052

**Consulta repetida por criterio en la vista del estudiante** · ⚙️ Baja · Revisión general · ✅ Cerrado

En `/my/calificaciones`, `listScores` se llamaba **dentro** del `map` de
criterios, devolviendo el mismo resultado en cada vuelta:

```js
gradingRepo.listCriteria(g.rubric_id).map((c) => {
  const score = gradingRepo.listScores(g.id).find(...)   // ← una consulta por criterio
```

Con la rúbrica de ejemplo son cuatro consultas idénticas por ficha.

**Resolución:** leer los puntajes una vez e indexarlos por criterio, en un helper
con nombre.

**Contexto que importa, y por eso es de prioridad baja:** medido con 40
estudiantes × 15 ítems, el endpoint más pesado de toda la plataforma tarda
**8,8 ms** y una presentación completa del grupo, 0,6 s. Aquí no hay un problema
de rendimiento que resolver. Se corrigió porque el patrón es incorrecto y se
copia con facilidad, no porque se notara.

---

#### H-053

**Cinco copias del mismo `toNumber`, y no por estilo** · ⚙️ Media · Revisión general · ✅ Cerrado

`toNumber`, `round2` y `clamp` estaban duplicadas en cinco módulos —analytics,
grading, defense, gradebook—.

La duplicación de `toNumber` **no es un problema de estilo**: es la corrección de
[H-024](#h-024), que hubo que volver a aplicar en [H-037](#h-037) y una tercera
vez en la Fase 5, porque cada módulo nuevo volvía a escribir `Number()` a secas y
volvía a convertir una ausencia en un cero.

**Un arreglo que hay que acordarse de aplicar cuatro veces no es un arreglo.**

**Resolución:** `src/lib/numbers.js`, con las tres razones concretas —latencia
ausente, nota provisional ausente, procedimiento no entregado— escritas en el
propio módulo, para que el sexto que lo importe entienda qué está heredando.

**Detalle del proceso:** al quitar las reexportaciones intermedias se rompieron
15 pruebas de golpe. Las pruebas hicieron su trabajo; el refactor se completó con
616/616 en verde.

---

#### H-054

**El único archivo de rutas con SQL propio** · ⚙️ Baja · Revisión general · ✅ Cerrado

`reconciliation.routes.js` preparaba sus cinco consultas directamente, saltándose
la regla de que el SQL vive solo en repositorios. Era la única excepción del
proyecto, heredada de la Fase 1, y **una regla que se rompe en un sitio es una
sugerencia en todos**.

**Resolución:** las consultas se movieron a `legacy.repo.js`, que ya existía y
gestiona esa misma tabla.

**Lo que hizo falta antes de tocarlo:** ese archivo tenía un **35 % de
cobertura**, así que las 608 pruebas verdes no significaban que el refactor fuera
seguro. Se verificó el flujo a mano y después se escribieron **8 pruebas de
integración** que lo cubren de extremo a extremo. Refactorizar código sin pruebas
es cambiarlo a ciegas.

---

#### H-055

**Sin copia de respaldo ni linter para producción** · ⚠️ Alta · Revisión general · 🟡 Parcial

Los scripts `backup` y `lint` figuran en §16.3 del plan y **no existen**. Tampoco
hay artefactos de despliegue.

De los dos, el que importa es el **respaldo**: `storage/app.db` contiene notas
reales, datos personales y las fotos de los exámenes, y hoy no hay ningún
procedimiento definido para respaldarlo ni —más importante— para **restaurarlo**.
Una copia que nunca se ha restaurado no es una copia.

Con SQLite en modo WAL, copiar el archivo con el servidor encendido puede
producir un respaldo corrupto: hay que usar `VACUUM INTO` o la API de backup en
línea.

**Resuelto el respaldo** (`npm run backup`): usa `VACUUM INTO`, copia también
los adjuntos, escribe un manifiesto con el SHA-256 y las instrucciones de
restauración, y trae `npm run backup:verify` para comprobar la copia. Medido
sobre la base real: 17 ms. Verificado abriendo la copia y contando filas.

**Sigue pendiente el linter**, y con él el resto de la Fase 6: HTTPS + HSTS en el
proxy, gestor de procesos, aviso de privacidad y la lista de §16.4.

---

#### H-056

**El cierre de intentos vencidos no lo llamaba nadie** · 🐛 Alta · Revisión de despliegue · ✅ Cerrado

`closeExpiredAttempts()` existía desde la Fase 2A, estaba exportada, funcionaba…
y **ninguna línea del proyecto la invocaba**. Ni el servidor, ni una ruta, ni una
prueba.

El cierre por tiempo solo ocurría cuando el estudiante **tocaba** la plataforma:
`startOrResume` y `saveAnswer` comprueban el plazo y finalizan. Quien cerraba el
portátil y se iba dejaba su intento en `in_progress` **para siempre**.

**Lo que habría pasado en el primer examen real**, y es cuestión de tiempo que
alguien se vaya antes:

- El estudiante se queda **sin nota**: su intento nunca se califica.
- El monitor lo muestra como «presentando» indefinidamente.
- El libro de calificaciones no tiene su nota, y la definitiva del curso sale mal.

**Resolución:** un barrido cada minuto en `server.js`, con `unref()` para no
retener el proceso y `clearInterval` en el apagado ordenado. El fallo del barrido
se registra pero no propaga: un error en una tarea de fondo no puede tumbar el
servidor a mitad de un examen.

Se añadieron **5 pruebas de integración**, incluida la de que barrer dos veces es
inocuo —que es lo que permite ejecutarlo cada minuto sin miedo—.

**Lección:** el detector de código muerto marcó esta función y la descarté como
falso positivo porque «se exporta, alguien la usará». Nadie la usaba. Una función
exportada y jamás invocada merece una comprobación, no el beneficio de la duda.

---

#### H-057

**`TRUST_PROXY` mal puesto bloquea el acceso a todo el campus** · ⚠️ Alta · Despliegue · ⏳ Abierto

`TRUST_PROXY` vale **0** por defecto. Detrás de un proxy inverso —nginx, Caddy,
Cloudflare— eso hace que `req.ip` sea la dirección del proxy **para todo el
mundo**.

El limitador de tasa general sobrevive porque desde [H-002](#h-002) se indexa por
sesión con la IP como respaldo. Pero **el de inicio de sesión no tiene sesión
todavía** y usa `req.ip`:

```js
/** Login: 5 intentos fallidos por IP cada 15 minutos. */
```

Con `TRUST_PROXY=0` detrás de un proxy, esos 5 intentos son **compartidos por
toda la institución**: cinco fallos de cualquier persona dejan al grupo entero
sin poder entrar durante 15 minutos. En mitad de un examen, eso es el examen
perdido.

Ponerlo **demasiado alto** tiene el problema inverso: `X-Forwarded-For` se
falsifica y el límite deja de existir.

**Qué hacer al desplegar:** contar los proxies que hay delante y poner ese número
exacto. Con un solo nginx, `TRUST_PROXY=1`. Comprobarlo después mirando que
`audit_log.ip_hash` **no** sea idéntico para todos los usuarios: si lo es, está
mal.

Queda abierto porque no es un defecto del código —el valor correcto depende de
dónde se instale— sino un requisito de despliegue que hay que verificar en el
sitio.

---

#### H-058

**Reiniciar la evaluación de un estudiante daba error 500** · 🐛 Alta · Operación · ✅ Cerrado

Al pedir un botón para reiniciar la evaluación a quien se le corta el examen,
resultó que la operación **ya existía** —`POST /attempts/:id/void`, con su botón
«Anular» en el monitor— y que **nunca había funcionado**.

El flujo completo:

```
Ana responde 4 de 10 y se le cae la red
La docente anula el intento              → 200 OK
Ana vuelve a entrar                      → 500 INTERNAL_ERROR
```

**La causa:** dos contadores que parecían lo mismo.

- `countForStudent` excluye los anulados — correcto, es lo que devuelve la
  oportunidad de presentar.
- El número del intento nuevo salía de **ese mismo recuento** (`used + 1`).

Con un intento anulado, `used` volvía a 0, así que el nuevo se numeraba `1` y
chocaba con el `UNIQUE (assessment_id, student_id, attempt_number)` del anulado,
que sigue en la tabla.

**Resolución:** `maxAttemptNumber()`, que mira el máximo **incluidos los
anulados**. Los dos contadores responden preguntas distintas y ahora se llaman
distinto: *cuántos cuentan para el límite* y *qué números ya se usaron*.

**Lo que se construyó encima**, ya que el arreglo era la mitad del trabajo:

- `POST /attempts/:id/reiniciar`, separado de `/void` aunque por debajo hagan lo
  mismo. **Reiniciar es una reparación; anular es una sanción**, y la auditoría
  guarda `attempt.reset` frente a `attempt.voided` con el motivo. Meses después,
  ante una reclamación, esa diferencia es justo lo que hay que demostrar.
- Exige un motivo de al menos 5 caracteres, y guarda cuánto llevaba respondido.
- **Avisa si la evaluación está cerrada**: reiniciar entonces deja al estudiante
  sin el intento viejo y sin poder hacer uno nuevo. Se avisa en vez de impedirlo,
  porque puede ser deliberado.
- El intento anterior **no se borra**: sus respuestas y su telemetría siguen ahí.
- Diálogo propio en el monitor, en vez del `window.prompt` que tenía «Anular».
- **9 pruebas**, incluida la del 500 y la de que un estudiante no puede
  reiniciarse a sí mismo —que sería un intento infinito con pulsar un botón—.

**Lección:** que una función esté expuesta en la interfaz no significa que se
haya ejercitado nunca. «Anular» llevaba desde la Fase 2A con su botón visible, y
la primera vez que alguien recorrió el camino completo fue hoy. Igual que
[H-056](#h-056): código presente, exportado, y jamás recorrido de extremo a
extremo.

---

#### H-059

**El servidor no arrancaba sin `pino-pretty`** · 🐛 Media · Docker · ✅ Cerrado

Al ejecutar la imagen en modo desarrollo, el contenedor moría al arrancar:

```
Error: unable to determine transport target for "pino-pretty"
```

`pino-pretty` colorea el log en desarrollo y es una **devDependency**. La imagen
se construye con `npm ci --omit=dev`, así que no está — y pino no lo comprueba:
falla al construir el logger, antes de que exista servidor alguno.

**Un detalle cosmético del registro impedía arrancar el servidor.** Ese es el
problema real, no la dependencia que falta.

**Resolución:** `require.resolve` antes de usarlo; si no está, se cae a JSON
—que es lo que se quiere en producción de todos modos—. Lo único que se pierde
es el color.

No afectaba a producción, donde el transporte ya era `undefined`. Pero dejaba
una trampa para cualquiera que ejecutara la imagen con `NODE_ENV=development`
para probar en local sobre HTTP, que es justo lo primero que se intenta.

---

#### H-060

**Los permisos del disco exFAT viajaban dentro de la imagen** · ⚙️ Media · Docker · ✅ Cerrado

El primer contenedor moría con `ENOENT` sobre `/app/src/server.js`. El archivo
estaba ahí; lo que fallaba era el permiso:

```
drwx------ root root /app/src      ← COPY conservó el 700 del disco de origen
$ docker run --user node ... cat /app/src/server.js
  permission denied
```

El proyecto vive en un SSD exFAT que da `700` a todo, y `COPY` conserva esos
permisos. Como la imagen ejecuta con el usuario `node` sin privilegios —lo
correcto—, el resultado era un servidor que no podía leer su propio código.

**Resolución:** `COPY --chown=node:node --chmod=…` en cada capa. Así la imagen
no depende de los permisos que tuviera la máquina donde se construyó, que es
como debe ser: el mismo `docker build` en otro equipo tiene que dar el mismo
resultado.

**Tercera aparición de [H-035](#h-035) por el camino:** los archivos `._*` de
macOS rompen también `docker build`, con un mensaje que no ayuda nada —
`failed to xattr ._README.md: operation not permitted`—. Ya están en
`.dockerignore`, pero el emisor de Docker los toca antes de aplicarlo, así que
hay que borrarlos antes de construir.

---

#### H-061

**Toda dirección era absoluta desde la raíz del dominio** · ⚙️ Media · Despliegue · ✅ Cerrado

La plataforma se iba a publicar en `https://lidis.usbcali.edu.co/quiz/`, un
dominio que ya comparte con otras seis aplicaciones. Contadas, había **391
direcciones** escritas desde la raíz: 120 `href`/`src` en las vistas, 105
llamadas a la API, 16 `url()` de fuentes en el CSS, las redirecciones del
servidor y el `Path` de la cookie de sesión.

Bajo un prefijo, ninguna de esas direcciones falla de forma limpia. `href="/css/arcade.css"`
no da 404: se la pide a la raíz del dominio, **donde contesta otra aplicación**.
Y `res.redirect("/login")` después de iniciar sesión saca al estudiante de la
plataforma sin decir a dónde fue.

**Resolución:** el prefijo se deduce de `APP_URL` (`src/lib/basePath.js`) y baja
por tres caminos, uno por cada clase de dirección:

| Dónde | Cómo |
|---|---|
| Rutas del servidor | `at("/login")` en el montaje; `req.basePath` en las redirecciones |
| Vistas | `{{BASE}}` en la plantilla, sustituido al servirla |
| JavaScript del navegador | `<meta name="base-path">` → `public/js/base.js` → `url()` |
| CSS | rutas relativas (`../fonts/`), que no dependen del prefijo |

**No hay una variable `BASE_PATH`.** Sale de `APP_URL` porque dos valores que
deben coincidir acaban algún día no coincidiendo, y el síntoma —un login que
redirige fuera de la aplicación— solo aparece en producción.

Dos detalles que se pagan caros si se olvidan:

- El `<meta>` no puede ser un `<script>` en línea: la CSP declara
  `scriptSrc: 'self'` sin `'unsafe-inline'` (ver [H-008](#h-008)), y esa
  directiva no se relaja por comodidad.
- `absoluteUrlFor` de Safe Exam Browser recibe ahora el **origen** y no
  `APP_URL`: `req.originalUrl` ya trae el prefijo, y concatenar la URL entera lo
  duplicaba. El hash habría dejado de coincidir y todos los intentos saldrían
  como `mismatch` — un fallo que solo se ve el día del examen.

También apareció que `tests/helpers/testApp.js` construye su configuración a
mano en lugar de pasar por `env.load()`, así que no heredó los campos nuevos.
Se le añadieron, y `buildApp` usa `config.basePath ?? ""` para que un
descuadre así no vuelva a producir rutas `"undefined/api"` sin ningún error que
lo explique.

**Cubierto por:** `tests/unit/basePath.test.js` y
`tests/integration/base-path.test.js` — que comprueba, entre otras cosas, que en
el HTML servido no queda **ninguna** dirección absoluta sin prefijo, y que
`/login` sin prefijo devuelve 404.

---

## 16. Anexos

### 16.1 Casos de prueba de la fórmula de calificación

Escala 0–5, `answer_weight = 0.20`, `procedure_weight = 0.80`.

| # | Escenario | R (respuesta) | Rúbrica | P | Nota final | Nota |
|---|---|---|---|---|---|---|
| 1 | Híbrida, todo perfecto | 5.00 | 10/10 | 5.00 | **5.00** | |
| 2 | Respuesta correcta, procedimiento parcial | 5.00 | 5/10 | 2.50 | **3.00** | 1.00 + 2.00 |
| 3 | Respuesta incorrecta, procedimiento correcto | 0.00 | 10/10 | 5.00 | **4.00** | Premia el proceso |
| 4 | Respuesta correcta, **sin** procedimiento (`zero_procedure`) | 5.00 | — | 0.00 | **1.00** | Solo el 20% |
| 5 | Respuesta correcta, sin procedimiento (`hold`) | 5.00 | — | — | **null** | Queda pendiente |
| 6 | Respuesta correcta, sin procedimiento (`void_attempt`) | 5.00 | — | 0.00 | **0.00** | Se anula |
| 7 | Parcial en ambos | 3.33 | 7/10 | 3.50 | **3.47** | 0.666 + 2.80 |
| 8 | 100% manual, con rúbrica | — | 8/10 | 4.00 | **4.00** | Sin componente en línea |
| 9 | 100% manual, sin calificar | — | — | — | **null** | `pending` |
| 10 | Pesos personalizados 30/70 | 4.00 | 6/10 | 3.00 | **3.30** | 1.20 + 2.10 |

El caso 3 merece atención: con 20/80, un estudiante con el procedimiento impecable y un error
aritmético al final obtiene 4.0. Es coherente con la intención pedagógica que describes, pero
conviene comunicárselo a los estudiantes de forma explícita al inicio del curso.

### 16.2 Rúbrica de ejemplo — procedimiento matemático

| Criterio | Puntos | Descripción |
|---|---:|---|
| Planteamiento | 2 | Identifica datos, incógnitas y estrategia adecuada |
| Desarrollo algebraico | 4 | Aplica correctamente las operaciones y propiedades |
| Justificación | 2 | Explica los pasos con lenguaje matemático apropiado |
| Notación y orden | 2 | Escritura clara, notación correcta, resultado destacado |
| **Total** | **10** | → escalado a 0–5 |

### 16.3 Comandos de npm previstos

```json
{
  "scripts": {
    "start":        "node --env-file=.env src/server.js",
    "dev":          "node --env-file=.env --watch src/server.js",
    "migrate":      "node src/db/migrate.js up",
    "migrate:down": "node src/db/migrate.js down",
    "seed:admin":   "node scripts/seed-admin.js",
    "migrate:legacy": "node scripts/migrate-legacy-data.js",
    "test":         "node --test tests/**/*.test.js",
    "test:security":"node --test tests/security/*.test.js",
    "lint":         "eslint src tests",
    "backup":       "bash scripts/backup.sh",
    "audit":        "npm audit --audit-level=moderate"
  }
}
```

### 16.4 Checklist previo al primer uso real

- [ ] `SESSION_SECRET` y `APP_SALT` generados aleatoriamente en producción
- [ ] Contraseña de administrador cambiada; no hay credenciales por defecto en ningún archivo
- [ ] HTTPS activo con certificado válido y HSTS
- [ ] Copia de respaldo ejecutada **y restaurada** en un entorno de prueba
- [ ] Suite de seguridad en verde
- [ ] Ensayo del examen con 3–5 estudiantes voluntarios
- [ ] `data/` y `storage/` confirmados fuera de git (`git check-ignore -v data storage`)
- [ ] Aviso de privacidad publicado y aceptado en el registro
- [ ] Plan B escrito: qué hacer si el servidor cae a mitad de examen

---

## 17. Arquitectura limpia y separación frontend/backend

> Esta sección es el plan técnico para evolucionar la aplicación actual —que ya tiene una
> separación razonable— hacia una separación formal y escalable. No requiere reescritura:
> se ejecuta de forma incremental, fase a fase, sin romper lo que funciona.

### 17.1 El problema de fondo

La arquitectura actual tiene dos tensiones no resueltas:

1. **El servidor sirve HTML y también la API.** Las vistas HTML viven en `src/views/` y se
   renderizan con un sistema de plantillas propio. Esto obliga a reiniciar el contenedor
   para ver cambios en HTML, mezcla responsabilidades en `src/app.js` y hace imposible
   desplegar el frontend y el backend de forma independiente.

2. **El frontend no tiene estructura formal.** Los archivos en `public/js/pages/` son módulos
   sueltos sin jerarquía definida. No hay separación entre lógica de UI, lógica de negocio
   del cliente y comunicación con la API. A medida que crecen las páginas, esto se vuelve
   difícil de mantener.

La solución no es adoptar React ni añadir un paso de build. Es aplicar los mismos principios
de separación por capas que ya existen en el backend, ahora también en el frontend, y trazar
una línea clara entre los dos mundos.

---

### 17.2 Estado actual vs. objetivo

| Aspecto | Hoy | Objetivo |
|---|---|---|
| HTML | Servidor lo genera con plantillas `{{BASE}}` | SPA estática servida por nginx o CDN |
| JS | Módulos ES sueltos sin jerarquía | Capas definidas: `pages/` → `components/` → `stores/` → `api/` |
| CSS | Un archivo monolítico (`arcade.css`) | Tokens + componentes + páginas (misma hoja, mejor organización) |
| Routing del frontend | El servidor Express decide qué HTML servir | Router de cliente (`/estudiante`, `/evaluacion`, etc.) |
| Contrato API | Implícito (el frontend asume la forma de la respuesta) | `openapi.yaml` como fuente de verdad |
| Despliegue | Un contenedor para todo | Backend en su contenedor; frontend como estáticos (mismo contenedor o separado) |
| HMR / recarga | `docker restart` para HTML | Servidor de desarrollo con recarga instantánea |

---

### 17.3 Backend — capas y fronteras (reglas duras)

La arquitectura en capas del backend ya está documentada en §3.2. Lo que falta son las
**reglas de frontera** que se verifican y se hacen cumplir:

```
┌─────────────────────────────────────────────────┐
│  src/routes/          Capa de entrada            │
│  · Valida con Zod (nunca confía en el cliente)  │
│  · Extrae parámetros y llama al servicio         │
│  · NO tiene lógica de negocio                    │
│  · NO escribe SQL                                │
├─────────────────────────────────────────────────┤
│  src/services/        Capa de dominio            │
│  · Toda la lógica de negocio vive aquí           │
│  · Llama a repositorios, nunca a otros routes    │
│  · NO conoce req/res de Express                  │
│  · NO escribe SQL directo                        │
│  · Puede probarse sin levantar el servidor       │
├─────────────────────────────────────────────────┤
│  src/repositories/    Capa de datos              │
│  · Único lugar que conoce SQLite                 │
│  · Solo sentencias preparadas; cero SQL dinámico │
│  · Devuelve objetos planos (no instancias ORM)   │
│  · NO contiene condiciones de negocio            │
├─────────────────────────────────────────────────┤
│  SQLite (WAL) · storage/uploads/                 │
└─────────────────────────────────────────────────┘
```

**Reglas que no se negocian:**

| # | Regla | Señal de violación |
|---|---|---|
| R1 | Un `route` nunca importa desde `repositories/` | `import … from '../repositories/…'` en un route |
| R2 | Un `service` nunca importa `express` ni usa `req`/`res` | `import express` en un service |
| R3 | Un `repository` no tiene `if` de negocio | Condiciones del tipo "si el rol es teacher…" en SQL |
| R4 | La calificación ocurre solo en `services/` | `is_correct` calculado en una ruta |
| R5 | Ningún dato sensible viaja al cliente antes de calificar | `is_correct`, `explanation`, `correct_key` en la respuesta de un intento activo |

Estas reglas son verificables automáticamente con un linter o con un script de análisis
estático de imports. Cuando se violan, la deuda se acumula en silencio hasta que un bug
aparece en producción sin que nadie sepa dónde buscar.

---

### 17.4 Frontend — capas y fronteras

El frontend actual tiene dos capas informales: `pages/` y utilidades sueltas (`api.js`,
`ui.js`, `math.js`). La propuesta es formalizarlo en cuatro capas con responsabilidades claras:

```
public/
└── js/
    ├── api/                  ← Capa de comunicación con el backend
    │   ├── client.js         # fetch con manejo de errores, CSRF, retry
    │   ├── attempts.js       # funciones específicas: startAttempt(), submitAttempt()…
    │   ├── assessments.js    # getMyAssessments(), getAssessment()…
    │   └── auth.js           # login(), logout(), getMe()…
    │
    ├── stores/               ← Estado compartido entre componentes de una página
    │   ├── quiz.store.js     # estado del intento en curso (no en variables globales)
    │   └── user.store.js     # sesión del usuario actual
    │
    ├── components/           ← Piezas de UI reutilizables, sin lógica de negocio
    │   ├── hud.js            # renderHud(container, data)
    │   ├── quest-card.js     # questCard(assessment) → HTMLElement
    │   ├── gauge.js          # createGaugeSVG(pct, color) → SVGElement
    │   ├── dot-grid.js       # dotGrid(items, onSelect) → HTMLElement
    │   └── topic-bars.js     # topicBars(data) → HTMLElement
    │
    └── pages/                ← Orquestadores: conectan stores, API y componentes
        ├── student-dashboard.js
        ├── quiz.js
        ├── teacher-assessment.js
        └── …
```

**Reglas del frontend:**

| # | Regla | Señal de violación |
|---|---|---|
| F1 | `pages/` orquesta; no construye DOM directamente | Llamadas a `el()` o `document.getElementById` en un page sin pasar por un componente |
| F2 | `components/` recibe datos, no hace fetch | `fetch()` o `import … from '../api/…'` dentro de un componente |
| F3 | `api/` no toca el DOM | `document.*` dentro de un módulo de api/ |
| F4 | El estado global vive en `stores/`, no en variables sueltas | `let state = {…}` al nivel del módulo en un page |
| F5 | Las funciones de renderizado son puras cuando es posible | Funciones que dependen de estado externo para construir un elemento |

Esta estructura no requiere ninguna herramienta nueva. Son módulos ES nativos en el navegador,
igual que hoy. La diferencia está en la organización y las convenciones.

---

### 17.5 El contrato entre frontend y backend: OpenAPI

El punto de fallo más frecuente en aplicaciones con frontend y backend separados es que
ambos lados tienen una imagen distinta de cómo se ve la API. El frontend asume un campo
que el backend renombró; el backend cambia el formato de una fecha y el frontend falla
en silencio.

La solución es tener **una sola fuente de verdad**: `docs/openapi.yaml`.

```yaml
# docs/openapi.yaml (fragmento)
openapi: "3.1.0"
info:
  title: Quiz USB API
  version: "1.0"
paths:
  /api/v1/my/assessments:
    get:
      summary: Lista de evaluaciones del estudiante autenticado
      security: [{ cookieAuth: [] }]
      responses:
        "200":
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/AssessmentSummary'
components:
  schemas:
    AssessmentSummary:
      type: object
      required: [id, title, courseName, available, attemptCount, maxAttempts]
      properties:
        id:            { type: integer }
        title:         { type: string }
        courseName:    { type: string }
        available:     { type: boolean }
        attemptCount:  { type: integer }
        maxAttempts:   { type: integer }
        openAttemptId: { type: integer, nullable: true }
        lastGrade:     { type: number, nullable: true }
        gradeScaleMax: { type: number }
        status:        { type: string, enum: [draft, scheduled, open, closed, archived] }
```

Con este contrato se pueden hacer dos cosas que hoy no son posibles:

1. **Validar el backend contra el spec** con `dredd` o `schemathesis` en el CI.
   Si la respuesta de un endpoint no cumple el schema, la prueba falla.
2. **Generar tipos en el frontend** con `openapi-typescript` (cero dependencias en runtime).
   El frontend sabe exactamente qué campos existen y de qué tipo son.

La inversión en escribir el spec se recupera la primera vez que el backend cambia un campo
y el frontend lo detecta como error de tipos antes de llegar a producción.

---

### 17.6 Separación física frontend/backend

El objetivo a mediano plazo es que el frontend sea completamente independiente del backend:
un directorio de archivos estáticos que se puede servir desde cualquier lugar.

#### Paso 1 (inmediato) — Eliminar el renderizado de HTML en Express

Hoy el servidor Express sirve los HTML de `src/views/` con sustitución de `{{BASE}}`.
Esto es lo que obliga a reiniciar el contenedor para ver cambios en HTML.

La solución: mover todas las vistas a `public/` y reemplazar `{{BASE}}` por una constante
leída de `window.APP_CONFIG` inyectada en un script de configuración:

```html
<!-- public/config.js — generado por el servidor al arrancar, o hardcoded -->
<script>
  window.APP_CONFIG = { base: "/quiz", apiBase: "/quiz/api/v1" };
</script>
```

```javascript
// public/js/base.js — ya existe, solo cambia de dónde lee el base
export const BASE = window.APP_CONFIG?.base ?? "";
```

Con esto:
- El servidor Express solo sirve la API (`/api/v1/…`).
- Nginx sirve los archivos estáticos de `public/` directamente.
- Los cambios de HTML/CSS/JS se ven al refrescar el navegador, sin reiniciar nada.

#### Paso 2 (cuando escale) — Servidor de desarrollo dedicado

Con los HTML en `public/` y sin renderizado en Express, se puede levantar un servidor de
desarrollo simple que observe cambios y recargue el navegador:

```bash
# scripts/dev-frontend.js — ~30 líneas con node:http y fs.watch
node scripts/dev-frontend.js   # sirve public/ en :5173 con recarga automática
```

El frontend en desarrollo apunta a `http://localhost:3000` para la API (con CORS habilitado
solo en modo dev). En producción ambos están detrás del mismo nginx.

#### Paso 3 (si la escala lo justifica) — Contenedores separados

```yaml
# docker-compose.yml
services:
  api:
    build: .
    command: node src/server.js
    environment:
      - NODE_ENV=production
    volumes:
      - ./storage:/app/storage

  frontend:
    image: nginx:alpine
    volumes:
      - ./public:/usr/share/nginx/html:ro
      - ./deploy/nginx-frontend.conf:/etc/nginx/conf.d/default.conf:ro
```

El nginx del frontend hace proxy de `/api/` al contenedor `api`. El frontend no sabe
que la API está en otro proceso.

---

### 17.7 Estructura de carpetas objetivo

La diferencia respecto a §9 es que el frontend tiene su propia jerarquía interna y los
HTML salen de `src/views/` para vivir en `public/`:

```
quiz-app/
│
├── src/                          ← Backend: Node.js / Express
│   ├── server.js                 # arranque
│   ├── app.js                    # composición de Express (solo API)
│   ├── config/
│   ├── db/
│   ├── middleware/
│   ├── routes/                   # /api/v1/…
│   ├── services/
│   ├── repositories/
│   ├── schemas/
│   └── lib/
│
├── public/                       ← Frontend: HTML + JS + CSS (estáticos puros)
│   │
│   ├── index.html                # portal / login
│   │
│   ├── student/                  # vistas del estudiante
│   │   ├── index.html            # dashboard
│   │   ├── quiz.html
│   │   ├── grades.html
│   │   └── profile.html
│   │
│   ├── teacher/                  # vistas del docente
│   │   ├── index.html            # panel
│   │   ├── bank.html
│   │   ├── assessment.html
│   │   ├── gradebook.html
│   │   └── grading.html
│   │
│   ├── css/
│   │   ├── tokens.css            # variables: colores, tipografía, espaciado
│   │   ├── base.css              # reset + elementos HTML base
│   │   ├── components.css        # .panel, .btn-arcade, .quest, .answer…
│   │   ├── pages.css             # estilos específicos de página
│   │   └── arcade.css            # (actual, se parte en los anteriores)
│   │
│   ├── js/
│   │   ├── api/                  # comunicación con el backend
│   │   │   ├── client.js         # fetch base: CSRF, errores, retry
│   │   │   ├── auth.js
│   │   │   ├── assessments.js
│   │   │   ├── attempts.js
│   │   │   ├── banks.js
│   │   │   └── grades.js
│   │   │
│   │   ├── stores/               # estado compartido (sin framework)
│   │   │   ├── quiz.store.js     # estado del intento activo
│   │   │   └── user.store.js     # sesión del usuario
│   │   │
│   │   ├── components/           # piezas de UI reutilizables
│   │   │   ├── hud.js
│   │   │   ├── quest-card.js
│   │   │   ├── answer-card.js
│   │   │   ├── gauge.js
│   │   │   ├── dot-grid.js
│   │   │   ├── topic-bars.js
│   │   │   └── modal.js
│   │   │
│   │   ├── pages/                # orquestadores (uno por página)
│   │   │   ├── student-dashboard.js
│   │   │   ├── quiz.js
│   │   │   ├── teacher-assessment.js
│   │   │   └── …
│   │   │
│   │   └── lib/                  # utilidades sin dependencias
│   │       ├── el.js             # helper DOM
│   │       ├── math.js           # renderMath con KaTeX
│   │       ├── base.js           # APP_CONFIG.base
│   │       └── format.js         # formatTime, formatGrade…
│   │
│   ├── fonts/
│   └── vendor/                   # dependencias vendorizadas (KaTeX)
│
├── docs/
│   ├── openapi.yaml              # contrato API — fuente de verdad
│   ├── PLAN.md
│   └── …
│
├── storage/                      # ← NO servido, NO versionado
│   ├── app.db
│   ├── sessions.db
│   └── uploads/
│
└── tests/
    ├── unit/                     # servicios y fórmulas (sin servidor)
    ├── integration/              # rutas con supertest
    ├── contract/                 # validación de respuestas vs. openapi.yaml
    └── e2e/                      # flujos completos (opcional, playwright)
```

---

### 17.8 Hoja de ruta de la migración

La migración se hace en cuatro pasos ordenados por impacto vs. riesgo. Cada paso deja
el sistema funcionando; no hay "modo transitorio" roto.

#### Paso 1 — Formalizar las capas del backend (1–2 días)

**Sin cambios visibles para el usuario.**

- Mover los helpers DOM de `routes/` a `services/` si quedó alguno.
- Crear `src/lib/httpError.js` con factory functions para errores estándar (ya existe parcialmente).
- Escribir un script `scripts/check-boundaries.js` que lee los imports de cada capa y falla
  si se viola alguna regla de §17.3. Correr en CI.
- Documentar en `docs/openapi.yaml` los 10 endpoints más usados (empezar por los de estudiante).

**Resultado:** las reglas R1–R5 están verificadas automáticamente y el spec cubre el flujo principal.

#### Paso 2 — Sacar los HTML de Express (1 día)

**Riesgo bajo.** Los HTML son estáticos; la única dependencia es `{{BASE}}`.

- Reemplazar `{{BASE}}` por `window.APP_CONFIG.base` en todos los HTML.
- Mover `src/views/` → `public/student/` y `public/teacher/`.
- Agregar en nginx: `location / { root /app/public; try_files $uri $uri.html =404; }`.
- El servidor Express ya no sirve HTML; solo sirve `/api/v1/` y los estáticos en dev
  (`express.static('public')` queda solo para desarrollo local).
- Los cambios de HTML son inmediatos sin reiniciar el backend.

**Resultado:** frontend desacoplado del ciclo de vida del backend.

#### Paso 3 — Formalizar las capas del frontend (2–3 días)

**Sin cambios visibles para el usuario.** Refactoring puro, con pruebas que garantizan
que el comportamiento no cambia.

- Crear `public/js/api/` extrayendo las funciones de fetch de `pages/`.
- Crear `public/js/components/` extrayendo las funciones `el(…)` que se repiten entre páginas
  (`questCard`, `createGaugeSVG`, `dotGrid`, `topicBars`…).
- Crear `public/js/stores/quiz.store.js` con el objeto `state` de `quiz.js`.
- `pages/` pasa a ser coordinadores de ~100 líneas cada uno.
- Verificar que F1–F5 se cumplen (revisión manual; no hay análisis estático de ES modules
  sin build, pero la estructura lo hace obvio).

**Resultado:** añadir una nueva página toma la mitad del tiempo porque reutiliza componentes y api/ existentes.

#### Paso 4 — Documentar el contrato completo y agregar pruebas de contrato (2 días)

- Completar `docs/openapi.yaml` con todos los endpoints.
- Agregar `tests/contract/` con `schemathesis` o un runner propio que haga `GET` a cada
  endpoint con una sesión válida y valide la respuesta contra el schema.
- Los tests de contrato corren en CI después de los de integración.

**Resultado:** cualquier cambio en la API que rompa el frontend falla en CI antes de llegar a producción.

---

### 17.9 Cuándo agregar un framework de frontend

La respuesta honesta: **no en este proyecto, en su estado actual.**

Los módulos ES nativos son suficientes para:
- ~10 páginas independientes con lógica moderada
- Estado local por página (no global entre páginas)
- Sin SSR, sin SEO
- Un solo desarrollador

Los síntomas que indican que conviene migrar a un framework ligero (Preact, SolidJS, Svelte):

| Síntoma | Umbral |
|---|---|
| Una sola página tiene más de 300 líneas de JS | Tres o más páginas así |
| Necesitas estado compartido entre páginas | No resuelto con `sessionStorage` o un store simple |
| Los componentes tienen estado propio que cambia | Más de 5 componentes con `addEventListener` para estado local |
| El equipo crece | Más de 2 personas tocando el mismo archivo |

Si se llega a ese punto, **Preact** (3 KB, compatible con JSX, sin build obligatorio con
`htm`) es la opción más conservadora: no rompe el principio de "sin build en producción"
y convive con los módulos ES actuales.

Lo que **no** conviene hacer: agregar Vue/React/Next solo porque son populares, sin que
los síntomas anteriores se cumplan. El costo de mantenimiento de las dependencias de un
framework no es cero, y en un proyecto de una persona en 2028 puede ser el problema principal.

---

### 17.10 Resumen ejecutivo de la arquitectura objetivo

```
nginx
 ├── /               → public/              (estáticos, sin backend)
 └── /api/v1/        → Express (Node.js)
                          ├── routes/       (validación Zod + dispatch)
                          ├── services/     (lógica de dominio)
                          └── repositories/ (SQL preparado)

Frontend (public/js/)
 ├── api/            fetch tipado por openapi.yaml
 ├── stores/         estado mínimo por dominio
 ├── components/     elementos DOM reutilizables, sin fetch
 └── pages/          coordinadores: conectan api + stores + components

Contrato
 └── docs/openapi.yaml   fuente de verdad validada en CI
```

**Una regla para recordar:** si necesitas abrir `quiz.js` para añadir un nuevo tipo de
tarjeta en el dashboard, la arquitectura está rota. Cada capa debe poder cambiar sin
que las demás lo sepan.

---

## Próximo paso

La **Fase 0** no depende de ninguna decisión pendiente y cierra 8 de los 13 hallazgos de
seguridad. Dentro de ella, estas dos acciones conviene hacerlas hoy, independientemente
del resto del plan:

1. Añadir `data/` y `storage/` a `.gitignore`. Verificado: `data/approvals.json` **no** está
   aún en el historial ni cubierto por `.gitignore` (solo lo está `data/results.json`), así
   que hay nombres reales de estudiantes a un `git add .` de quedar publicados de forma
   permanente. Como todavía no está versionado, basta con el `.gitignore` — no hace falta
   reescribir historial.
2. Definir `ADMIN_PASSWORD_HASH` y `SESSION_SECRET` como variables de entorno reales; el
   hash de `admin123` está publicado en `server.js:14`.
