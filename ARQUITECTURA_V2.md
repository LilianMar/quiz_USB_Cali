# Plan de reestructuración — Quiz USB Cali v2

**Fecha:** 7 de septiembre de 2026
**Destino:** React (front) + Node.js (API) + PostgreSQL en Docker
**Estrategia acordada:** v2 en paralelo, corte al final del semestre
**Base de partida:** v1 en producción, 662 tests en verde, ~39.000 líneas

---

## 0. Decisiones ya tomadas

| Decisión | Elección | Consecuencia en el plan |
|---|---|---|
| Transición | **v2 en paralelo, corte al final del semestre** | v1 no se toca salvo por incidentes. La v2 se construye en un repo/carpeta aparte y se migra con los datos reales al final. |
| Bancos de preguntas | **Biblioteca personal del docente** | El banco deja de pertenecer a un curso y pasa a pertenecer al docente. Se usa en cualquiera de sus cursos sin duplicar. |
| Módulo de calificación por fotos | **Fase propia, después de la base** | No entra en el camino crítico. Se construye sobre el modelo de datos que ya existe (ver §2.2). |
| Congelación por pantalla dividida | **Solo en la v2** | El detector queda escrito e **inerte** en la v1 (`public/js/split-screen.js`). No se conecta ahí: tocar el motor de exámenes con clases en curso no compensa. Entra completo en la fase 3. |

**Restricción explícita:** el diseño visual actual no se modifica. La v2 reproduce
la interfaz que ya funciona; React es un cambio de tecnología, no de aspecto.

---

## 1. Lo que hay que saber antes de planear

Tres hallazgos de la revisión del código cambian el tamaño real del trabajo.
Los pongo primero porque de ellos depende todo lo demás.

### 1.1 El problema de los bancos tiene una sola línea de origen

```sql
-- src/db/migrations/002_questions.sql
CREATE TABLE question_banks (
  id        INTEGER PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  ...
);
```

`course_id NOT NULL` es la causa exacta de tener que subir el mismo banco dos
veces. Y `ON DELETE CASCADE` añade algo peor que no se ha notado todavía:
**al archivar o borrar un curso, se borran sus bancos de preguntas.** El trabajo
de construir un banco desaparece con el semestre.

No es un problema de interfaz ni de importación: es una llave foránea mal
dirigida. Se corrige en el modelo, no con un botón.

### 1.2 El módulo de calificación por fotos ya está construido en un 70 %

`005_manual_grading.sql` contiene, sin que la especificación lo supiera:

| La especificación pide | Ya existe |
|---|---|
| Rúbrica con criterios y puntajes | `rubrics` + `rubric_criteria(max_points, position)` |
| Procedimiento 1.5 + resultado 1.0 | `manual_gradings(procedure_raw, procedure_max, procedure_grade, answer_grade, final_grade)` |
| Anotaciones por criterio | `criterion_scores(points, comment)` |
| Fotos con número de página | `attachments(storage_key, page_number, mime_type, size_bytes)` |
| Justificación al estudiante | `manual_gradings(feedback, formula_snapshot)` |
| Publicación controlada | `manual_gradings(published_at)` |

Lo que **falta** es el flujo de captura, no la calificación:

1. **Examen sin dueño.** Hoy `manual_gradings.student_id` es `NOT NULL`: hay que
   saber de quién es el examen *antes* de poder registrarlo. La especificación
   pide lo contrario — capturar, numerar, calificar, y asignar el nombre al
   final.
2. **Numeración de examen** (`1_a`, `1_b`, `2_a`) independiente del estudiante.
3. **Chips de anotación reutilizables** y banderas de coherencia/copia.

Esto convierte una fase de "construir un módulo nuevo" en una de "añadir la capa
de captura sobre lo que ya califica". Es bastante menos trabajo del que sugiere
la especificación.

### 1.3 Las notas acumuladas ya funcionan, pero están escondidas

`GET /api/v1/my/libro` ya devuelve, por curso, la nota ponderada del estudiante
con la distinción entre `current` (con lo cursado) y `projected` (si lo que falta
valiera cero). La lógica en `gradebook/weighting.js` está bien resuelta y bien
razonada.

El problema es de navegación: la vista `/notas` que lo consume **solo se enlaza
desde el panel de inicio, dentro de una sección que permanece oculta** hasta que
existe alguna nota manual publicada. No está en la barra inferior, que tiene
Inicio · Resultados · Práctica.

Un estudiante sin notas manuales no tiene forma de llegar a su nota acumulada.

### 1.4 La gamificación no existe como sistema

| Elemento | Estado real |
|---|---|
| XP | Se recalcula al vuelo: `respuestas correctas × 10`. No se almacena. |
| Nivel | `floor(xp/100) + 1`. Derivado. |
| Racha | **Fija en `0`.** El valor está escrito a mano en el código. |
| Insignias | No existen. Ni tabla, ni lógica, ni interfaz. |
| Práctica | Página `🚧 En construcción`. El módulo `practica.js` tiene 3 líneas. |
| ¿Para qué sirve el XP? | Para nada. Es un número que sube. |

No hay ninguna tabla de gamificación en las 9 migraciones. Definirla es diseño
de producto, no refactorización — por eso tiene fase propia.

### 1.5 El panel docente: 16 pantallas, 3 enlaces

Existen 16 vistas de docente servidas por 15 rutas. La barra superior ofrece
tres: *Materias*, *Histórico*, *Resultados del quiz*. Las otras trece se alcanzan
solo bajando por jerarquía desde una materia.

Y la configuración de una evaluación es **un formulario plano de 20 campos**
(`cTitle`, `cKind`, `cDuration`, `cAttempts`, `cFeedback`, `cViolations`,
`cWeight`, `cShuffleQ`, `cShuffleO`, `cAllowBack`, `cSeb`, `cWatermark`,
`cCanary`, `cDeclaration`, `cDefense`, `cRubric`, `cAnswerWeight`,
`cMissingPolicy`, `cGroup`, `cInstructions`) sin agrupación ni valores por
defecto sensatos según el tipo de evaluación.

Esa es la causa concreta de que armar un quiz sea lento: no hay un camino corto
para el caso común.

### 1.6 Deuda estructural del backend (de la auditoría)

| Archivo de rutas | Llamadas a repositorio | Llamadas a servicio |
|---|---|---|
| `assessments.routes.js` | 44 | 1 |
| `courses.routes.js` | 35 | 0 |
| `banks.routes.js` | 22 | 0 |
| `attempts.routes.js` | 8 | **17** ← el único correcto |

La lógica de negocio vive dentro de manejadores de Express. Esto es lo que
bloquea todo lo demás: no se puede migrar de base de datos, ni separar el front,
ni probar sin levantar HTTP.

**`attempts.routes.js` es la plantilla.** El patrón ya está entendido; solo no se
aplicó de forma uniforme.

---

## 2. Arquitectura de destino

### 2.1 Estructura del repositorio

```
quiz-v2/
├── apps/
│   ├── api/                      Node.js + Express
│   │   ├── src/
│   │   │   ├── http/             Rutas. Capa fina: valida, llama a UN servicio, responde.
│   │   │   ├── services/         Casos de uso. Orquestan. Sin SQL, sin req/res.
│   │   │   ├── domain/           Lógica pura. Sin dependencias. Aquí viven las reglas.
│   │   │   │   ├── grading/      formula, weighting, rúbricas
│   │   │   │   ├── assessment/   itemBuilder, canary, watermark, declaración
│   │   │   │   ├── gamification/ reglas de XP, insignias, rachas
│   │   │   │   └── analytics/    similitud, anomalías, contraste
│   │   │   ├── repositories/     Único lugar con SQL. Async (Postgres).
│   │   │   ├── db/               Conexión, migraciones, semillas
│   │   │   └── platform/         Auth, CSRF, límites, logging, errores
│   │   └── tests/
│   │
│   └── web/                      React + Vite
│       ├── src/
│       │   ├── features/         Por dominio: assessments, banks, gradebook, quiz…
│       │   ├── shared/           Componentes, hooks, cliente de API
│       │   └── design/           arcade.css portado tal cual + tokens
│       └── tests/
│
├── packages/
│   └── contracts/                Esquemas Zod compartidos api ↔ web. Fuente única.
│
└── docker-compose.yml            postgres + api + web
```

**La regla que sostiene todo:** una ruta valida la entrada, llama a **un** método
de servicio y da forma a la respuesta. Nada más. Si una ruta necesita dos
llamadas a servicio, falta un caso de uso.

**`packages/contracts`** merece justificación. Hoy el contrato de la API es
implícito: el front sabe qué devuelve el back porque alguien leyó el código. Con
los esquemas compartidos, el mismo objeto Zod valida en el servidor y tipa en el
cliente. Un cambio incompatible rompe la compilación en vez de romper la pantalla
de un estudiante en mitad de un examen.

### 2.2 Lo que se porta tal cual (no se reescribe)

Esto es trabajo bueno y probado. Se mueve, no se rehace:

| Origen | Destino | Por qué se conserva |
|---|---|---|
| `services/grading/formula.js` | `domain/grading/` | Lógica pura, con tests |
| `services/gradebook/weighting.js` | `domain/grading/` | `current`/`projected` bien resuelto |
| `services/assessment/itemBuilder.js` | `domain/assessment/` | Congelado de ítems, con semilla |
| `services/assessment/canary.js` | `domain/assessment/` | Detección de filtración |
| `services/assessment/watermark.js` | `domain/assessment/` | Marca invisible |
| `services/analytics/*` | `domain/analytics/` | Similitud y anomalías |
| `services/items/generators/*` | `domain/items/` | Generadores paramétricos |
| `public/css/arcade.css` | `web/src/design/` | **El diseño no cambia** |
| Los 15 tests de seguridad | `api/tests/security/` | Es la parte más fuerte del proyecto |

Estos módulos ya son puros y no tocan la base de datos. Portarlos es mover
archivos y ajustar importaciones, no rediseñar.

### 2.3 Secretos y llamadas a servicios externos

La v2 incorpora una dependencia que la v1 no tenía: la API de Claude para asistir
la calificación (§Fase 7). Eso obliga a fijar tres reglas antes de escribir la
primera línea, porque las tres son difíciles de corregir después.

**a) La clave nunca llega al navegador.** El frontend en React no llama a
Anthropic. Llama a `POST /api/v1/exam-papers/:id/sugerir`, y es el servidor quien
tiene la credencial. Una clave enviada al cliente es visible en las herramientas
de desarrollo de cualquier estudiante con la página abierta.

**b) La clave vive en el entorno, nunca en el repositorio.** `.env` ya está
ignorado y `.env.example` documenta las variables sin valores. Se añade:

```bash
# .env.example
ANTHROPIC_API_KEY=      # sin valor: el real va en .env, que no se versiona
ANTHROPIC_MODEL=claude-opus-5
GRADING_AI_ENABLED=false
```

**c) Una clave que se expone se rota, no se reutiliza.** Basta con que haya
pasado una vez por un chat, una captura, un correo o un registro para que deje de
ser secreta. Rotarla cuesta un minuto en `console.anthropic.com`; el
`GRADING_AI_ENABLED=false` permite además apagar la función sin desplegar.

> Conviene además ponerle a la clave un **límite de gasto** en la consola de
> Anthropic. No protege el secreto, pero acota lo que puede costar una fuga o un
> bucle mal escrito mientras se detecta.

### 2.4 Cambios del modelo de datos

#### a) Bancos como biblioteca del docente

```sql
CREATE TABLE question_banks (
  id            BIGSERIAL PRIMARY KEY,
  owner_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name          TEXT   NOT NULL,
  description   TEXT,
  subject_area  TEXT,                    -- "Cálculo Diferencial" — organiza la biblioteca
  is_diagnostic BOOLEAN NOT NULL DEFAULT FALSE,
  archived_at   TIMESTAMPTZ,             -- se archiva, no se borra
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

Tres cambios y cada uno resuelve algo concreto:

- **`owner_id` en lugar de `course_id`** → el banco se usa en cualquier curso del
  docente sin duplicarlo. Es la corrección que pediste.
- **`ON DELETE RESTRICT`** → cerrar un curso ya no destruye el banco. El trabajo
  sobrevive al semestre.
- **`archived_at`** → los bancos viejos se ocultan de la lista sin perder las
  evaluaciones históricas que los referencian.

La autorización pasa de "¿este banco es de este curso?" a "¿este banco es de este
docente?". Es una comprobación más simple, no más compleja.

**Migración de los datos actuales:**
```sql
UPDATE question_banks b
SET owner_id = (SELECT teacher_id FROM courses c WHERE c.id = b.course_id);
```
Los bancos que hoy están duplicados entre cursos quedarán como dos entradas de la
biblioteca. La consolidación es una decisión de la docente, no automática — dos
bancos con el mismo nombre pueden tener preguntas distintas y fusionarlos a
ciegas perdería trabajo.

#### b) Gamificación: XP como libro de asientos

```sql
CREATE TABLE xp_events (
  id          BIGSERIAL PRIMARY KEY,
  student_id  BIGINT  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source      TEXT    NOT NULL,   -- speed_cohort | quiz_correct | practice_correct | streak | badge
  ref_type    TEXT,               -- attempt | assessment | practice_session | badge
  ref_id      BIGINT,
  points      INTEGER NOT NULL,
  cohort      SMALLINT,           -- 1..4, solo para source='speed_cohort'
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Cerrar y reabrir una evaluación no puede pagar el XP dos veces.
  UNIQUE (student_id, source, ref_type, ref_id)
);
CREATE INDEX idx_xp_student ON xp_events(student_id, occurred_at DESC);
```

`source` es la columna que sostiene toda la sección de conversión a puntos
(§Fase 6c): sin ella no se puede separar el XP de velocidad del XP por acertar, y
esa separación es justo la que hace utilizable el número.

**Por qué asientos y no un contador.** Hoy el XP se recalcula con un `COUNT(*)`
sobre las respuestas correctas. Eso significa que el XP no puede venir de nada
que no sea una respuesta correcta a una evaluación: ni de practicar, ni de una
racha, ni de una insignia. Y si algún día cambia la fórmula, el XP histórico de
todos cambia retroactivamente.

Con asientos, el total es `SUM(points)`, cada punto tiene su origen registrado, y
se le puede mostrar al estudiante **de dónde salió su XP**. Además es auditable,
que importa cuando el XP llegue a tener consecuencias.

```sql
CREATE TABLE badges (
  code        TEXT PRIMARY KEY,     -- 'primera_evaluacion', 'racha_7', 'tema_dominado'
  name        TEXT NOT NULL,
  description TEXT NOT NULL,
  icon        TEXT NOT NULL,
  criteria    JSONB NOT NULL        -- regla evaluable por el motor
);

CREATE TABLE student_badges (
  student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_code TEXT   NOT NULL REFERENCES badges(code),
  earned_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, badge_code)
);

CREATE TABLE student_streaks (
  student_id     BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current_days   INTEGER NOT NULL DEFAULT 0,
  longest_days   INTEGER NOT NULL DEFAULT 0,
  last_active_on DATE
);
```

#### c) Notas de actividades externas — sin tabla nueva

`manual_gradings` ya tiene `attempt_id` **nullable**, `final_grade`, `feedback` y
`published_at`. Una nota de una actividad hecha fuera de la plataforma es
exactamente eso: una calificación sin intento.

```sql
ALTER TABLE assessments ADD COLUMN source TEXT NOT NULL DEFAULT 'platform'
  CHECK (source IN ('platform', 'external'));
```

Con ese único campo, una actividad externa es una evaluación con
`source='external'` y sin contenido. Sus notas viven en `manual_gradings` con
`attempt_id = NULL`.

**La ventaja de no crear una tabla aparte** es que la nota importada de un Excel
entra por el mismo camino que todo lo demás: pesa en `weight_in_course`, aparece
en `/my/libro`, se publica con el mismo control, sale en la exportación y cuenta
en la definitiva. Cero lógica duplicada.

La importación reutiliza `parseCsv` y `mapHeaders` de `roster.service.js`, que ya
resuelven separador, cabeceras y codificación.

#### d) Sistema de ayudas entre compañeros

```sql
CREATE TABLE help_requests (
  id           BIGSERIAL PRIMARY KEY,
  course_id    BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  asker_id     BIGINT NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
  helper_id    BIGINT REFERENCES users(id),
  topic        TEXT   NOT NULL,          -- del banco del curso, no texto libre
  detail       TEXT,
  status       TEXT   NOT NULL DEFAULT 'open'
               CHECK (status IN ('open','claimed','confirmed','expired','cancelled')),
  claimed_at   TIMESTAMPTZ,
  asker_ok_at  TIMESTAMPTZ,              -- «recibí la ayuda»
  helper_ok_at TIMESTAMPTZ,              -- «brindé la ayuda»
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Nadie se ayuda a sí mismo.
  CHECK (helper_id IS NULL OR helper_id <> asker_id)
);

-- Un mismo par no cobra dos veces por el mismo tema.
CREATE UNIQUE INDEX uq_help_pair_topic
  ON help_requests (course_id, asker_id, helper_id, topic)
  WHERE status = 'confirmed';
```

El XP se paga cuando existen **las dos** confirmaciones: `helper_ok_at` y
`asker_ok_at`. Quien ayuda recibe 10 XP; quien pide, 5.

**El sistema es explotable por diseño, así que las defensas van en el modelo.**
Dos estudiantes que se pongan de acuerdo pueden alternar los papeles y farmear XP
indefinidamente. Cuatro barreras, de más a menos automática:

1. **`CHECK (helper_id <> asker_id)`** — nadie se ayuda a sí mismo. Restricción de
   base de datos, no comprobación en código que se pueda olvidar.
2. **Índice único por par y tema** — Ana y Beto cobran una vez por «límites», no
   cuarenta.
3. **Tope semanal por estudiante**, configurable por curso. Por defecto: 3 ayudas
   pagadas por semana como quien ayuda, 3 como quien pide.
4. **El panel docente muestra el grafo de ayudas.** Un par que solo transacciona
   entre sí salta a la vista; una red sana se ve como una malla.

**Que el XP de ayudas NO convierta a puntos de nota es la defensa más fuerte de
las cuatro** —y ya está en el diseño: solo el XP de velocidad convierte (§Fase
6c). Un par que farmee ayudas infla su nivel y sus insignias, no su calificación.
El daño máximo es cosmético.

**Bloqueo durante un examen.** Un estudiante con un intento `in_progress` no puede
abrir ni atender solicitudes de ayuda. Sin esto, «pedir ayuda sobre límites»
mientras se presenta el examen de límites es un canal de copia con confirmación
mutua incorporada — exactamente lo que el resto del sistema está construido para
impedir. Además, una solicitud sobre un tema cubierto por una evaluación abierta
se marca para que la docente la vea.

#### e) Ranking del curso — con consentimiento

```sql
ALTER TABLE users ADD COLUMN leaderboard_opt_in BOOLEAN NOT NULL DEFAULT FALSE;
```

El podio de los tres primeros se calcula sobre la nota ponderada que ya produce
`weighting.js` (`current`, no `projected`: se compara lo cursado).

**Por qué con consentimiento y no automático.** El propio `.gitignore` de este
proyecto dice:

```
# Datos con informacion personal de estudiantes (Ley 1581 de 2012)
# NUNCA versionar: nombres, resultados, adjuntos, sesiones.
```

Un podio con nombre y nota es precisamente ese par de datos, mostrado a terceros
—el resto del salón— que no son parte de la relación académica entre la docente y
ese estudiante. El proyecto ya trata esa combinación como dato protegido cuando
decide qué versionar; publicarla en pantalla merece el mismo criterio.

La solución no es renunciar al ranking, es pedir permiso:

- **Quien acepta** aparece con nombre y posición.
- **Quien no** ve su propia posición en privado, en su pantalla de notas, y no
  figura en el podio público.
- El podio dice sobre cuántos participantes se calcula, para que no se lea como
  un ranking del salón completo cuando no lo es.

Un interruptor por curso permite además apagar el podio del todo.

#### f) Captura de exámenes en papel (fase 7)

```sql
CREATE TABLE exam_papers (
  id                 BIGSERIAL PRIMARY KEY,
  assessment_id      BIGINT  NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  number             INTEGER NOT NULL,           -- 1, 2, 3… nunca se reutiliza
  student_id         BIGINT  REFERENCES users(id),  -- NULL hasta identificarlo
  manual_grading_id  BIGINT  REFERENCES manual_gradings(id),
  handwritten_number TEXT,                       -- el que escribió el estudiante (§3.4)
  status             TEXT NOT NULL DEFAULT 'captured'
                     CHECK (status IN ('captured','graded','published')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, number)
);

CREATE TABLE exam_pages (
  id           BIGSERIAL PRIMARY KEY,
  paper_id     BIGINT  NOT NULL REFERENCES exam_papers(id) ON DELETE CASCADE,
  position     INTEGER NOT NULL,          -- letra = chr(97 + position)
  storage_key  TEXT    NOT NULL UNIQUE,
  content_hash TEXT    NOT NULL,          -- detecta la misma foto subida dos veces (§8.5)
  mime_type    TEXT    NOT NULL,
  size_bytes   BIGINT  NOT NULL,
  UNIQUE (paper_id, position)
);
```

`exam_papers.student_id` nullable es lo que habilita el flujo de la
especificación: capturar y numerar primero, identificar después.
`UNIQUE(assessment_id, number)` garantiza que un número borrado deje hueco y no
se reutilice, como pide §3.2.

La letra se deriva de `position`, así que reordenar páginas es cambiar un entero
—no renombrar archivos— y las letras se recalculan solas.

---

#### g) Modalidad de la evaluación — la asistencia como puerta

```sql
ALTER TABLE assessments ADD COLUMN modality TEXT NOT NULL DEFAULT 'remote'
  CHECK (modality IN ('remote', 'in_person'));
```

Con `modality = 'in_person'`, un estudiante **no puede iniciar el intento si no
está marcado presente en la lista de hoy**. Es la comprobación que convierte el
pase de lista en algo más que un registro: cierra el hueco de presentar un examen
presencial desde fuera del salón.

La puerta va en `startOrResume`, junto a las que ya existen (matrícula, SEB,
declaración), y acepta **presente o tarde**. `excusa` no abre: una excusa dice que
el estudiante no está, y el examen es presencial.

**Lo que hay que resolver para que no se vuelva un bloqueo:**

| Situación | Qué debe pasar |
|---|---|
| La docente aún no ha pasado lista | El intento no arranca. El error lo dice: *«Tu docente todavía no ha pasado lista»*, no un genérico. |
| El estudiante llegó y no está marcado | Botón en el monitor para marcarlo presente **desde la misma pantalla**, sin salir a asistencia. |
| Clase sin sesión creada para hoy | La evaluación presencial ofrece crear la sesión al abrirla. |

> Sin ese botón en el monitor, la puerta se convierte en una fila de estudiantes
> esperando mientras la docente navega a otra pantalla. La comprobación es
> defendible solo si destrabarla toma un toque.

#### h) Corrección del correo de un estudiante

No hace falta tabla nueva, pero sí guardas. **El correo es la identidad de acceso**,
así que cambiarlo no es editar un campo cualquiera:

- **Unicidad** — el correo nuevo no puede existir ya. El error debe decir cuál es
  el conflicto.
- **Auditoría obligatoria** — `auditRepo` registra quién lo cambió, cuándo, y los
  dos valores. Sin esto, cambiar el correo de un estudiante al propio y pedir un
  restablecimiento es una vía silenciosa para entrar a su cuenta.
- **Invalidar lo que colgaba del correo viejo** — sesiones activas de ese usuario
  y cualquier token de restablecimiento pendiente.
- **Pertenencia** — solo se puede editar a estudiantes de los grupos del docente,
  la misma guarda que ya usa `POST /students/:id/reset-password`.

---

## 2.5 Integridad: pantalla dividida, extensiones y congelación

### 2.5.1 Por qué el sistema actual no ve la pantalla dividida

Las tres señales que hoy descuentan vidas son `window_blur`,
`visibility_hidden` y `fullscreen_exit`. Las tres detectan lo mismo: **que el
navegador dejó de tener el foco.**

En la pantalla dividida de Android eso no ocurre. Las dos aplicaciones están
visibles a la vez, el navegador conserva el foco mientras el estudiante lee el
chat del otro lado, y `visibilitychange` no dispara. **No es que la detección
falle: es que está mirando la señal equivocada.**

La señal correcta no es el foco, es la **geometría**. En pantalla completa el
viewport ocupa entre el 85 % y el 95 % de la pantalla; dividido cae al 40–50 %.

**Qué API usar — y cuál no.** `ResizeObserver` observa *elementos*, no la
ventana. Sobre `documentElement` funciona, pero no aporta nada que
`window.resize` no dé ya, y deja fuera el dato que de verdad hace falta:
`visualViewport`, lo único que distingue el teclado del móvil de una división
real.

```js
window.addEventListener("resize", evaluar);
window.visualViewport?.addEventListener("resize", evaluar);
```

**Se compara el ÁREA, no el alto.** Al rotar el dispositivo, ancho y alto se
intercambian y el área apenas cambia; midiendo solo el alto, cada rotación sería
una infracción. Comparando área, la rotación deja de ser un caso especial —no hay
que escribir código para ella.

```js
const area = () => window.innerWidth * window.innerHeight;
const ratio = area() / base.area;    // ~1.0 normal · ~0.48 dividida
```

### 2.5.2 Los tres falsos positivos que hay que descartar

Sin esto, la detección castiga a estudiantes honestos — que es peor que no
detectar nada, porque destruye la confianza en todo el sistema.

| Causa | Qué hace | Cómo se distingue |
|---|---|---|
| **Teclado del móvil** | Encoge el viewport hasta un 40 % | El meta `interactive-widget` (abajo) + ignorar mientras un `input` tiene el foco |
| **Barra de direcciones** | Aparece y se oculta al desplazar | Umbral: cambios menores al 10 % son ruido |
| **Rotación** | Intercambia alto y ancho | Se compara el **área**, que apenas cambia al rotar |

**El teclado es el grave, y hoy la vista lo empeora.** `quiz.html` declara:

```html
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
```

Sin `interactive-widget`, en Android el teclado encoge **el mismo `innerHeight`
que estamos midiendo**, hasta un 40 % — el mismo orden que una división real. Y
las preguntas de tipo `numeric` abren teclado, así que cada respuesta numérica
congelaría el examen.

La corrección es una palabra:

```html
<meta name="viewport"
      content="width=device-width, initial-scale=1.0, interactive-widget=resizes-visual" />
```

Con eso el teclado encoge solo el viewport **visual** y deja quieto el de
maquetación. La guarda de «ignorar mientras un campo tiene el foco» se conserva
igual, como red por si algún navegador no respeta la declaración.

### 2.5.3 La espera de 4 segundos

Tu idea de no congelar de inmediato es correcta, y por una razón más fuerte que
la que planteaste.

**Como recolección de evidencia** funciona: cuatro segundos bastan para que el
estudiante complete el gesto, así que lo que queda registrado es una acción
terminada y deliberada, no un titubeo.

**Pero su valor real es que elimina casi todos los falsos positivos.** Un
viewport que se encoge y vuelve en 300 ms era el teclado o la barra de
direcciones. Uno que sigue encogido cuatro segundos después es una decisión. La
espera convierte la detección en una **ventana de confirmación**, y eso es lo que
la vuelve defendible ante un reclamo.

> **Lo que la espera no puede darte, y conviene saberlo antes de construirla:**
> **no vas a poder ver la otra aplicación.** El navegador no puede capturar,
> leer ni fotografiar otra app de Android ni otra pestaña. No es cuestión de
> esfuerzo: es el aislamiento del sistema operativo, y ninguna técnica web lo
> atraviesa.
>
> Lo que sí queda registrado es el rastro en *tu* página: las dimensiones antes y
> después, cuánto duró, en qué pregunta estaba, cuánto llevaba en ella, y si
> respondió justo al volver. Con eso se sostiene una conversación con el
> estudiante; con una expectativa de captura de pantalla, no.

**Al vencer la espera se vuelve a medir, no se confirma a ciegas.** Si el
estudiante restauró la pantalla durante esos cuatro segundos, no pasa nada. Sin
esa segunda medición la espera solo retrasaría el falso positivo en vez de
evitarlo.

### 2.5.4 Implementación de referencia — ya escrita y probada

El detector existe en **`public/js/split-screen.js`**, escrito contra la v1 pero
**sin conectar a nada**, así que no altera el comportamiento actual. Se porta a la
v2 tal cual: no depende del DOM del quiz, solo de `window`.

```js
const detector = createSplitScreenDetector({
  threshold: 0.75,      // por debajo del 75 % del área base, sospecha
  delayMs:   4000,      // ventana de confirmación
  noiseRatio: 0.9,      // por encima del 90 %, se considera restaurado
  onShrink:    (ev) => queueEvent("viewport_shrink", ev),
  onRestored:  (ev) => queueEvent("viewport_restored", ev),
  onConfirmed: (ev) => freezeAttempt(ev)     // el único que congela
});

detector.start();       // al arrancar el intento, ya en pantalla completa
detector.rebaseline();  // tras liberar: la nueva geometría pasa a ser referencia
```

`rebaseline()` importa más de lo que parece: si la docente libera el intento
mientras el estudiante sigue en pantalla dividida, sin recalcular la referencia el
detector volvería a congelar de inmediato y el estudiante quedaría en un bucle.

**Matriz de pruebas**, verificada con un simulacro de las medidas de un Android
(412 × 915):

| Caso | Esperado | Resultado |
|---|---|---|
| División a la mitad, sostenida | Congela | ✓ ratio 0,48 |
| División sostenida tras un titubeo | Congela | ✓ ratio 0,47 |
| Teclado abierto (campo con foco) | No congela | ✓ |
| Barra de direcciones (−8 %) | No congela | ✓ |
| Rotación (915 × 412) | No congela | ✓ |
| División que vuelve en 30 ms | No congela | ✓ restaura |

Estos seis casos son la base de la suite de la fase 3. **Se prueban con medidas
reales, no con valores inventados**: un umbral mal calibrado aquí es un estudiante
bloqueado en mitad de su evaluación.

### 2.5.5 Congelar el intento

```sql
ALTER TABLE attempts ADD COLUMN frozen_at       TIMESTAMPTZ;
ALTER TABLE attempts ADD COLUMN frozen_reason   TEXT;
ALTER TABLE attempts ADD COLUMN frozen_evidence JSONB;   -- geometría, pregunta, tiempos
ALTER TABLE attempts ADD COLUMN frozen_seconds  INTEGER NOT NULL DEFAULT 0;
```

**El reloj se detiene mientras el intento está congelado.** No es una concesión:
si la detección se equivoca —y alguna vez lo hará— el estudiante perdería tiempo
de examen por algo que no hizo, y eso convierte cada falso positivo en un reclamo
de nota justificado. `frozen_seconds` acumula la pausa y se suma al
`deadline_at` al liberar.

La penalización sigue siendo tuya: liberar el intento y descontar una vida son
dos decisiones separadas, y la segunda la tomas viendo la evidencia.

**El riesgo operativo que hay que resolver en la interfaz:** si seis estudiantes
se congelan a la vez, tú eres la fila. El monitor necesita mostrarlos arriba, con
contador y aviso sonoro opcional, y liberar debe ser un toque desde esa misma
pantalla. Y un **plazo de seguridad**: si nadie libera en 10 minutos, el intento
se reanuda solo con el incidente registrado — un estudiante congelado hasta que
termine el examen es una nota perdida por un problema de logística.

### 2.5.6 Extensiones del navegador: lo que se puede y lo que no

**No se puede detectar de forma fiable una extensión arbitraria desde una página
web.** Lo que existe es parcial y frágil:

| Técnica | Alcance | Por qué no basta |
|---|---|---|
| Sondear `chrome-extension://<id>/<recurso>` | Solo esa extensión | Exige conocer el ID y que exponga un recurso web; cambia con cada versión |
| `MutationObserver` sobre inyecciones en el DOM | Extensiones que pintan interfaz | Las que solo leen el texto no inyectan nada |

Y las dos se saltan igual: **desactivar la extensión durante los 40 minutos del
examen.** Construir la integridad del quiz sobre esta detección es apoyarla en
algo que el estudiante apaga con dos clics.

**La respuesta real ya está construida en este proyecto: Safe Exam Browser.**
`require_seb`, `seb_config_key` y la verificación de la clave de configuración
existen y funcionan. SEB no admite extensiones ni pantalla dividida porque es un
navegador bloqueado — no detecta la trampa, la impide.

Su límite: **no hay SEB para Android.** Por eso la defensa depende de la
modalidad, y conviene decidirlo por evaluación y no en general:

| Modalidad | Defensa real | Garantía |
|---|---|---|
| **Sala de cómputo con SEB** | SEB + puerta de asistencia (§2.4g) | Alta |
| **Presencial con dispositivo propio** | Detección + un profesor en el salón | Media |
| **Remoto** | Detección como disuasión | **Ninguna** |

En remoto, un segundo teléfono al lado del portátil resuelve el quiz y **ninguna
técnica web lo ve**. Eso no se arregla con más JavaScript; se arregla decidiendo
que las evaluaciones que pesan se presentan en sala.

### 2.5.7 Lo que ya tienes contra «copié la pregunta en la IA»

Dos piezas construidas que atacan exactamente ese caso:

**La marca de agua invisible.** Con `watermark_mode = 'both'`, cada intento lleva
el enunciado marcado de forma distinta e invisible. Si el texto aparece en
cualquier parte, `POST /assessments/:id/identificar-fuga` recibe el texto pegado y
dice **de qué estudiante salió esa copia**. No impide copiar: lo vuelve
atribuible, que ante un pantallazo circulando es lo único que sirve.

**Las preguntas canario.** `canary_count` reparte variantes que distinguen «copió
la clave ajena» de «respondió rápido».

A eso se añade lo barato y de alta señal:

| Señal nueva | Coste | Fuerza |
|---|---|---|
| `copy` o selección del enunciado completo | Trivial | **Alta** — es el gesto previo a pegarlo en un chat |
| Segunda pestaña del mismo examen (`BroadcastChannel`) | Bajo | **Alta** |
| Picture-in-picture activado | Trivial | Media |
| Compartir pantalla (§Fase 3, punto F) | Bajo | Media |
| Extensión instalada | Alto | **Baja** |
| DevTools abierto | Medio | **Baja** — se evade y da falsos positivos |

Las dos últimas no las recomiendo: cuestan más que las demás juntas y son las que
menos aportan.

### 2.5.8 Eventos nuevos del latido

`heartbeatSchema` acepta `type` como texto libre, así que no hay que tocar el
esquema — solo el manejo en el servidor:

```
viewport_shrink      geometría antes/después, ratio
viewport_restored    duración de la reducción
split_screen_freeze  confirmado tras la espera de 4 s
stem_copied          copia o selección completa del enunciado
second_tab           otra pestaña del mismo intento
pip_entered          picture-in-picture
```

Solo `split_screen_freeze` congela. Los demás suman evidencia y quedan en el
monitor: la mitad del valor de estas señales es que la docente **vea el patrón**,
no que el sistema actúe solo.

### 2.5.9 Cuatro cosas que no se pueden hacer desde una página web

Las cuatro se piden con frecuencia y las cuatro chocan con el mismo muro: **el
navegador no controla el dispositivo.** Conviene descartarlas explícitamente para
no gastar semanas en ellas.

#### a) Captura de pantalla del dispositivo — no

No existe ninguna API que permita a una página fotografiar la pantalla. Las tres
vías aparentes no sirven:

| Vía | Qué captura de verdad |
|---|---|
| `html2canvas` y similares | **Solo tu propio DOM.** Devuelve una imagen del quiz, que es justo lo que ya sabes. La otra app no aparece. |
| `getDisplayMedia()` | Pide permiso explícito cada sesión, el estudiante elige qué compartir y puede negarse. **Y no existe en Chrome para Android**, que es justo el caso que quieres cubrir. |
| Extensión o app nativa | Funcionaría, pero exige instalar software — es territorio de SEB. |

Aunque fuese posible, guardar capturas de la pantalla de un dispositivo personal
significa almacenar todo lo demás que haya en ella: notificaciones, mensajes,
fotos. Bajo la Ley 1581 eso es tratamiento de datos personales muy por encima de
lo que un quiz necesita, y convierte tu base de datos en un depósito que hay que
proteger y justificar.

**Lo que sí se guarda** es el expediente de §2.5.5: geometría antes y después,
duración, pregunta activa, tiempo en ella y qué hizo al volver.

#### b) Forzar pantalla completa — se pide, no se impone

`requestFullscreen()` exige un gesto del usuario y **la especificación obliga a
que siempre exista una forma de salir**. No se puede bloquear el gesto de salida:
ningún navegador lo permite, por diseño de seguridad.

Peor para tu caso: en Android, **la pantalla completa no impide la división**. Se
invoca desde el botón de recientes, fuera del alcance de la página.

Sirve, eso sí, como detector — `fullscreenchange` ya está conectado. Es un
resalto en la vía, no un muro.

#### c) Bloquear extensiones en el celular — el problema casi no existe ahí

**Chrome para Android no admite extensiones.** El vector que te preocupa no
aplica en el navegador que usa la mayoría. Firefox admite un catálogo reducido, y
Kiwi o Edge admiten las de Chrome, pero son minoría.

Se puede leer el `user-agent` y advertir si llega uno de esos navegadores. Es
disuasión: el user-agent se falsifica cambiando una opción.

En el móvil, el riesgo real no son las extensiones — es la pantalla dividida y el
segundo dispositivo.

#### d) Impedir la pantalla dividida — solo con control del dispositivo

Android tiene «fijar pantalla», pero **lo activa el usuario**; una página no puede
invocarlo. Forzarlo exige una app nativa con permisos de administrador del
dispositivo, o SEB donde exista.

---

### 2.5.10 La estrategia que sí funciona: que copiar no sirva

Como no se puede impedir el acceso a la IA, la palanca que queda es **hacer que
usarla cueste más de lo que rinde**. Y aquí el proyecto está mejor equipado de lo
que parece: cuatro de las cinco piezas ya están construidas.

| Defensa | Estado | Qué logra |
|---|---|---|
| **Generadores paramétricos** (`services/items/generators/`) | ✅ Construido | Cada estudiante recibe números distintos. La respuesta del compañero no sirve, y pegar en la IA obliga a transcribir *su* versión completa. |
| **Una pregunta a la vez** (`one_item_at_a_time`) | ✅ Construido | El examen completo nunca existe en el navegador: no se puede volcar de una vez. |
| **Barajado** (`shuffle_questions`, `shuffle_options`) | ✅ Construido | El orden no es compartible. |
| **Canarios** (`canary_count`) | ✅ Construido | Distingue «copió la clave ajena» de «respondió rápido». |
| **Reloj por pregunta** | ❌ Falta | Una consulta a un chat cuesta 20–40 s. Un límite ajustado por ítem hace que transcribir, esperar y volver salga más caro que responder. |

**Los generadores paramétricos son la defensa más fuerte del sistema y no son una
detección.** No hay falsos positivos, no hay nada que congelar, no hay reclamo
posible: simplemente la trampa rinde menos.

#### El dato que hay que mirar

```
Preguntas en los bancos:        845
De ellas, paramétricas:           0   (0 %)
Generadores construidos:         23   (12 de fundamentos + 11 de trigonometría)
Tests que los cubren:           343 líneas
```

**La defensa más fuerte del sistema está construida, probada, y con cero uso.**
Las columnas `generator_key` y `generator_params` existen desde la migración 002,
`materializeQuestion` y `seededRandom` funcionan, hay 23 generadores en el
registro y una suite de 343 líneas que los verifica — y las 845 preguntas de los
bancos son `multiple_choice` de enunciado fijo.

**La salvedad honesta:** los 23 generadores cubren fundamentos y trigonometría, no
límites ni derivadas, que es lo que estás dictando ahora. Usarlos en Cálculo
Diferencial exige escribir generadores nuevos.

Pero eso es menos trabajo de lo que suena. Un generador como `fund.fracciones`
son **55 líneas**, hay 23 ejemplos resueltos para copiar el patrón, y los temas de
límites se prestan bien: `\(\lim_{x\to a}\frac{x^2-a^2}{x-a}\)` con `a` aleatorio,
derivadas de polinomios con coeficientes aleatorios, límites por racionalización
con radicandos variables.

**Diez generadores de cálculo cubrirían la mayor parte de un parcial teórico**, y
con eso cada estudiante recibe números propios: la respuesta del compañero deja de
servir, y pegar la pregunta en un chat obliga a transcribir *su* versión completa
con lo que eso cuesta en tiempo.

Es la única partida de esta lista que **no** consume presupuesto del camino
crítico, porque es trabajo de contenido: se puede hacer en paralelo a la
migración, y sirve igual en la v1 mientras tanto.

#### El reloj por pregunta

Lo único que falta del cuadro, y es barato: el servidor ya guarda cuándo entregó
cada ítem (`attempt_items.served_at`, vía `markServed`), así que medir y acotar la
latencia es usar un dato que ya está en la base.

---

## 3. Fases

Siete fases. Cada una termina con algo verificable. El orden protege el camino
crítico: **el corte del final del semestre necesita las fases 1 a 4**; las demás
pueden entrar después sin bloquear la migración.

### Fase 1 — Fundación · 1 semana

Levantar el esqueleto y congelar el contrato antes de escribir lógica.

1. Monorepo `apps/api` + `apps/web` + `packages/contracts`.
2. `docker-compose.yml` con Postgres 16, volumen nombrado y healthcheck.
3. Traducir las 10 migraciones de SQLite a Postgres, **incorporando los cambios
   de §2.4 a–g** desde el principio (no como parche posterior).
4. Documentar el contrato de `/api/v1` actual en OpenAPI. Es el inventario de lo
   que la v2 debe cubrir: sin esto no hay forma de saber cuándo está completa.
5. Script de migración de datos v1 → v2 y **primera prueba con una copia real de
   producción**. Que falle ahora, no en noviembre.
6. **Envío de correo.** Es infraestructura, no funcionalidad, y por eso va aquí:
   el «olvidé mi contraseña» de la fase 4 depende de que exista.

   ```bash
   SMTP_HOST=          # relé de la universidad, si lo facilitan
   SMTP_PORT=587
   SMTP_USER=
   SMTP_PASS=
   MAIL_FROM="Quiz USB Cali <no-responder@usbcali.edu.co>"
   ```

   **Usar el relé de la universidad antes que un proveedor externo.** Los
   estudiantes tienen correo `@correo.usbcali.edu.co`: un mensaje que sale del
   propio dominio llega a la bandeja, mientras que uno de un proveedor externo sin
   SPF ni DKIM configurados para ese dominio termina en spam — y un correo de
   restablecimiento en spam es peor que no tener restablecimiento, porque el
   estudiante cree que el sistema falló.

   Probar la entrega real a una cuenta `@correo.usbcali.edu.co` **en esta fase**,
   no cuando se conecte el botón.

**Termina cuando:** `docker compose up` levanta Postgres con el esquema completo
y los datos reales importados.

> El script de migración se ejecuta muchas veces, no una. Cada ensayo revela un
> caso que el esquema no previó. Empezar en la fase 1 en vez de en la última
> semana es la diferencia entre un corte tranquilo y una noche en vela.

### Fase 2 — Backend: dominio y servicios · 3–4 semanas

La fase más larga y la que desbloquea todo. Objetivo: **ninguna ruta habla con un
repositorio.**

1. Portar `domain/` (§2.2). Son módulos puros: se mueven con sus tests y quedan
   verdes el primer día.
2. Portar repositorios a Postgres. Aquí está el trabajo real: `better-sqlite3` es
   síncrono y `pg` no, así que las ~2.600 líneas de repositorios pasan a `async`.
3. Extraer servicios, en este orden por relación beneficio/esfuerzo:
   `assessment` (44 llamadas) → `course` (35) → `bank` (22) → `grading` →
   `defense`, `analytics`, `reconciliation`.
4. Rutas finas sobre `packages/contracts`.
5. Portar los 15 archivos de tests de seguridad. **Verdes antes de seguir.**
6. Cubrir el hueco que señaló la auditoría: `POST /banks/:bankId/questions/import`
   no tiene un solo test, y es justo la ruta que falló en producción con los
   corpus grandes.

**Termina cuando:** la API v2 responde el contrato OpenAPI completo con los datos
migrados y los tests de seguridad pasan.

### Fase 3 — Frontend React e integridad del examen · 4–5 semanas

**El diseño no cambia.** `arcade.css` se porta tal cual y se extraen sus variables
como tokens. Si una pantalla de la v2 se ve distinta de la v1, es un defecto.

Orden deliberado — **el estudiante primero**:

1. Cliente de API tipado desde `packages/contracts` + `bootstrap` compartido (hoy
   ese arranque está copiado a mano en 20 páginas).
2. **Estudiante:** login, panel, evaluación, resultados, notas.
3. **Docente:** materias, grupos, bancos, evaluación, monitor, calificación.
4. Tests de la lógica del examen: temporizador, vidas, envío de respuestas. Son
   728 líneas que gobiernan un examen calificado y hoy **no tienen ni un test**.
5. **Detección de pantalla dividida y congelación** (§2.5), *+1 semana*:
   - Portar `public/js/split-screen.js` — **ya escrito y probado** (§2.5.4). No
     depende del DOM del quiz, así que se mueve tal cual.
   - Añadir `interactive-widget=resizes-visual` al meta viewport de la vista del
     examen (§2.5.2). **Sin esto, el teclado del móvil congela el examen.**
   - Los seis casos de la matriz de §2.5.4 como suite de la fase.
   - Reloj en pausa mientras dure la congelación, y plazo de seguridad de 10 min.
   - `rebaseline()` al liberar, para no reencerrar al estudiante en un bucle.
   - Señales baratas: copia del enunciado, segunda pestaña, picture-in-picture.

   > Estos son los tests que más importan de la fase. La detección de pantalla
   > dividida decide si un examen se congela, así que un falso positivo aquí es
   > un estudiante bloqueado en mitad de su evaluación. Se prueba con las medidas
   > reales de un Android: teclado abierto, barra de direcciones, rotación y
   > división a la mitad.

> El estudiante va primero porque es donde un fallo cuesta más: si el panel
> docente se rompe, la profesora espera; si se rompe la pantalla de examen, se
> cae un examen con 40 personas dentro. Se construye primero lo que más hay que
> haber probado.

**Termina cuando:** un estudiante puede presentar una evaluación completa en la
v2 y el resultado coincide con el de la v1 para los mismos datos.

### Fase 4 — Panel docente reorganizado · 2 semanas

Aquí se atacan los problemas de §1.5. Es rediseño de **estructura y flujo**, no
de aspecto.

**a) Navegación — de 3 enlaces a un mapa real**

Agrupar las 16 pantallas en cuatro áreas con nombres que digan qué hacen:

| Área | Contiene |
|---|---|
| **Mis cursos** | Materias, grupos, estudiantes, libro de notas |
| **Biblioteca** | Bancos de preguntas, rúbricas, diagnósticos *(transversal, no por curso)* |
| **Evaluaciones** | Crear, configurar, monitorear, calificar |
| **Análisis** | Analítica, histórico, reportes |

*Biblioteca* es transversal a propósito: es la traducción en la interfaz de que
el banco ya no pertenece a un curso.

**b) Constructor de evaluaciones — el camino corto primero**

Reemplazar el formulario plano de 20 campos por:

1. **Plantillas por tipo.** «Quiz rápido», «Parcial», «Diagnóstico», «Taller
   externo». Cada una trae los 20 campos ya resueltos con valores sensatos.
2. **Tres pasos:** *Qué evalúa* (banco + preguntas) → *Cómo se presenta*
   (duración, intentos, orden) → *Cómo se califica* (peso, rúbrica,
   retroalimentación).
3. **Avanzado plegado.** SEB, marca de agua, canarios, sustentación y política de
   ausentes viven en un panel que se abre solo si se necesita. Están, pero no
   estorban.
4. **Duplicar evaluación.** El semestre siguiente empieza copiando la del
   anterior.

> Las plantillas son el cambio de mayor efecto. Un formulario de 20 campos no es
> flexible: es un formulario que obliga a decidir veinte cosas para crear un quiz
> de diez minutos. La flexibilidad se conserva —los campos siguen ahí— pero deja
> de ser obligatoria.

**c) Botones con una acción clara**

El caso de hoy: el botón decía *«Cerrar y publicar»* y hacía dos cosas a la vez,
sin poder cerrar sin publicar. Ya se separó en la v1 esta semana. La regla para
la v2: **un botón, una acción, y su nombre dice cuál.** Las acciones destructivas
o irreversibles piden confirmación nombrando la consecuencia.

**d) Gestión de cuentas — lo que hoy se resuelve por WhatsApp**

Tres acciones que hoy no existen en la interfaz y terminan en un mensaje a la
docente o en una consulta manual a la base de datos.

**1 · Liberar cuentas bloqueadas**

Botón en la ficha del estudiante y acción masiva en el grupo. Ejecuta lo que hoy
hay que hacer entrando al contenedor:

```sql
UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?;
```

Pero la pantalla tiene que **decir por qué está bloqueado**, porque hay dos
bloqueos distintos y se arreglan distinto:

| Bloqueo | Dónde vive | Cómo se libera |
|---|---|---|
| **Por cuenta** — 10 fallos en el mismo usuario | `users.locked_until`, en la base | Este botón |
| **Por IP** — 30 fallos en 15 min desde la misma red | En memoria del proceso | Esperar la ventana, o reiniciar |

> Esta distinción no es teórica: el 8 de septiembre, con un grupo presentando,
> hubo estudiantes que no podían entrar y el bloqueo por cuenta estaba vacío — era
> el límite por IP del campus, que comparten los 30. Un botón que solo libera
> cuentas y no explica el otro caso deja a la docente creyendo que ya lo resolvió.

Ambos estados se muestran, con la hora en que expira cada uno.

**2 · «Olvidé mi contraseña» en el login** — *construido en la v1 el 9/09*

> Este punto se adelantó a la v1 porque el trabajo manual era diario. Ya existen
> `POST /auth/forgot-password`, `services/mailer.service.js` y el enlace en el
> login. **Falta solo la entrega:** `npm install nodemailer`, credenciales SMTP y
> reconstruir la imagen. Mientras tanto el enlace se escribe en el log.
>
> La v2 lo porta tal cual; lo que sigue explica por qué está diseñado así.

El flujo **ya está construido**: `issuePasswordReset` y `resetPasswordWithToken`
existen, la vista `/restablecer` existe, y hay tests de seguridad. Lo que falta es
que el estudiante pueda dispararlo solo — hoy la docente genera el código y lo
entrega en persona.

**Eso no fue un descuido, fue una decisión**, y está escrita en el código:

> *«Sin servidor SMTP no hay recuperacion autonoma por correo. En un curso
> presencial la alternativa practica es que la docente genere un codigo de un solo
> uso y lo entregue en persona, que ademas verifica la identidad mejor que un
> correo.»* — `account.service.js`

Así que **el trabajo real no es el restablecimiento: es el correo.** Se añade en
la fase 1 (ver allí) y aquí solo se conecta:

- Enlace *¿Olvidaste tu contraseña?* en el login.
- El estudiante escribe su correo; el token viaja por email en vez de por la mano
  de la docente.
- **La respuesta es idéntica exista o no la cuenta.** Si dijera «ese correo no está
  registrado», cualquiera podría averiguar quién estudia aquí probando direcciones.
- `accountLimiter()` ya acota a 10 solicitudes por hora y por IP.
- La entrega en persona **se conserva** como alternativa: es más fiable cuando el
  correo del estudiante es justamente el que está mal escrito.

**3 · Editar los datos de un estudiante**

Formulario para corregir nombre y **correo**, que es el caso real: se escribe mal
al registrarse y la cuenta queda atada a una dirección que nadie controla — lo que
además rompe el restablecimiento por correo del punto anterior.

Las cuatro guardas están en §2.4h. La que no se puede omitir es la auditoría:
cambiar el correo de un estudiante al propio y pedir un restablecimiento es una vía
para entrar a su cuenta, y el registro es lo que la vuelve detectable.

**Termina cuando:** crear un quiz desde una plantilla toma menos de dos minutos,
las 16 pantallas son alcanzables en dos clics, y desbloquear a un estudiante o
corregirle el correo no requiere abrir una terminal.

### Fase 5 — Notas acumuladas y asistencia · 2 semanas

Casi todo el motor existe (§1.3). Falta exponerlo y añadir la importación.

1. **Poner *Notas* en la barra inferior del estudiante.** Cuatro pestañas: Inicio ·
   Resultados · **Notas** · Práctica. Corrige que hoy la nota acumulada sea
   inalcanzable sin notas manuales publicadas.
2. Vista unificada por curso: todas las evaluaciones —quiz automático,
   calificación manual y actividad externa— en una sola lista, con la nota
   ponderada y el porcentaje cursado.
3. **Importar notas externas** (Excel `.xlsx`, CSV o JSON):
   - Crear la actividad con `source='external'` y su peso.
   - Subir el archivo; emparejar por correo o documento.
   - **Previsualización obligatoria antes de confirmar**, con el detalle de
     cuántos emparejaron, cuántos no y qué filas se ignoran.
   - Publicar cuando la docente decida.

> La previsualización no es un adorno. Importar notas es una escritura masiva
> sobre calificaciones reales: un archivo con la columna de correo desplazada
> asigna las notas cruzadas, y sin previsualización eso se descubre por el
> reclamo de un estudiante.

4. **Asistencia.** Módulo independiente, sin dependencias con el resto de la fase:

   - `class_sessions` (una lista por curso, grupo y día) + `attendance` (un
     registro por estudiante y sesión). Esquema completo en
     [GAMIFICACION.md §6](GAMIFICACION.md).
   - **Cuatro estados, no dos:** presente · ausente · tarde · excusa. Con solo
     chulo y equis, la incapacidad médica termina anotada en un cuaderno y el
     consolidado de fin de corte sale mal.
   - **Llamar a lista empieza con todos presentes** y solo se marcan las
     excepciones. En un salón de 30 con 3 faltas, eso son 3 toques en vez de 30.
   - Consolidado por corte con porcentaje de asistencia, umbral de alerta
     configurable y exportación a CSV.

5. **La asistencia como puerta del examen presencial** (§2.4g). Una evaluación con
   `modality = 'in_person'` no arranca si el estudiante no está marcado presente o
   tarde en la lista de hoy.

   Va en esta fase y no antes porque **depende de que la asistencia exista**. Y
   entra junto con el botón de marcar presente desde el monitor: sin él, la puerta
   produce una fila de estudiantes esperando mientras la docente cambia de pantalla.

**Termina cuando:** un estudiante ve, en una pantalla, su nota de cada actividad
y su acumulado del curso; la docente puede subir un Excel de una actividad de
clase; y puede pasar lista en menos de un minuto y sacar el consolidado del corte.

### Fase 6 — Gamificación con reglas explícitas · 2 semanas

Hoy no hay sistema (§1.4). Definirlo es la fase, implementarlo es lo fácil.

> El diseño completo —comodines, catálogo de insignias por categoría, y el
> razonamiento detrás de cada mecánica— vive en
> **[GAMIFICACION.md](GAMIFICACION.md)**. Aquí queda solo lo que afecta al modelo
> de datos y al orden de construcción.

**a) Cómo se gana XP**

| Acción | XP | Por qué |
|---|---|---|
| Respuesta correcta en evaluación | 10 | Base actual, se conserva |
| Respuesta correcta en práctica | 3 | Menos que la evaluación: la práctica no se califica |
| Completar una evaluación | 25 | Premia terminar, no solo acertar |
| Racha diaria (por día activo) | 5 | Constancia |
| Insignia obtenida | 50 | Hito |

Práctica da menos XP que evaluación a propósito: si diera lo mismo, practicar
sería la forma barata de subir de nivel y el número dejaría de significar algo.

**b) XP por velocidad en evaluaciones — pelotones**

Al cerrar una evaluación, quienes la presentaron se ordenan por tiempo y se
reparten en cuatro pelotones:

| Pelotón | XP | Ejemplo con 30 elegibles |
|---|---|---|
| 1.º — los más rápidos | 12 | 7 estudiantes |
| 2.º | 8 | 7 estudiantes |
| 3.º | 4 | 7 estudiantes |
| 4.º — el resto | 0 | 9 estudiantes |

```js
// tamano = floor(n/4), con piso de 1 para grupos pequeños.
// El residuo cae siempre en el 4.º pelotón: n=30 -> 7 / 7 / 7 / 9.
const size = Math.max(1, Math.floor(n / 4));
const peloton = (i) => Math.min(3, Math.floor(i / size));  // 0,1,2,3
const XP = [12, 8, 4, 0];
```

**Reglas de elegibilidad** — decididas para cerrar los huecos de §Fase 6e:

1. **Nota mayor a 3,5.** Sin esta puerta, quien responde al azar termina primero
   y se lleva los 12 XP. El umbral es configurable por evaluación; 3,5 es el
   valor por defecto.
2. **El filtro se aplica ANTES de formar los pelotones**, no después. Si de 30
   estudiantes solo 10 superan 3,5, se ordenan esos 10 y los pelotones quedan de
   `floor(10/4) = 2` → 2 / 2 / 2 / 4.

   > Al revés —formar pelotones con los 30 y luego pagar solo a los aprobados—
   > un estudiante que responde al azar en dos minutos ocuparía un puesto del
   > primer pelotón y se lo quitaría a alguien que sí resolvió. La puerta tiene
   > que estar antes de la carrera, no después.

3. **Los intentos cerrados por infracciones quedan fuera.** `finalizeAttempt(…,
   "auto_submitted", "violations")` escribe `submitted_at = datetime('now')`: un
   estudiante que quema sus cinco vidas en el minuto dos queda registrado como el
   primero en terminar. Sin esta exclusión, **la regla premia más a quien es
   sorprendido haciendo trampa más rápido.**
4. Intentos anulados (`voided`) y no entregados: fuera.

**El orden es por tiempo transcurrido, no por reloj de pared.**

`submitted_at − started_at`, no `submitted_at` a secas. Los estudiantes no
empiezan todos en el mismo instante: entran, se autentican, alguno tiene un
problema de sesión. Ordenar por hora de entrega castiga a quien empezó tarde por
una falla de infraestructura —y este semestre ya hubo una, con el error de CSRF
a mitad de examen. Ordenar por duración mide lo que el premio dice premiar:
resolver rápido.

Empates: se desempata por duración exacta en milisegundos y, si persiste, por
`attempt_id` — para que el reparto sea reproducible.

**Cuándo se otorga.** Al **cerrar** la evaluación, no al entregar: hasta que no
terminan todos no se sabe quién fue primero. Se revela al estudiante cuando se
**publican** los resultados, junto a su nota. Las dos acciones ya están separadas
(se hizo en la v1 esta semana).

El asiento de XP lleva `UNIQUE (student_id, source, ref_type, ref_id)`, de modo
que cerrar → reabrir → volver a cerrar no paga dos veces.

**c) La conversión a puntos — solo los dos primeros pelotones**

Dos escaleras separadas a propósito:

| Pelotón | XP · reconocimiento | Puntos · nota |
|---|---|---|
| 1.º | 12 | **0,30** |
| 2.º | 8 | 0,20 |
| 3.º | 4 | — |
| 4.º | 0 | — |

```js
const XP     = [12, 8, 4, 0];        // nivel, insignias, reconocimiento
const PUNTOS = [0.30, 0.20, 0, 0];   // nota. Ambas configurables por curso.
```

**Por qué una tabla y no una tasa.** Una tasa única (`xp × 0,025`) le daría 0,10
al tercer pelotón, que es justo lo que no se quiere. Y una tasa con excepción es
peor que una tabla: la tabla dice exactamente lo que paga cada pelotón, se lee de
un vistazo, y el techo de 0,30 **es el máximo de la propia tabla** — no un
`min(x, 0.30)` colgado al final del cálculo que haya que acordarse de aplicar.

**El tercer pelotón conserva su XP.** Sube de nivel y cuenta para insignias, pero
no toca la nota. Es deliberado: quien va a mitad de tabla sigue teniendo un
motivo para terminar bien en vez de abandonar, sin que el bono de nota se extienda
a media clase.

**Reparto real:** con 30 elegibles los pelotones quedan de 7 / 7 / 7 / 9, así que
reciben puntos **14 de 30** — algo menos de la mitad.

**Por qué el XP por acertar no convierte.** Ya está pagado en la nota del quiz.
Convertirlo otra vez en puntos adicionales es cobrar dos veces lo mismo: el
estudiante cobra por acertar en la nota, y vuelve a cobrar por acertar en el bono.
El resto del XP —aciertos, racha, insignias, práctica— **se conserva íntegro**
para nivel y reconocimiento; simplemente no toca la calificación. Esa separación
es lo que vuelve utilizables los dos números a la vez: el XP total puede ser
grande y motivante sin inflar nada.

**Lo que el techo por evaluación no acota: el acumulado del semestre.**

| Evaluaciones en el semestre | Máximo acumulable |
|---|---|
| 4 | 1,20 |
| 6 | 1,80 |
| 8 | 2,40 |

Un estudiante en el primer pelotón de las ocho evaluaciones llegaría a 2,40
puntos sobre 5,0. Por eso el curso lleva además un **tope de semestre opcional**
(`xp_points_cap_course`, nulo por defecto): si se fija en 0,5, el panel muestra el
acumulado real y el valor ya topado, uno al lado del otro.

El sistema sigue **sin sumar nada a ninguna nota por su cuenta**. Calcula,
muestra el desglose por origen —velocidad, aciertos, racha, insignias— con su
equivalencia en puntos, y tú decides dónde aplicarlo.

**d) Ayudas entre compañeros**

Un estudiante publica que necesita ayuda en un tema; otro la atiende. Cuando
**ambos** confirman, el XP se paga: **10 al que ayuda, 5 al que pide.**

| Estado | Qué significa |
|---|---|
| `open` | Publicada, sin quien la atienda |
| `claimed` | Alguien se ofreció |
| `confirmed` | Las dos partes confirmaron → se paga el XP |
| `expired` | Nadie la atendió en el plazo |

La asimetría 10/5 es correcta: explicar cuesta más que preguntar, y sin ella no
habría incentivo para atender la solicitud de otro. Pero **pagarle también a quien
pide es lo que evita el efecto perverso** de que pedir ayuda parezca una
confesión de debilidad — que es exactamente la razón por la que no se pide.

Las cuatro barreras contra el farmeo y el bloqueo durante exámenes están en §2.4d.
La más importante no es ninguna de las cuatro: es que **este XP no convierte a
puntos de nota**, así que un par que se ayude ficticiamente infla su nivel y no su
calificación.

**e) Ranking del curso — los tres primeros**

Podio de los tres primeros por nota ponderada del curso, sobre `current` (lo
cursado), no sobre `projected`.

Aparece con nombre **solo quien haya dado su consentimiento**; el resto ve su
propia posición en privado. El razonamiento está en §2.4e y se apoya en el
criterio que este proyecto ya aplica en su propio `.gitignore`: nombre + nota es
dato personal protegido.

El podio indica sobre cuántos participantes se calcula, para que no se lea como
un ranking del salón entero cuando no lo es.

**f) Insignias iniciales**

`primera_evaluacion` · `racha_7` · `racha_30` · `tema_dominado` (≥90 % en un tema
con 10+ preguntas) · `practicante` (100 preguntas de práctica) · `sin_fallos`
(evaluación perfecta) · `constante` (todas las evaluaciones del curso a tiempo).

**g) Modo práctica — dejar de ser un placeholder**

Reutiliza el motor de ítems que ya existe (`itemBuilder`, generadores
paramétricos): preguntas del banco del curso, sin nota, sin vidas, sin límite de
tiempo, con retroalimentación inmediata y XP reducido. La infraestructura está;
falta la sesión de práctica y su pantalla.

**Termina cuando:** el XP se acumula desde asientos con origen registrado, la
racha cuenta días reales, las insignias se otorgan solas y practicar produce algo.

### Fase 7 — Módulo de calificación por fotos · 2–3 semanas

Se construye sobre `manual_gradings` (§1.2), no desde cero.

1. **Captura:** subida múltiple, numeración `N_a`, `N_b` automática, botón
   *Nuevo examen* siempre visible, detección de foto duplicada por `content_hash`.
2. **Organización:** reordenar páginas arrastrando, dividir un lote en dos
   exámenes, mover una página a otro examen (casos borde §8.1–8.3).
3. **Calificación:** imagen a la izquierda, formulario a la derecha; procedimiento
   en tres casillas de 0.5, resultado en botones 0 / 0.25 / 0.5 / 1.0, chips de
   anotación reutilizables, banderas de coherencia.
4. **Identificación:** asignar el estudiante después de calificar, sin renombrar
   archivos.
5. **Consolidado:** tabla con promedio del curso, filtros por estado, banderas
   visibles solo para la docente, exportación a Excel.

6. **Asistente de Claude**, detrás de un interruptor y siempre como borrador.

**Termina cuando:** la lista de aceptación de la especificación (§12) pasa
completa.

#### El asistente de Claude — por qué ahora sí, y con qué límites

La especificación (§10) desaconsejaba el OCR tras probarlo: *«confunde signos,
orden y símbolos»*. Esa conclusión sigue siendo correcta **para el OCR clásico**,
que reconoce glifos sueltos sin entender qué está leyendo. Un modelo de visión
lee la página como un desarrollo matemático, no como una secuencia de símbolos,
así que la reconsideración está justificada.

Lo que **no** cambia es la regla de §10: **asistente, nunca calificador.**

| Hace | No hace |
|---|---|
| Transcribe el procedimiento escrito | Asignar la nota |
| Propone puntaje por criterio, con su razón | Publicar nada |
| Sugiere las banderas de coherencia (§4.3) | Decidir si hubo copia |
| Redacta un borrador de anotación | Enviárselo al estudiante |

El formulario llega **prellenado**; la docente confirma o corrige cada campo antes
de guardar. Un modelo que lee matemáticas manuscritas puede equivocarse con
seguridad y buena redacción, y una nota es una decisión con consecuencias
académicas para una persona concreta.

**Se guarda lo que sugirió, no solo lo que se hizo:**

```sql
CREATE TABLE grading_suggestions (
  id               BIGSERIAL PRIMARY KEY,
  exam_paper_id    BIGINT NOT NULL REFERENCES exam_papers(id) ON DELETE CASCADE,
  model            TEXT NOT NULL,        -- queda registrado con qué modelo se generó
  transcription    TEXT,
  suggested_scores JSONB,                -- por criterio
  suggested_flags  JSONB,
  suggested_notes  JSONB,
  input_tokens     INTEGER,
  output_tokens    INTEGER,
  accepted         BOOLEAN,              -- ¿la docente lo dejó tal cual?
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

Comparar `suggested_scores` con el `criterion_scores` final mide **si el asistente
está ayudando o estorbando**. Sin ese registro, la única respuesta disponible sería
una impresión — y para un trabajo de tesis, esa comparación es en sí misma un
resultado.

**Condiciones de operación:**

- `GRADING_AI_ENABLED` apaga la función sin desplegar.
- La llamada es **por examen y bajo demanda**, con un botón. No se dispara sola al
  subir las fotos: eso gastaría en exámenes que la docente iba a calificar de un
  vistazo.
- Las fotos son datos personales de estudiantes. La declaración de la evaluación
  debe decir que el procedimiento puede procesarse con una herramienta de apoyo, y
  el interruptor por curso permite no usarla.
- Todo lo de §2.3 aplica: la clave vive en el servidor, nunca en el navegador.

### Fase 8 — Corte · 3 días

1. Ensayo completo de migración sobre copia de producción, cronometrado.
2. Comparación automática v1 vs v2: **todas las notas de todos los estudiantes
   deben coincidir**. Cualquier diferencia es un fallo bloqueante.
3. Congelar la v1 en solo lectura.
4. Migrar y cambiar el DNS/proxy.
5. Mantener la v1 accesible en otra ruta durante dos semanas, por si acaso.

---

## 4. Calendario y camino crítico

Del 7 de septiembre a fin de semestre hay alrededor de **12–14 semanas**. La suma
de las fases 1 a 8 son 17–22 semanas de trabajo para una persona.

**No cabe todo.** Conviene decidirlo ahora y no en noviembre.

| Fase | Duración | ¿Necesaria para el corte? |
|---|---|---|
| 1 · Fundación | 1 sem | **Sí** |
| 2 · Backend | 3–4 sem | **Sí** |
| 3 · Frontend React + integridad | 4–5 sem | **Sí** |
| 4 · Panel docente | 2 sem | **Sí** |
| 5 · Notas acumuladas + asistencia | 2 sem | Recomendable |
| 6 · Gamificación | 2 sem | No |
| 7 · Calificación por fotos | 2–3 sem | No |
| 8 · Corte | 3 días | **Sí** |

**Camino crítico: 1 → 2 → 3 → 4 → 8 = 10–12 semanas** contra las 12–14
disponibles.

**El margen se acabó.** Antes de añadir la integridad del examen eran 9–11 y
sobraban dos o tres semanas; ahora el peor caso —12 semanas de trabajo contra 12
de calendario— **no deja ni un día**. Esto no es un argumento para quitar la
detección de pantalla dividida: es el precio de tenerla, y conviene verlo antes de
que llegue noviembre.

Con ese margen, **la fase 5 ya no cabe entera dentro del corte.** Sigue siendo la
mejor relación entre esfuerzo y valor de la lista —las notas acumuladas ya están
construidas y hoy nadie las ve— pero ahora hay que partirla:

| Trozo | Coste | Cuándo |
|---|---|---|
| Poner *Notas* en la barra inferior | horas | Antes del corte. Es exponer lo que ya existe. |
| Asistencia + puerta del examen presencial | 1 sem | Antes **solo si** la fase 2 o la 3 terminan por lo bajo del rango |
| Importación de notas externas | 1 sem | Después del corte |

Si a mitad de la fase 3 el rango va por lo alto, la decisión es mover la fase 5
completa al otro lado del corte y no recortar la integridad ni las pruebas.

Las fases 6 y 7 van después del corte, sobre la v2 ya en producción. Es mejor
sitio para ellas: son funcionalidad nueva, y añadir funcionalidad nueva durante
una migración es la forma más segura de que fallen las dos cosas.

---

## 5. Riesgos

| Riesgo | Por qué importa | Cómo se contiene |
|---|---|---|
| **Migración de datos** | Notas reales de estudiantes reales. Un error aquí no se arregla con un despliegue. | Ensayos desde la fase 1, no desde la última semana. Comparación automática de todas las notas antes del corte. |
| **Async en repositorios** | `better-sqlite3` es síncrono; `pg` no. El cambio de firma atraviesa 2.600 líneas y se propaga hacia arriba. | Hacerlo con la capa de servicios ya extraída: el cambio queda contenido bajo esa frontera. Es la razón de que la fase 2 preceda a todo. |
| **Paridad visual** | Pediste explícitamente no cambiar el diseño. React invita a rehacer componentes «mejor». | Portar `arcade.css` tal cual. Comparación de pantallas v1/v2 como criterio de aceptación. |
| **Alcance** | Siete fases, una persona, un semestre. | Camino crítico marcado. Las fases 6 y 7 son explícitamente posteriores al corte. |
| **WAF de Radware** | Ya bloqueó identidades algebraicas (`a+b = b+a`) creyéndolas inyección SQL, y respondió HTTP 200 con HTML. | Documentar la restricción. En el cliente de la v2, detectar «HTML donde esperaba JSON» y decirlo con esas palabras. |
| **La v1 sigue viva** | Hay exámenes reales durante toda la construcción. | La v1 solo recibe correcciones de incidentes. Toda funcionalidad nueva va a la v2. |

---

## 6. Lo que no hay que hacer

- **No reescribir el dominio.** `formula.js`, `weighting.js`, `itemBuilder.js`,
  `canary.js`, `watermark.js` y los generadores están bien resueltos y probados.
  Se portan.
- **No rediseñar la interfaz.** Lo pediste explícitamente y además el diseño
  funciona. React es cambio de tecnología, no de aspecto.
- **No añadir Redis, réplicas ni colas.** La medición del propio proyecto —23 MB
  con 40 estudiantes presentando— dice que no hacen falta. Postgres entra porque
  es la base de la arquitectura de destino, no porque SQLite se esté quedando
  corto.
- **No fusionar bancos duplicados automáticamente.** Dos bancos con el mismo
  nombre pueden tener preguntas distintas. Que lo decida la docente, viendo qué
  contiene cada uno.
- **No meter OCR en el módulo de fotos.** La propia especificación lo desaconseja
  tras probarlo (§10).

---

## 7. Decisiones pendientes

Ninguna bloquea el arranque. Queda una por calibrar, y solo cuando llegue la
fase 6:

> **Si se fija un tope de semestre además del de evaluación.** El techo de 0,30
> por evaluación ya está garantizado por la estructura de la escalera. Lo que
> queda abierto es el acumulado: ocho evaluaciones permiten 2,40 puntos sobre
> 5,0. El campo `xp_points_cap_course` existe para eso y viene nulo; se decide
> viendo cuántas evaluaciones tendrá el curso.

Las decisiones estructurales ya están tomadas y escritas en §0. La regla de
pelotones queda especificada por completo en §Fase 6b–c, incluidas las dos
puertas que impiden que premie a quien no debe y el techo que impide que pague de
más.
