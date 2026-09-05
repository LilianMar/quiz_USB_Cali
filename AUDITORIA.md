# Auditoría de código y plan de arquitectura

**Fecha:** 5 de septiembre de 2026
**Alcance:** todo el repositorio (`src/`, `public/`, `tests/`, despliegue)
**Volumen analizado:** ~39.150 líneas entre JS, HTML y CSS (sin contar `public/vendor/`)

---

## 1. Estado de funcionamiento

### Veredicto

La aplicación está **sana y en funcionamiento**. No es un proyecto que necesite
rescate: necesita ordenarse para crecer. La suite completa pasa, no hay rutas
rotas, no hay vistas huérfanas y no hay dependencias sin usar.

### Evidencia medida

| Indicador | Resultado |
|---|---|
| Suite de tests | **662 pasan / 0 fallan** (183 suites, 22,4 s) |
| Vistas HTML sin ruta que las sirva | **0** de 25 |
| Métodos de repositorio sin usar | **0** |
| Dependencias declaradas sin usar | **0** de 11 |
| Exports realmente muertos | **2** |
| Marcadores `TODO` / `FIXME` / `HACK` pendientes | **0** |

### Reparto del código

| Área | Líneas | Archivos |
|---|---|---|
| `public/js` | 7.153 | 29 |
| `src/services` | 6.398 | 33 |
| `src/routes` | 4.247 | 13 |
| `public/css` | 3.889 | 6 |
| `src/views` | 3.365 | 25 |
| `src/repositories` | 2.587 | 14 |
| `src/middleware` | 515 | 7 |
| `src/schemas` | 494 | 5 |
| `src/lib` | 341 | 6 |
| `src/db` | 325 | 3 |
| `tests` | 9.133 | 37 |

### Postura de seguridad

Es la parte más fuerte del proyecto y conviene decirlo con claridad: **15 de los
35 archivos de test son de seguridad**, cubriendo autorización, CSRF, IDOR,
inyección, sesión, restablecimiento de contraseña e integridad de intentos.

El código respalda esa cobertura: Helmet con CSP restrictiva, CSRF por token,
`express-rate-limit`, Argon2 con respaldo bcrypt, hash señuelo contra ataques de
temporización, ejecución como usuario sin privilegios en Docker, y separación
deliberada entre la vista docente y la del estudiante en `question.repo.js`
para que la clave de respuestas no pueda escaparse por descuido.

---

## 2. Hallazgos: elementos huérfanos y código sin usar

Los exports se clasificaron en tres grupos según su uso real, distinguiendo el
uso *dentro* del propio archivo del uso *externo*. La distinción importa: un
símbolo puede parecer muerto y estar sostenido por su propio módulo.

### A. Código muerto real — 2 hallazgos

Definidos, exportados, y **sin una sola referencia** en `src/` ni en `tests/`:

| Archivo | Símbolo |
|---|---|
| `src/services/diagnostic/templates.js:86` | `MC_JUST_TPL` |
| `src/services/diagnostic/templates.js:92` | `VF_JUST_TPL` |

Son dos plantillas de justificación de ítems diagnósticos. Sus hermanas
(`VF_EXPL_TRUE_TPL`, `VF_EXPL_FALSE_TPL`) sí se usan, lo que sugiere que estas
dos quedaron de una versión anterior del generador. **Acción: eliminarlas.**

### B. Exportado pero usado solo dentro de su propio archivo — 28 hallazgos

No es código muerto: es **superficie pública innecesaria**. Cada símbolo aquí es
algo que otro módulo *podría* acoplarse a él sin que nadie lo haya decidido.

Casos más notables:

| Archivo | Símbolos |
|---|---|
| `src/services/assessment/watermark.js` | `ZERO`, `ONE`, `MARK_BITS` |
| `src/services/grading/storage.js` | `sniffType`, `resolveStoragePath`, `SIGNATURES` |
| `src/services/assessment/attempt.service.js` | `parseSqlDate`, `toSqlDate` |
| `src/services/diagnostic/domains.js` | `DOMAIN_KEYWORDS`, `DOMAIN_SUBTOPICS` |
| `src/services/assessment/itemBuilder.js` | `materializeQuestion`, `seededRandom` |
| `src/schemas/assessment.schema.js` | `QUESTION_TYPES`, `DIFFICULTIES` |
| `src/services/auth.service.js` | `DECOY_HASH` |
| `src/lib/logger.js` | `REDACT_PATHS` |
| `src/middleware/rateLimit.js` | `sessionOrIp` |
| `src/db/migrate.js` | `readMigrations` |

**Acción sugerida: baja prioridad.** Reducir el `module.exports` a lo que
realmente consume otro módulo. No es urgente y no rompe nada hoy; es higiene
para que el día que se extraigan paquetes las fronteras estén ya dibujadas.

### C. Exportado solo para los tests — 19 hallazgos

`parseCsv`, `mapHeaders`, `scoreItem`, `computeFinal`, `checkWeights`,
`escapeCell`, `normalizeBasePath`, `markFor`, `extract`, `strip`, `variantFor`,
`findMatch`, `tooFastToRead`, `uniformPace`, `comparePair`, `lotteryValue`,
`expectedConfigKeyHash`, `CONFIG_KEY_HEADER`, `DECLARATION_TEXT`.

**Esto no es un defecto.** Son costuras de prueba deliberadas sobre lógica pura
(calificación, ponderación, detección de anomalías, marca de agua). Es
exactamente donde uno quiere tests unitarios. Se listan para dejar constancia de
que se revisaron y se descartaron como hallazgo.

### D. Frontend

Un solo export sin usar en 7.153 líneas:

| Archivo | Símbolo |
|---|---|
| `public/js/math.js` | `renderMathAll` |

Los cuatro módulos que no aparecen referenciados desde ninguna vista
(`api.js`, `base.js`, `ui.js`, `math.js`) **no son huérfanos**: son módulos
compartidos que las páginas importan por ESM. Verificado.

### E. Huecos de cobertura

Aquí está el hallazgo con consecuencias reales:

1. **`POST /banks/:bankId/questions/import` no tiene ningún test.** Es
   precisamente la ruta que falló en producción con los corpus grandes. Cero
   referencias a `questions/import` en toda la carpeta `tests/`.

2. **`public/js` (7.153 líneas) no tiene un solo test.** Es el 18% del código
   del proyecto y toda la lógica de presentación del examen vive ahí, incluido
   el temporizador, el conteo de vidas y el envío de respuestas.

3. Rutas sin test dedicado: `banks`, `grading`, `students`, `diagnostic`,
   `analytics`, `reconciliation`. Parte de su comportamiento queda cubierto de
   forma indirecta por los tests de seguridad, pero no de forma dirigida.

### F. Nota de método

La detección de símbolos sin usar se hizo con análisis por expresiones
regulares, no con un analizador del árbol sintáctico. Es fiable para el estilo
de este código (CommonJS con `module.exports` literal, ESM con `export`
explícito), pero antes de borrar cualquier símbolo conviene una búsqueda de
confirmación. Los dos del grupo A ya se confirmaron manualmente.

---

## 3. Hallazgos de arquitectura

### 3.1 Controladores gordos, capa de servicios anémica

Es el problema estructural principal. Midiendo llamadas a repositorio frente a
llamadas a servicio en cada archivo de rutas:

| Ruta | Llamadas a repo | Llamadas a servicio |
|---|---|---|
| `assessments.routes.js` | 44 | 1 |
| `courses.routes.js` | 35 | 0 |
| `grading.routes.js` | 30 | 6 |
| `banks.routes.js` | 22 | 0 |
| `defenses.routes.js` | 19 | 0 |
| `diagnostic.routes.js` | 13 | 3 |
| `reconciliation.routes.js` | 12 | 0 |
| `analytics.routes.js` | 10 | 0 |
| **`attempts.routes.js`** | **8** | **17** |

`attempts.routes.js` es el único que respeta la separación: delega en
`attempt.service.js` y el HTTP queda como una capa fina. **Ese archivo es el
modelo a seguir para los demás**, y demuestra que el patrón ya está entendido en
el equipo; simplemente no se aplicó de forma uniforme.

La consecuencia práctica: la lógica de negocio de evaluaciones, materias y
bancos está atrapada dentro de manejadores de Express. No se puede probar sin
levantar HTTP, no se puede reutilizar desde un script o una tarea programada, y
no se puede mover a otro proceso.

### 3.2 El frontend y el backend están fusionados

- Las vistas se sirven desde Express con sustitución de `{{BASE}}` en el HTML.
- No hay paso de compilación, ni bundler, ni gestor de dependencias del cliente.
- 20 de las páginas repiten el mismo arranque (`requireSession()` +
  `renderTopbar()`) copiado a mano.
- `public/js` no tiene tests ni linter.

Funciona, y para el tamaño actual es una elección defendible: cero complejidad
de compilación. Pero impide desplegar el front por separado, servirlo desde un
CDN, o que otra persona trabaje en la interfaz sin levantar el backend entero.

### 3.3 Techo de escalabilidad

Tres cosas fijan la aplicación a **un solo proceso**:

1. **`better-sqlite3` es síncrono.** Cada consulta bloquea el bucle de eventos.
   Está bien configurado (WAL, `foreign_keys=ON`, `busy_timeout=5000`,
   `synchronous=NORMAL`), pero WAL permite lectores concurrentes con *un solo*
   escritor, y el driver no libera el hilo.
2. **El almacén de sesiones vive en la misma base SQLite** en proceso.
3. **El límite de memoria del contenedor es 512 MB con una sola réplica.**

Para la carga real medida y documentada (23 MB con 40 estudiantes presentando)
esto es **holgado y correcto**. No hay que cambiarlo por ansiedad. Pero es el
techo: no se puede añadir una segunda réplica sin resolver antes los tres puntos.

### 3.4 Docker: bien montado, con una arista

El `Dockerfile` está por encima de la media: dos etapas, Debian slim elegido con
una razón explicada (binarios precompilados de `better-sqlite3` para glibc),
`tini` como PID 1, usuario `node` sin privilegios, healthcheck que no toca la
base, límite de memoria, y un volumen nombrado para el estado.

La arista está en `docker-compose.yml`:

```yaml
- ./src:/app/src
- ./public:/app/public
```

Estos *bind mounts* son de desarrollo pero están activos en **producción**. El
código que corre no es el de la imagen: es el del disco del host, que lo tapa.
Consecuencias: la imagen deja de ser la unidad de despliegue, `image: quiz-usb:latest`
no describe lo que se está ejecutando, y no hay forma de volver atrás con
`docker run` de una etiqueta anterior. (Es también la razón por la que basta
`docker compose restart app` para desplegar un cambio, algo cómodo que conviene
sustituir por algo reproducible.)

### 3.5 Archivos grandes

Candidatos a división, por líneas:

| Archivo | Líneas |
|---|---|
| `src/services/assessment/attempt.service.js` | 806 |
| `public/js/pages/quiz.js` | 728 |
| `src/routes/assessments.routes.js` | 656 |
| `public/js/pages/teacher-assessment.js` | 610 |
| `public/js/pages/teacher-grading.js` | 581 |
| `src/routes/grading.routes.js` | 568 |
| `public/js/pages/teacher-bank.js` | 556 |

### 3.6 El incidente del WAF, como síntoma

El fallo de importación que se corrigió hoy es informativo más allá de sí mismo.
El WAF de Radware bloqueaba identidades algebraicas (`a + b = b + a`, `1 = 1`)
por parecerse a tautologías de inyección SQL, y respondía HTTP 200 con HTML.

Lo que el episodio revela sobre la arquitectura:

- **No había test de la ruta de importación**, así que la regresión solo podía
  aparecer en producción y en manos de la docente.
- **El diagnóstico fue lento porque el cliente no distingue** entre «el servidor
  respondió un error» y «algo intermedio secuestró la respuesta». Conviene que
  `api.js` detecte explícitamente una respuesta HTML donde esperaba JSON y lo
  diga con esas palabras.
- **La dependencia del entorno de red no está documentada** en ninguna parte del
  repositorio, y es una restricción real de despliegue.

---

## 4. Plan de mejora de arquitectura

Ordenado por relación entre valor y riesgo. Cada fase deja la aplicación
funcionando; ninguna exige detener el uso durante el semestre.

### Fase 0 — Higiene inmediata (1 día, riesgo nulo)

1. Eliminar `MC_JUST_TPL` y `VF_JUST_TPL` de `templates.js`.
2. Eliminar `renderMathAll` de `public/js/math.js`.
3. **Añadir tests de la ruta de importación**: formato en claro, formato base64,
   base64 corrupto, contenido que no es arreglo, lote de 500 (límite del
   esquema) y corpus con identidades algebraicas. Esto blinda el arreglo de hoy.
4. En `api.js`, distinguir el caso «respuesta HTML donde se esperaba JSON» con
   un mensaje propio que nombre al WAF.
5. Documentar la restricción del WAF en `README.md`, junto al despliegue.

### Fase 1 — Recuperar la capa de servicios (1–2 semanas)

Objetivo: que ningún archivo de rutas hable con un repositorio.

Tomar `attempts.routes.js` como plantilla —ya lo hace bien— y extraer, en este
orden por relación entre beneficio y esfuerzo:

1. `assessment.service.js` ← desde `assessments.routes.js` (44 llamadas)
2. `course.service.js` ← desde `courses.routes.js` (35)
3. `bank.service.js` ← desde `banks.routes.js` (22), incluida la importación
4. `defense.service.js`, `analytics.service.js`, `reconciliation.service.js`

Regla de corte: la ruta valida la entrada, llama a **un** método de servicio y
da forma a la respuesta. Nada más.

Beneficio inmediato: la lógica pasa a ser comprobable sin HTTP, y los tests que
hoy necesitan levantar el servidor se vuelven unitarios y rápidos.

### Fase 2 — Fronteras explícitas (1 semana)

1. Reducir cada `module.exports` a su superficie real (los 28 del grupo B).
2. Dividir `attempt.service.js` (806 líneas) por responsabilidad: ciclo de vida
   del intento, temporización, vidas y violaciones.
3. Introducir un contenedor de dependencias explícito en lugar de las 14
   llamadas `createXRepo(db)` sueltas en `app.js`, para que el conjunto de
   repositorios se pueda sustituir por dobles en los tests de una sola vez.

### Fase 3 — Separar el frontend (2–3 semanas)

Es la fase con más ganancia estructural y la que hay que hacer con más cuidado.

1. **Extraer el arranque repetido** de las 20 páginas a un único módulo
   `bootstrap.js`. Barato y elimina duplicación real hoy mismo.
2. **Congelar el contrato de la API**: hoy es implícito. Documentar `/api/v1`
   con OpenAPI. Con eso el front deja de depender de leer el código del back.
3. **Mover `public/` a su propio proyecto** con paso de compilación y su propio
   `package.json`. Sin marco de trabajo si no se quiere: Vite sobre los mismos
   módulos ESM ya basta para tener empaquetado, versionado y pruebas.
4. **Añadir tests de frontend** sobre la lógica del examen: temporizador, vidas,
   envío de respuestas. Son 728 líneas que gobiernan un examen calificado y hoy
   no tienen red de seguridad.
5. Las vistas dejan de servirse con sustitución de `{{BASE}}`; el prefijo pasa a
   ser configuración de compilación.

**Advertencia honesta:** esta fase introduce un paso de compilación donde hoy no
lo hay, y eso es complejidad nueva. Merece la pena por los tests y el
versionado, no por moda. Si el equipo va a seguir siendo de una persona, la
subfase 1 y la 4 dan el 80 % del beneficio con el 20 % del coste; las 3 y 5 se
pueden posponer sin culpa.

### Fase 4 — Escalabilidad (solo cuando haga falta)

**No ejecutar esta fase de forma preventiva.** Los disparadores que la
justifican, en orden de aparición:

| Disparador | Acción |
|---|---|
| Más de ~100 estudiantes simultáneos | Sacar las sesiones de SQLite a Redis |
| Latencia de escritura visible en exámenes | Migrar a PostgreSQL |
| Necesidad de una segunda réplica | Requiere las dos anteriores hechas |
| Informes que bloquean el examen | Mover analítica a un proceso aparte |

La migración a PostgreSQL es la que más trabajo esconde: hay 9 migraciones SQL
escritas para SQLite y `better-sqlite3` es síncrono, así que toda la capa de
repositorios pasaría a ser asíncrona. Es un cambio de firma que atraviesa las
2.587 líneas de `src/repositories`. Por eso conviene hacer antes la Fase 1: con
una capa de servicios real, el cambio queda contenido bajo esa frontera.

### Fase 5 — Despliegue reproducible (2–3 días)

1. **Quitar los bind mounts de `src/` y `public/` del compose de producción.**
   Separar `docker-compose.yml` (producción, sin mounts) de
   `docker-compose.dev.yml` (desarrollo, con mounts).
2. **Etiquetar las imágenes por versión** en lugar de `latest`, para poder
   volver atrás.
3. Integración continua que ejecute los 662 tests en cada cambio.
4. Publicar la imagen en un registro, para que desplegar sea traer una etiqueta
   y no reiniciar un contenedor con archivos del host.

---

## 5. Resumen ejecutivo

**Lo que está bien y no hay que tocar:** la seguridad, la cobertura de tests del
dominio, la configuración de Docker, el diseño de la base de datos y la
separación entre vista docente y vista de estudiante. Es trabajo de buena
calidad y con las razones escritas en el propio código.

**Lo que se debe corregir ya:** faltan tests en la ruta de importación, y hay
dos plantillas muertas. Un día de trabajo.

**Lo que hay que corregir para poder crecer:** la lógica de negocio está dentro
de los manejadores HTTP. Esta es la deuda que de verdad importa, porque bloquea
todo lo demás —los tests rápidos, la separación del frontend y cualquier cambio
de base de datos.

**Lo que no hay que hacer todavía:** PostgreSQL, Redis y réplicas. La medición
propia del proyecto (23 MB con 40 estudiantes) dice que SQLite va sobrado para
la carga real. Cambiarlo ahora sería resolver un problema que no existe a costa
de introducir varios que sí.
