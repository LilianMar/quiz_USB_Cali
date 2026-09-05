# Estado de la sesión de trabajo

> **Propósito de este archivo.** Resumen de "dónde quedamos" para retomar el trabajo
> sin perder contexto si se cierra la conexión. No es la fuente de verdad del diseño
> ni del progreso detallado — eso vive en [PLAN.md](PLAN.md) (arquitectura, fases,
> [§15 Bitácora de hallazgos](PLAN.md#15-bitácora-de-hallazgos)) y en
> [EVALUACION_ANTITRAMPAS.md](EVALUACION_ANTITRAMPAS.md) (integridad académica). Este
> archivo solo apunta a lo que hace falta saber para continuar *ahora mismo*.
>
> Actualízalo al final de cada sesión relevante: qué se tocó, qué quedó a medias,
> qué decisión está pendiente. Si algo aquí ya está commiteado y consolidado, muévelo
> a la bitácora de PLAN.md (§15) y bórralo de aquí.

**Última actualización:** 2026-09-03 (sesión de renderizado LaTeX)

---

## 1. Qué es este proyecto

Plataforma docente de quices/evaluaciones para la USB Cali (Matemáticas Fundamentales),
migrando de un prototipo de un solo archivo (`server.js` + JSON planos) a una plataforma
Node/Express + SQLite multi-materia, con calificación exclusivamente en el servidor,
generador de diagnósticos, calificación manual/híbrida y controles antitrampas.

Los dos documentos de diseño son extensos y son la fuente de verdad:

- **[PLAN.md](PLAN.md)** — arquitectura completa, esquema SQL, API, fases F0–F6, y la
  **Bitácora de hallazgos (§15)**, que es el registro cronológico real de lo implementado,
  con IDs `H-001`…`H-060` (bugs, decisiones, deuda técnica). **Antes de asumir que algo no
  se ha hecho, revisa ahí.**
- **[EVALUACION_ANTITRAMPAS.md](EVALUACION_ANTITRAMPAS.md)** — auditoría de integridad
  académica y el backlog de las fases 2A–2E (parametrización de ítems, detección, entorno,
  sustentación).

## 2. Estado real del código (por la estructura, no por lo que dice el plan)

A juzgar por `src/` y `tests/`, el desarrollo está **muy avanzado**, más allá de lo que
un vistazo rápido a los checkboxes de PLAN.md §10 sugeriría (esos checkboxes no se han
marcado, pero el código de las fases sí existe):

- **Núcleo (F0/F1):** migraciones `001`–`009`, auth con Argon2id, sesiones en SQLite,
  CSRF, rate limiting, RBAC, `audit_log`. Ver `src/db/migrations/`, `src/middleware/`.
- **M1 Quices (F2A–F2E):** calificación en servidor, ítems parametrizados
  (`src/services/items/generators/`), analítica de detección de copia
  (`src/services/analytics/`), entorno/disuasión (`seb.js`, `watermark.js`, `canary.js`
  en `src/services/assessment/`), y sustentación (`src/services/defense/`).
- **M2 Diagnósticos (F4):** `src/services/diagnostic/` con generadores extraídos y
  reporte por tema.
- **M3 Calificación manual (F3):** `src/services/grading/`, rúbricas, adjuntos con
  validación por contenido (`src/services/grading/storage.js`).
- **M4 Libro de calificaciones (F5):** `src/services/gradebook/`.
- **Despliegue:** `Dockerfile`, `docker-compose.yml`, `deploy/nginx/quiz.conf`,
  `.dockerignore` — trabajo de contenerización que **todavía no está en PLAN.md §10
  Fase 6** de forma explícita ni commiteado.
- **Renderizado matemático en LaTeX (sesión de hoy, ver §4):** KaTeX vendorizado
  localmente, enganchado en quiz de estudiante y banco/calificación docente, y los
  generadores paramétricos + los bancos fijos de `seeds/` reescritos para emitir
  LaTeX en vez de Unicode. Tampoco está en PLAN.md/bitácora todavía.
- **Pruebas:** suites en `tests/unit`, `tests/integration`, `tests/security` — amplias,
  con nombres que corresponden 1:1 a los hallazgos `H-0xx` de la bitácora.

La bitácora de PLAN.md llega hasta **H-060** (permisos de disco exFAT en la imagen
Docker), lo que confirma que el trabajo de contenerización ya se hizo y se depuró ahí,
aunque **no está commiteado**.

## 3. Trabajo sin commitear ahora mismo

`git status` en este momento (branch `main`, al día con `origin/main`, HEAD en
`722dcc3`):

**Staged** (listo para commit, es la migración de `public/`+`server.js` legado hacia
`src/`):
- Borrado: `generate-password-hash.js`, `public/app.js`, `public/index.html`,
  `public/questions.js`, `public/styles.css`, `server.js`
- Renombrado: `public/admin-login.html → src/views/admin-login.html`,
  `public/admin.html → src/views/admin.html`

**Sin stage / modificado:**
- `.gitignore`, `README.md`, `package-lock.json`, `package.json` — cambios de config
  y dependencias
- `src/views/admin.html` — reescrito (-244 líneas netas)
- **`src/views/admin-login.html` — borrado en el working tree** después de haber sido
  staged como renombre (`git status` lo marca `RD`). Es decir: quedó vacío el archivo
  que se acababa de mover. Probablemente intencional — la funcionalidad de login parece
  haberse consolidado en `src/views/login.html` (nuevo, sin trackear) — pero **está
  pendiente decidir**: ¿se confirma el borrado (login unificado) o se restaura
  `admin-login.html` como vista separada? Revisar antes del próximo commit para no
  perder ese archivo por accidente.

**Sin trackear (grueso del código nuevo):** toda la carpeta `src/` (excepto los dos
`views` ya mencionados), `tests/`, `deploy/`, `seeds/`, `scripts/`, `Dockerfile`,
`docker-compose.yml`, `.dockerignore`, `.env.example`, `PLAN.md`,
`EVALUACION_ANTITRAMPAS.md`, `public/css|js|fonts|img/`. **Confirmado con
`git show 722dcc3 --stat`: ese commit solo tocó el prototipo original**
(`public/app.js`, `public/admin.html`, `server.js`, etc.), nada de `src/`, `tests/`
ni Docker. Es decir, **toda la reescritura a la arquitectura de PLAN.md — que por la
bitácora §15 llega hasta H-060 — vive únicamente en el working tree, sin ningún commit
que la respalde.** Es la parte más grande y más urgente de commitear.

## 4. Renderizado matemático en LaTeX (sesión de hoy)

Pedido del usuario: que toda ecuación/expresión matemática se vea correctamente
tipografiada. Implementado y verificado, **sin commitear** (vive dentro del
mismo working tree sin respaldo del §3):

- **KaTeX vendorizado localmente** en `public/vendor/katex/` (`npm run
  vendor:katex` regenera desde `node_modules/katex` tras subir de versión) —
  sin CDN, para respetar la CSP estricta de `src/app.js` y el entorno
  antitrampas. No hizo falta tocar la CSP.
- **`public/js/math.js`**: única excepción documentada a la regla "nunca
  innerHTML" de `ui.js` (ver comentario en el archivo), acotada a texto
  delimitado por `\( ... \)` / `\[ ... \]` (no `$...$`, para no chocar con
  signos de moneda).
- Enganchado en el quiz de estudiante (`public/js/pages/quiz.js`: enunciado,
  opciones, retroalimentación, revisión, instrucciones) y en el banco/
  calificación docente (`teacher-bank.js`, `teacher-grading.js`). Deliberadamente
  **no** en los `<textarea>` de autoría (`bank.html`, `diagnostic-review.html`):
  ahí el docente edita la fuente LaTeX cruda.
- **Generadores paramétricos reescritos** (`src/services/items/generators/
  fundamentals.js`, `trigonometry.js`) para emitir LaTeX real (`\frac`,
  `\sqrt`, `\operatorname{sen}` — se mantiene "sen" en español, no se traduce a
  "sin") en vez de Unicode (`√`, `²`, `θ`, `π`). `mathHelpers.js` ganó un
  helper `math()` compartido.
- **Los ~76 ítems con notación matemática** de `seeds/banco-trigonometria.json`
  y `seeds/teorico_primer_corte.json` (banco de 60 preguntas de H-030, más el
  banco teórico) también convertidos a LaTeX, listos para cuando se importen.

**Verificación realizada** (sin screenshot de navegador real: Chromium headless
no arranca en este entorno por una librería del sistema faltante —
`libatk-1.0.so.0` — y `chromium-cli` no está instalado; queda pendiente si se
quiere una verificación visual):
- 662/662 tests de la suite (`npm test`) pasan, incluidas ~2 aserciones de
  `tests/unit/generators.test.js` actualizadas para el nuevo formato de `stem`.
- Las ~6500 expresiones LaTeX que pueden producir los 23 generadores más los
  dos bancos de seeds se validaron una por una contra KaTeX real
  (`throwOnError: true`, cero fallos de sintaxis).
- El pipeline completo de renderizado (auto-render + KaTeX) se probó en un DOM
  real (jsdom) contra contenido real de cada generador: cero `.katex-error`.

**Pendiente:** decidir si se quiere una verificación visual en navegador real
antes de commitear (instalar la librería de sistema que falta, o instalar
`chromium-cli`/Playwright con sus dependencias).

## 5. Pendientes abiertos conocidos (de PLAN.md §15.2)

Los siguientes hallazgos siguen sin cerrar según la bitácora — son el radar de "qué
falta" más confiable que existe hoy:

| ID | Qué falta | Severidad |
|---|---|---|
| [H-057](PLAN.md#h-057) | `TRUST_PROXY` mal configurado bloquearía el acceso a todo el campus | **Alta** — revisar antes de desplegar detrás de un proxy real |
| [H-055](PLAN.md#h-055) | Sin copia de respaldo ni linter para producción | **Alta**, 🟡 parcial (hay `scripts/backup.js` y `npm run backup`, falta linter) |
| [H-030](PLAN.md#h-030) | El banco de 60 preguntas nunca se importó a la plataforma | Media, 🟡 el JSON ya está en LaTeX (ver §4), falta importarlo |
| [H-044](PLAN.md#h-044) | El generador de diagnósticos por plantillas produce ítems poco exigentes | Media |

## 6. Próximos pasos sugeridos

1. **Commitear el trabajo de `src/`, `tests/`, despliegue y LaTeX (§4)** — es meses
   de trabajo (hasta H-060 en la bitácora, más el renderizado de hoy) que hoy solo
   existe en el working tree, sin respaldo en ningún commit. Es la prioridad más
   alta antes de tocar nada más.
2. Decidir el destino de `src/views/admin-login.html` (ver §3) antes de ese commit.
3. Trocear el commit en varios temáticos (migración a `src/`, suite de pruebas,
   contenerización/despliegue, renderizado LaTeX) en vez de un solo commit masivo.
4. Cerrar H-057 (`TRUST_PROXY`) antes de cualquier despliegue real detrás de nginx —
   hay justo un `deploy/nginx/quiz.conf` sin commitear que sugiere que el despliegue
   está en marcha.
5. Marcar en PLAN.md §10 los checkboxes de fase que ya están hechas — hoy el documento
   no refleja que F0–F5 están sustancialmente implementadas, ni que se agregó
   renderizado LaTeX (§4).

---

*Este archivo es un mapa de navegación rápido, no reemplaza revisar PLAN.md §15 ni
`git log`/`git status` directamente cuando haga falta precisión.*
