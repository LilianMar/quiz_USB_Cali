# Evaluación del módulo de quices — Integridad académica

> Auditoría del sistema anti-trampas actual y arquitectura propuesta para quices 100% en línea.
> Complementa y reemplaza el §8 de [PLAN.md](PLAN.md).

**Versión:** 1.0 · **Fecha:** 2026-07-27 · **Alcance:** [public/app.js (retirado)](reference/legacy/app.js.old),
[public/questions.js (retirado)](reference/legacy/questions.js.old), `server.js`

> **Nota (2026-07-28).** El código auditado aquí **ya no está en producción**: se
> dio de baja en la Fase 2C ([PLAN.md §15, H-029](PLAN.md#h-029)). Los archivos
> se conservan en `reference/legacy/` con extensión `.old` para que este
> documento siga siendo verificable línea por línea. Los números de línea
> corresponden a esas copias. Este informe se mantiene sin reescribir: es el
> diagnóstico que justificó el motor nuevo, y adaptarlo a posteriori borraría el
> razonamiento que llevó a construirlo.

> **Nota (Fase 0 completada).** Este documento audita el estado previo a la
> Fase 0 y se conserva como tal. `server.js` se retiró al portarlo a `src/`
> (copia local en `reference/legacy/server.js.old`, original en el commit
> `722dcc3`). Las fallas C1 y C2 del §2 **siguen abiertas**: se cierran en la
> Fase 2A. Ver la [bitácora de hallazgos](PLAN.md#15-bitácora-de-hallazgos).

---

## Índice

1. [Veredicto ejecutivo](#1-veredicto-ejecutivo)
2. [El hallazgo estructural](#2-el-hallazgo-estructural)
3. [Auditoría control por control](#3-auditoría-control-por-control)
4. [Vulnerabilidades específicas encontradas](#4-vulnerabilidades-específicas-encontradas)
5. [Modelo de amenaza](#5-modelo-de-amenaza)
6. [Lo que es técnicamente imposible](#6-lo-que-es-técnicamente-imposible)
7. [Arquitectura propuesta: 7 capas](#7-arquitectura-propuesta-7-capas)
8. [Contra la IA, específicamente](#8-contra-la-ia-específicamente)
9. [Configuraciones decididas](#9-configuraciones-decididas)
10. [Lo que NO recomiendo construir](#10-lo-que-no-recomiendo-construir)
11. [Backlog priorizado](#11-backlog-priorizado)
12. [Anexos](#12-anexos)

---

## 1. Veredicto ejecutivo

### Calificación del sistema actual

| Dimensión | Nota | Comentario |
|---|:---:|---|
| Autoridad del servidor | **0.0 / 5.0** | El servidor no verifica absolutamente nada |
| Protección del banco de preguntas | **0.0 / 5.0** | La clave de respuestas es pública |
| Resistencia a manipulación del cliente | **0.0 / 5.0** | Todo control vive en JS del navegador |
| Calidad de la telemetría | **1.5 / 5.0** | Señales reales, pero mezcladas con ruido y perdidas si no se envían |
| Diseño de ítems | **2.0 / 5.0** | Banco decente de 60 ítems, pero fijo y sin parametrizar |
| Resistencia al uso de IA | **0.0 / 5.0** | Sin controles aplicables |
| Detección posterior | **0.0 / 5.0** | No existe |
| **Global** | **0.5 / 5.0** | |

### El resumen en tres frases

1. **El sistema anti-trampas actual es enteramente cosmético.** No porque esté mal
   programado, sino porque protege una puerta cuando la pared no existe: las respuestas
   correctas son públicas y el servidor acepta cualquier nota que el navegador le envíe.
2. **Cerca del 60% de los controles implementados no funcionan** por razones técnicas —
   APIs inexistentes, eventos que los navegadores nunca entregan, teclas que el sistema
   operativo intercepta antes— y **varios generan falsos positivos que expulsan a estudiantes
   honestos** del examen.
3. **Sí es posible construir un módulo de quices en línea con integridad alta**, pero la
   fuerza no viene del bloqueo del navegador: viene de **ítems parametrizados por estudiante**,
   autoridad total del servidor, analítica de detección y —si el quiz es de peso real—
   supervisión del entorno. Todo eso está detallado en §7.

### Advertencia que debo darte por adelantado

Me pides «la mayor cantidad de herramientas antitrampas para que no usen IA». Voy a construir
todo lo que sea efectivo, pero tienes que saber esto desde ahora, antes de invertir semanas:

> **Si el quiz se presenta sin supervisión física, ningún control de navegador puede impedir
> que un estudiante tenga el celular al lado con una IA. Ninguno. No es una limitación de
> este proyecto: es una limitación del modelo de seguridad de la web.**

Cualquier producto comercial que te prometa lo contrario está vendiendo humo o está usando
cámara + IA de vigilancia, con los problemas legales y éticos que detallo en §10.

Lo que sí puedo darte es: hacer que copiar entre compañeros sea **inútil**, que usar IA sea
**costoso en tiempo y detectable a posteriori**, y que el peso académico esté donde la trampa
no funciona. Eso, combinado, es una defensa real. Y en §9 hay una configuración para quices
en aula que sí llega a ser prácticamente hermética.

---

## 2. El hallazgo estructural

El módulo tiene **32 controles anti-trampa** en [public/app.js (retirado)](reference/legacy/app.js.old). Los 32 son
irrelevantes por tres fallas de fondo:

### Falla 1 — La clave de respuestas se publica

[public/questions.js (retirado)](reference/legacy/questions.js.old) se sirve como archivo estático. Contiene los 60
ítems con su `answerIndex` y su `explanation`.

```
El estudiante escribe en la barra de direcciones:
    tudominio.com/questions.js
y recibe el examen completo con las respuestas. Sin DevTools. Sin conocimiento técnico.
```

### Falla 2 — El estudiante reporta su propia nota

[public/app.js:259-279](reference/legacy/app.js.old#L259-L279) envía `correctAnswers` y el servidor lo
acepta sin verificar (`server.js:124-140` en el código original):

```js
// Pegado en la consola del navegador. 8 segundos de trabajo. Nota 5.0.
fetch('/api/submit', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    name: 'Nombre del estudiante',
    totalQuestions: 15,
    correctAnswers: 15,
    violations: 0,
    events: []
  })
});
```

Ni siquiera hace falta abrir el quiz.

### Falla 3 — Todo control corre en territorio enemigo

Los 32 controles son JavaScript en el navegador **del estudiante**. El navegador es de él;
el código es suyo mientras se ejecuta. Todos se desactivan de las siguientes maneras, en
orden creciente de esfuerzo:

| Método | Esfuerzo | Efecto |
|---|---|---|
| Desactivar JS y usar la API a mano | Trivial | Ningún control se ejecuta |
| Ejecutar en consola `MAX_FOCUS_VIOLATIONS = Infinity` | Trivial | Nunca se cierra el intento |
| `getEventListeners(window)` y remover los detectores | Bajo | Telemetría muerta |
| Una extensión de usuario (Tampermonkey) preparada antes | Bajo | Automático y reutilizable |
| Bloquear `/api/submit` de eventos en el proxy del navegador | Bajo | Cero violaciones registradas |

**Conclusión de esta sección:** no tiene sentido añadir el control número 33 al mismo lugar.
Lo que hay que hacer es mover la autoridad al servidor. Ese es el trabajo real.

---

## 3. Auditoría control por control

Los 32 controles de [public/app.js (retirado)](reference/legacy/app.js.old), clasificados por lo que **realmente** logran.

### 3.1 Controles con señal real (conservar, mover al servidor)

| Control | Línea | Evaluación |
|---|---|---|
| `visibilitychange` → `visibility_hidden` | [541](reference/legacy/app.js.old#L541) | ✅ **La mejor señal del conjunto.** Detecta cambio de pestaña y minimizado de forma confiable. Conservar. |
| `blur` → `window_blur` | [547](reference/legacy/app.js.old#L547) | ⚠️ Señal real, pero **se dispara junto con la anterior**: un solo cambio de pestaña cuenta 2 violaciones (ver §4.3). Debe fusionarse con la anterior en una ventana de 1 s. |
| `fullscreenchange` → `fullscreen_exit` | [549](reference/legacy/app.js.old#L549) | ✅ Buena señal. Conservar, y reintentar entrar a pantalla completa en vez de solo contar. |
| `requestFullscreen()` al iniciar | [191](reference/legacy/app.js.old#L191) | ✅ Útil. Debería ser **requisito de arranque**, no un intento silencioso que se ignora si falla. |

**4 de 32.** Estas son las que valen, y ninguna es a prueba de manipulación: elevan el costo y
dejan rastro, que ya es algo, pero solo si el registro vive en el servidor.

### 3.2 Controles que no hacen nada (código muerto)

Estos no fallan por diseño: **nunca se ejecutan**.

| Control | Línea | Por qué no funciona |
|---|---|---|
| `window.RTCConnection` | [486](reference/legacy/app.js.old#L486) | **Esa API no existe.** La real se llama `RTCPeerConnection`. La condición es siempre falsa: el bloque nunca corre. |
| Teclas de volumen en móvil (`keyCode` 24/25) | [447-467](reference/legacy/app.js.old#L447-L467) | Los códigos 24/25 son de `KeyEvent` de **Android nativo**, no de JavaScript. Los navegadores móviles no entregan las teclas de volumen a la página. Nunca se dispara. |
| `Object.defineProperty(window, 'onscreenchange')` | [627](reference/legacy/app.js.old#L627) | `onscreenchange` no es un manejador de eventos estándar. Definirlo no intercepta nada. |
| Bloqueo de `PrintScreen` | [560-587](reference/legacy/app.js.old#L560-L587) | La captura de pantalla la ejecuta el **sistema operativo**, no el navegador. En Windows el `keydown` de `PrintScreen` frecuentemente ni siquiera llega a la página, y `preventDefault()` no puede cancelar una acción del SO. |
| `Cmd+Shift+3` en macOS | [596](reference/legacy/app.js.old#L596) | macOS intercepta el atajo antes que el navegador. La página nunca lo ve. |
| `requestPointerLock` bloqueado | [632](reference/legacy/app.js.old#L632) | El bloqueo de puntero no tiene relación con hacer trampa. |

**6 controles.** Sugiero eliminarlos: dan una falsa sensación de cobertura y complican el
mantenimiento.

### 3.3 Controles cosméticos (se eluden con un clic)

| Control | Línea | Elusión |
|---|---|---|
| Bloqueo de `F12` | [560](reference/legacy/app.js.old#L560) | DevTools también abre con `Ctrl+Shift+I`, `Cmd+Opt+I`, o desde el menú del navegador. Bloquear `F12` no cierra ninguna puerta. |
| Bloqueo de clic derecho | [555](reference/legacy/app.js.old#L555) | El menú del navegador ofrece las mismas acciones. |
| Bloqueo de `copy` / `paste` | [556-557](reference/legacy/app.js.old#L556-L557) | Se elude con la selección + menú, con una captura, o simplemente **transcribiendo la pregunta al celular**. Costo real: rompe funciones de accesibilidad de lectores de pantalla. |
| Bloqueo de `Ctrl+U`, `Ctrl+S`, `Ctrl+P` | [561](reference/legacy/app.js.old#L561) | Todas disponibles desde el menú. |
| `getDisplayMedia` anulado | [607](reference/legacy/app.js.old#L607) | Se elude con OBS, con la grabadora del SO, o con la cámara del celular apuntando a la pantalla. |
| `getUserMedia` anulado | [617](reference/legacy/app.js.old#L617) | Igual. Además **cierra la puerta** a añadir verificación de identidad legítima más adelante. |
| `navigator.storage.estimate` anulado | [476](reference/legacy/app.js.old#L476) | Se puede restaurar con `delete navigator.storage.estimate`. Y peor: ver §3.4. |

**7 controles.** No son dañinos, pero cuentan como cero en la evaluación de seguridad.
Conservar solo el bloqueo de copiar/pegar como **fricción disuasoria**, nunca como control.

### 3.4 Controles que perjudican a estudiantes honestos ⚠️

Esta es la categoría que más me preocupa. Estos generan violaciones **sin que haya trampa**,
y con `MAX_FOCUS_VIOLATIONS = 5` y cierre automático del intento, pueden **anular el examen de
alguien que no hizo nada**.

| Control | Línea | Falso positivo |
|---|---|---|
| `deviceorientation` con `abs(beta) > 60` | [515-521](reference/legacy/app.js.old#L515-L521) | **El más grave.** `beta` es la inclinación frontal: un celular sostenido en posición normal de lectura tiene beta entre 45° y 90°. **Un estudiante que presenta desde el celular sostenido en la mano supera el umbral de inmediato y acumula violaciones de forma continua hasta que el sistema le cierra el intento.** |
| `orientationchange` | [509](reference/legacy/app.js.old#L509) | Rotar el teléfono para leer mejor = violación. Es comportamiento legítimo. |
| `screen.orientation.onchange` | [523](reference/legacy/app.js.old#L523) | Duplica el anterior: una rotación cuenta **dos** violaciones. |
| `touchmove` con 3 dedos | [502](reference/legacy/app.js.old#L502) | Apoyar la palma en una tablet dispara el detector. |
| `touchstart` con >4 toques | [496](reference/legacy/app.js.old#L496) | Igual. |
| `navigator.storage.estimate` | [476](reference/legacy/app.js.old#L476) | Navegadores, extensiones y bibliotecas la llaman de forma rutinaria. La violación se registra sin intervención del estudiante. |
| `blur` + `visibilitychange` simultáneos | [541](reference/legacy/app.js.old#L541), [547](reference/legacy/app.js.old#L547) | Una notificación del sistema, un clic en la barra de tareas o un segundo monitor = 2 violaciones. |

**7 controles.** Estos hay que **quitarlos o recalibrarlos antes del próximo examen**,
independientemente del resto del plan. Un estudiante honesto que presenta desde el celular
hoy puede perder el examen por sostenerlo derecho.

### 3.5 Resumen de la auditoría

```
Señal real y aprovechable  ████                    4  (12%)
Código muerto              ██████                  6  (19%)
Cosmético                  ███████                 7  (22%)
Perjudicial                ███████                 7  (22%)
Sin efecto en integridad   ████████                8  (25%)
                                                  ──
                                                  32
```

---

## 4. Vulnerabilidades específicas encontradas

Además de las tres fallas estructurales, encontré cinco problemas concretos en el módulo.

### 4.1 🔴 El estudiante controla la duración del examen

[public/app.js:3-8](reference/legacy/app.js.old#L3-L8):

```js
const urlParams = new URLSearchParams(window.location.search);
const QUIZ_DURATION_MINUTES = Math.max(1,
  Number(urlParams.get("duration")) || ... || DEFAULT_QUIZ_DURATION_MINUTES);
```

El límite de tiempo se lee de **la URL**. Un estudiante que abre
`tudominio.com/?duration=600` tiene **10 horas** en lugar de 20 minutos. Es el parámetro que
usas para configurar el examen, pero no hay nada que impida que lo cambie quien lo recibe.

**Corrección:** la duración pertenece a `assessments.duration_minutes` en la base de datos, y
`attempts.deadline_at` lo fija el servidor al iniciar. El cliente muestra un contador
informativo, sin autoridad alguna.

### 4.2 🔴 Retroalimentación inmediata = clave de respuestas filtrada

[public/app.js:232-245](reference/legacy/app.js.old#L232-L245) muestra la respuesta correcta y la
explicación completa **inmediatamente después de cada pregunta**.

Consecuencia: el primer estudiante que termina sale del salón con las 15 preguntas, sus
respuestas correctas y sus explicaciones. Si hay más de un horario, más de un grupo, o alguien
presenta después, la clave ya circula.

**Corrección:** `show_feedback` configurable, con `after_close` (tras cerrar la evaluación
para todo el grupo) como valor por defecto para quices calificables. La retroalimentación
inmediata queda reservada para diagnósticos y práctica formativa, donde sí aporta.

### 4.3 🟠 El contador de violaciones cuenta doble

Verificado en tus datos reales. En [data/results.json](data/results.json), el intento de
`Pinzon, Rosales, Vargas` registra dos eventos:

```json
{ "type": "window_blur",        "timestamp": "2026-05-26T13:26:07.670Z", "elapsedSeconds": 540 },
{ "type": "visibility_hidden",  "timestamp": "2026-05-26T13:26:07.675Z", "elapsedSeconds": 540 }
```

**5 milisegundos de diferencia: es un solo cambio de pestaña contado como dos violaciones.**
Con el límite en 5, el sistema real tolera 2,5 cambios de pestaña, no 5. Y si además hay una
rotación de pantalla (§3.4), el intento se cierra en un par de gestos inocentes.

**Corrección:** deduplicar eventos correlacionados en una ventana de 1 segundo, del lado del
servidor, y contar «episodios de ausencia» en lugar de eventos crudos.

### 4.4 🟠 Reintento infinito sin costo («reroll»)

No existe persistencia del intento. Si el estudiante recarga la página o cierra el navegador
antes de terminar, nada queda registrado: [public/app.js:390-415](reference/legacy/app.js.old#L390-L415)
reinicia `correctAnswers = 0` y llama a `initializeQuestions()`, que **sortea un conjunto
nuevo** de preguntas.

Estrategia de abuso, sin ningún conocimiento técnico: empiezo el quiz, veo las preguntas, si
no me gustan recargo hasta que salgan las que sé. Y como la retroalimentación es inmediata
(§4.2), **cada recarga me enseña respuestas nuevas del banco**. Cuatro o cinco recargas
bastan para haber visto casi todo el banco antes del intento «bueno».

**Corrección:** el intento se crea en el servidor al empezar (`attempts` con
`status='in_progress'`), el orden queda congelado, y recargar **reanuda** el mismo intento con
el mismo reloj. Abandonar cuenta como intento consumido.

### 4.5 🟠 El banco se agota en 10 estudiantes

El banco tiene 60 ítems (30 `facil` + 30 `medio_alto`) y cada quiz toma 15 (8 + 7).
Suena a buena proporción, pero la cobertura acumulada crece rápido:

| Estudiantes que han presentado | % del banco ya visto por el grupo |
|---:|---:|
| 5 | 76 % |
| 10 | **94 %** |
| 15 | 98 % |
| 20 | 99,6 % |

*(Cobertura esperada = 30·(1−(22/30)^k) + 30·(1−(23/30)^k), sobre 60.)*

Es decir: **si tienes dos grupos y el segundo presenta después del primero, el segundo grupo
tiene acceso al examen completo.** Con retroalimentación inmediata (§4.2), con las respuestas
incluidas.

**Corrección:** la única solución robusta es que **las preguntas no sean las mismas**. No más
preguntas fijas: preguntas **parametrizadas** (§7.2). Es la medida individual de mayor impacto
de todo este documento.

---

## 5. Modelo de amenaza

Para decidir dónde invertir, hay que saber contra quién se defiende. Ordenados por frecuencia
real en un aula universitaria:

| # | Perfil | Método | Frecuencia | ¿Detenible? |
|---|---|---|---|---|
| **A1** | **El que comparte** | WhatsApp con un compañero que ya presentó, o durante el examen | 🔴 Muy alta | ✅ **Sí, por completo** — ítems parametrizados |
| **A2** | **El de la segunda pestaña** | Alt+Tab a ChatGPT/Google en el mismo equipo | 🔴 Muy alta | ✅ **Sí** — telemetría + SEB |
| **A3** | **El del segundo dispositivo** | Celular con IA al lado del portátil | 🟠 Alta | ❌ **No, técnicamente** — solo supervisión o diseño |
| **A4** | **El que busca el enunciado** | Copia la pregunta y la pega en un buscador | 🟠 Alta | ✅ **Sí** — parametrización + bloqueo de copia + tiempo |
| **A5** | **El del banco filtrado** | Consiguió el examen de un grupo anterior | 🟡 Media | ✅ **Sí** — parametrización + marcas de agua |
| **A6** | **El técnico** | DevTools, manipulación de la API, extensiones | 🟡 Media | ✅ **Sí** — autoridad del servidor |
| **A7** | **El suplantador** | Otra persona presenta en su lugar | 🟢 Baja | ⚠️ Parcial — solo con verificación presencial |

**Lectura de la tabla:** de siete perfiles, **seis son detenibles** con arquitectura de
software. El único que no lo es —A3, el celular al lado— es precisamente el que te preocupa
por el tema de la IA. Ese se resuelve en la capa del entorno y del diseño de la evaluación
(§7.5 y §7.6), no en el código del navegador.

---

## 6. Lo que es técnicamente imposible

Te lo listo explícitamente para que no inviertas tiempo ni dinero en promesas falsas:

| Pretensión | Realidad |
|---|---|
| «Impedir capturas de pantalla» | Imposible. La captura la hace el SO. Y aunque no la hubiera, existe la cámara de un celular apuntando al monitor. |
| «Impedir que abra otra pestaña» | Detectable, no impedible. Solo un navegador de bloqueo a nivel de SO (§7.5) lo logra. |
| «Detectar que está usando ChatGPT en el celular» | Imposible desde el navegador. La página no tiene forma de observar otro dispositivo. |
| «Bloquear DevTools» | Imposible. Las técnicas de detección (medir el tiempo de `debugger`, el tamaño de la ventana) se eluden en minutos y generan falsos positivos. |
| «Garantizar que quien responde es el estudiante» | Imposible sin verificación presencial o biométrica. |
| «Detectar respuestas escritas por IA con un clasificador» | Los detectores de texto por IA tienen tasas de falso positivo inaceptables para una decisión académica, y sesgo documentado contra hablantes no nativos. **No usar como evidencia.** |
| «Impedir que dos estudiantes hablen entre sí» | Solo la supervisión física. |

Lo que **sí** es posible, y es mucho:

- Hacer que compartir respuestas **no sirva de nada** (parametrización).
- Hacer que la nota sea **incorruptible por el cliente** (autoridad del servidor).
- Hacer que usar IA **cueste tiempo** que el examen no concede.
- **Detectar patrones** de trampa a posteriori con evidencia defendible.
- Bloquear por completo el caso «Alt+Tab en el mismo equipo» (§7.5).
- Hacer que la trampa **no valga la pena** por diseño de la evaluación (§7.6).

---

## 7. Arquitectura propuesta: 7 capas

Defensa en profundidad. Cada capa asume que la anterior puede fallar.

```
┌──────────────────────────────────────────────────────────────────┐
│ CAPA 6 · Disuasión y proceso     Declaración, marcas de agua,    │
│                                   canarios, política pública      │
├──────────────────────────────────────────────────────────────────┤
│ CAPA 5 · Diseño de evaluación    Pesos, frecuencia, formato       │
├──────────────────────────────────────────────────────────────────┤
│ CAPA 4 · Entorno                  SEB, aula, protocolo            │
├──────────────────────────────────────────────────────────────────┤
│ CAPA 3 · Analítica                Latencias, similitud, anomalías │
├──────────────────────────────────────────────────────────────────┤
│ CAPA 2 · Telemetría autoritativa  Latido, sesión, dispositivo     │
├──────────────────────────────────────────────────────────────────┤
│ CAPA 1 · Ítems parametrizados     ⭐ Cada estudiante, otro examen  │
├──────────────────────────────────────────────────────────────────┤
│ CAPA 0 · Autoridad del servidor   Sin esto, nada de lo anterior    │
│                                    tiene ningún valor              │
└──────────────────────────────────────────────────────────────────┘
```

---

### 7.1 Capa 0 · Autoridad del servidor (obligatoria)

Sin esta capa, las seis restantes valen cero. Ya está especificada en
[PLAN.md §8.1](PLAN.md); la resumo con los añadidos de esta evaluación.

| Regla | Implementación |
|---|---|
| El cliente **nunca** ve la respuesta correcta | La consulta que arma el intento no selecciona `is_correct` ni `explanation` |
| El cliente **nunca** calcula la nota | `POST /attempts/:id/submit` relee las respuestas de la BD e ignora todo lo que venga en el cuerpo |
| El **reloj** es del servidor | `attempts.deadline_at`. Corrige §4.1 |
| El **orden** es del servidor | `question_order` y `option_orders` congelados al iniciar |
| Un intento **se reanuda**, no se reinicia | Corrige §4.4. Recargar devuelve el mismo intento y el mismo reloj |
| La **retroalimentación** se libera cuando tú decidas | `show_feedback = 'after_close'` por defecto. Corrige §4.2 |
| El **límite de violaciones** es del servidor | El cliente solo reporta; el servidor decide y cierra |

**Prueba de aceptación:** un estudiante con DevTools abierto, con conocimiento de JavaScript y
sin límite de tiempo, no puede obtener una nota superior a la que obtendría respondiendo. La
suite de seguridad debe demostrarlo automáticamente.

---

### 7.2 Capa 1 · Ítems parametrizados ⭐ *(la medida de mayor impacto)*

**La idea:** que dos estudiantes nunca vean el mismo número.

```
Estudiante A:  ¿Cuál es el resultado de (-14) × (7)?     → -98
Estudiante B:  ¿Cuál es el resultado de (-9) × (12)?     → -108
Estudiante C:  ¿Cuál es el resultado de (16) × (-5)?     → -80
```

Mismo objetivo de aprendizaje, misma dificultad, mismo nivel de exigencia. **Respuestas
distintas.** El efecto sobre el modelo de amenaza es dramático:

| Perfil | Efecto de la parametrización |
|---|---|
| **A1** compartir respuestas | ☠️ **Eliminado.** «La C» no significa nada para el otro; su examen tiene otros números |
| **A4** buscar el enunciado | ☠️ **Eliminado.** El enunciado exacto no existe en internet, es generado |
| **A5** banco filtrado de otro grupo | ☠️ **Eliminado.** No hay banco que filtrar, hay un generador |
| **A2/A3** IA | ⚠️ No lo detiene, pero **le cuesta tiempo**: hay que transcribir cada enunciado |

**Y lo mejor: ya tienes construida la máquina.** El archivo
[reference/diagnostico_saberes_previos.html](reference/diagnostico_saberes_previos.html)
contiene 12 generadores paramétricos funcionando:

```
genFactNegativos        genFactFracciones      genFactValorAbsoluto
genFactFunciones        genFactPotencias       genFactPorcentajes
genFactEcuaciones       genFactJerarquia       genFactProporciones
genFactPrimos           genFactConjuntos       genFactNotacionCientifica
```

Cada uno produce enunciado, respuesta correcta y **distractores calculados a partir de errores
típicos** (`finalizeDistractors`). Esa lógica está pensada para el módulo de diagnóstico, pero
es exactamente lo que el módulo de quices necesita para ser inviolable frente a A1, A4 y A5.

#### Plan de trabajo

1. **Extraer** los 12 generadores a `src/services/items/generators/` como módulos del
   servidor, con pruebas unitarias por generador.
2. **Ampliar** el catálogo a los temas de trigonometría de tu banco actual: conversión
   grados↔radianes, valores de funciones en ángulos notables, identidades, triángulo
   rectángulo, ley de senos y cosenos. Estimo 8–10 generadores nuevos, 1 día de trabajo
   cada 3–4.
3. **Modelo de datos:** una `question` de tipo `parametric` guarda el nombre del generador y
   sus restricciones, no un enunciado fijo:

   ```sql
   ALTER TABLE questions ADD COLUMN generator_key TEXT;      -- 'trig.gradosARadianes'
   ALTER TABLE questions ADD COLUMN generator_params TEXT;   -- JSON de restricciones
   -- El enunciado concreto se materializa por intento:
   CREATE TABLE attempt_items (
     id            INTEGER PRIMARY KEY,
     attempt_id    INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
     question_id   INTEGER NOT NULL REFERENCES questions(id),
     seed          TEXT    NOT NULL,   -- semilla determinista: reproduce el ítem exacto
     stem          TEXT    NOT NULL,   -- enunciado ya generado
     options_json  TEXT,               -- opciones generadas
     correct_key   TEXT    NOT NULL,   -- ⚠️ nunca sale al cliente
     position      INTEGER NOT NULL
   );
   ```

4. **Semilla determinista** por `(attempt_id, question_id)`: el ítem se puede regenerar
   idéntico meses después para atender una reclamación. Reproducibilidad sin guardar basura.
5. **Respuesta numérica en vez de opción múltiple** donde el generador lo permita: elimina el
   25 % de acierto por azar y obliga a un valor exacto.

> **Nota honesta sobre la parametrización y la IA.** Un generador destruye el copieteo entre
> compañeros, que es el problema más frecuente. **No** impide que una IA resuelva el ítem
> generado — un modelo actual resuelve `(-14) × 7` o una conversión a radianes sin dificultad.
> Su valor contra la IA es indirecto pero real: obliga a transcribir cada enunciado
> individualmente, lo que consume el tiempo del examen y produce una firma de latencia
> detectable (§7.4).

---

### 7.3 Capa 2 · Telemetría autoritativa

Toda la telemetría actual se pierde si el estudiante cierra el navegador, y llega solo al
final del intento. Se rediseña así:

#### Latido (heartbeat) firmado

```
Cada 10 s el cliente envía:
  POST /api/v1/attempts/:id/heartbeat
  { seq: 42, clientTime: 1753..., events: [...], nonce: "..." }

El servidor verifica:
  · seq es consecutivo         → un salto = la página estuvo cerrada o el JS se detuvo
  · llegó dentro de la ventana → 3 latidos perdidos = ausencia registrada
  · clientTime vs. hora del servidor → deriva > 30 s = reloj manipulado
```

**Lo importante:** la **ausencia** de latido es la señal, y esa no se puede falsificar
eliminando detectores de eventos. Si el estudiante desactiva el JS para evadir la telemetría,
el servidor deja de recibir latidos y marca el intento. Invertir la lógica —de «reportar
violaciones» a «demostrar presencia continua»— es lo que la vuelve resistente a manipulación.

#### Vinculación de sesión y dispositivo

| Señal | Uso |
|---|---|
| `session_id` fijado al intento | Un intento abierto en otra sesión = acceso concurrente → alerta |
| Huella de dispositivo (UA, resolución, zona horaria, `hardwareConcurrency`) | Cambio a mitad de intento = otro equipo respondiendo |
| `ip_hash` con sal | Dos estudiantes desde la misma IP a la misma hora es normal en un aula; **el mismo estudiante desde dos IP distintas no lo es** |
| Segundo monitor (`screen.isExtended`) | Señal blanda, informativa, nunca punitiva |

#### Eventos, corregidos

- Deduplicación en ventana de 1 s (corrige §4.3).
- Se cuenta el **episodio de ausencia** con su duración, no el evento crudo. Un blur de 800 ms
  (una notificación) no es lo mismo que 45 s fuera de la pestaña. **Registrar la duración es
  lo que separa el ruido de la trampa**, y hoy no se registra.
- **Eliminar los 7 detectores de §3.4** y los 6 de §3.2.
- Umbral por defecto: `3 episodios` **o** `60 s acumulados fuera de foco`, y **advertencia
  antes de cerrar**, no cierre sorpresivo.

---

### 7.4 Capa 3 · Analítica de detección

Lo que no se puede impedir en vivo, se detecta después. Esta capa produce **evidencia
defendible**, que es lo que te falta hoy por completo.

#### Firma de latencia

El servidor conoce el instante exacto de entrega de cada ítem y el de cada respuesta. De ahí
salen los indicadores más útiles contra IA y contra copia:

| Patrón | Interpretación probable |
|---|---|
| Ítem difícil, pausa de 90 s, respuesta correcta; ítem fácil, 4 s | Consulta externa en los difíciles |
| Latencia casi constante en todos los ítems (baja varianza) | Transcripción sistemática a una herramienta |
| Respuestas más rápidas que el tiempo de **lectura** del enunciado | Respuestas ya conocidas |
| Ráfaga: 6 ítems en 20 s tras una pausa larga | Resolvió todo fuera y transcribió al final |
| Episodio de ausencia seguido de acierto en un ítem que el grupo falla | Correlación fuerte |

**Calibración:** los umbrales se derivan de **tus propios datos**, no de constantes inventadas.
Tras 2–3 aplicaciones hay mediana y desviación por ítem, y la alerta se define como desviación
respecto del comportamiento del grupo en ese mismo ítem.

#### Similitud entre estudiantes

Con ítems parametrizados el copieteo directo desaparece, pero para los ítems no
parametrizados que queden:

- **Índice de errores idénticos compartidos**: dos estudiantes que fallan los mismos ítems
  eligiendo exactamente el mismo distractor, con órdenes de opciones distintos, es
  estadísticamente muy improbable por azar.
- **Correlación temporal**: dos intentos cuyas respuestas se alternan con pocos segundos de
  diferencia sugieren coordinación en vivo.

#### Contraste en línea vs. presencial ⭐

**El indicador más potente que vas a tener, y es gratis:** comparar la nota del quiz en línea
con la del componente presencial verificado del [Módulo 3](PLAN.md#54-m3-calificación-de-evaluaciones-manuales).

```
Estudiante  Quices en línea   Procedimiento presencial   Brecha
─────────────────────────────────────────────────────────────────
Estudiante K     4.8                    4.5              -0.3   ✅ coherente
Estudiante L     2.9                    3.1              +0.2   ✅ coherente
Estudiante M     5.0                    1.7              -3.3   🚩 revisar
```

Ninguna herramienta de vigilancia por cámara te da una señal tan limpia como esta. Y es
pedagógicamente inatacable: no acusa a nadie, solo muestra que el desempeño supervisado no
respalda al no supervisado.

#### Regla de uso — importante

> Estos indicadores generan **sospecha, nunca prueba**. Ninguno debe producir una sanción
> automática ni una nota cero.

El flujo correcto es: la plataforma marca el intento → tú revisas la evidencia → **conversas
con el estudiante** o aplicas una evaluación oral/presencial de verificación sobre el mismo
contenido. Esa reevaluación sí es concluyente, y es un procedimiento que resiste cualquier
reclamación ante la institución. Un sistema que pone ceros automáticos por estadística te
expone a ti, no al estudiante.

---

### 7.5 Capa 4 · Entorno

Aquí es donde se resuelve —o no— el perfil A3, el del segundo dispositivo con IA.

#### Opción 1 · Safe Exam Browser (SEB) — el único bloqueo real

[Safe Exam Browser](https://safeexambrowser.org) es software libre de la ETH Zúrich. Convierte
el equipo en un terminal de examen:

- Pantalla completa **a nivel de sistema operativo**: sin Alt+Tab, sin Cmd+Tab, sin barra de tareas.
- Bloquea cambio de aplicación, capturas, portapapeles, grabadores de pantalla, máquinas virtuales.
- Lista blanca de URL: solo tu plataforma.
- **Verificable por el servidor**: SEB envía las cabeceras `X-SafeExamBrowser-RequestHash` y
  `X-SafeExamBrowser-ConfigKeyHash`. Tu servidor calcula `SHA256(URL + configKey)` y compara.
  Si no coincide, **no es SEB** y el intento se rechaza. Un navegador normal no puede
  falsificarlo sin el archivo de configuración, que va cifrado con contraseña.

```js
// src/middleware/seb.js  — verificación de la cabecera
function verifySEB(req, res, next) {
  const assessment = req.assessment;
  if (!assessment.require_seb) return next();

  const sent = req.get('X-SafeExamBrowser-ConfigKeyHash');
  const url  = `${config.APP_URL}${req.originalUrl}`;
  const expected = sha256(url + assessment.seb_config_key);

  if (!sent || !timingSafeEqual(sent, expected)) {
    return res.status(403).json({
      error: { code: 'SEB_REQUIRED',
               message: 'Esta evaluación debe presentarse con Safe Exam Browser.' }
    });
  }
  next();
}
```

**Cierra por completo A2** (Alt+Tab a la IA en el mismo equipo), que es el vector más común
después de compartir respuestas.

| A favor | En contra |
|---|---|
| Gratuito y de código abierto | Requiere instalación previa (Windows, macOS, iOS) |
| Bloqueo a nivel de SO, no de navegador | **No** existe para Android ni Chromebook |
| Verificable desde el servidor | Un segundo dispositivo físico lo elude igual |
| Sin cámara ni datos biométricos | Necesita ensayo previo con el grupo |

**Recomendación:** implementar el soporte (es ~1 día de trabajo) y activarlo como
`assessments.require_seb` para los quices con peso real, presentados en aula. Para quices
formativos, dejarlo apagado.

#### Opción 2 · Aula supervisada

La medida más efectiva del documento y no requiere una línea de código:

- Quices en sala de cómputo o con portátiles, contigo presente.
- **Celulares apagados en una caja al frente** durante el examen — esto es lo que anula A3.
- Distribución que dificulte ver pantallas ajenas.
- Con ítems parametrizados, ver la pantalla del vecino además no sirve de nada.

**Con parametrización + SEB + aula supervisada + celulares recogidos, el módulo de quices
llega a ser prácticamente hermético.** Es la única combinación que puedo afirmarte con
honestidad que cumple lo que pides.

---

### 7.6 Capa 5 · Diseño de la evaluación

Si el quiz se presenta en casa, esta capa —no el software— es tu defensa principal.

| Estrategia | Efecto |
|---|---|
| **Muchos quices de bajo peso** en vez de pocos de peso alto | Reduce el incentivo. Copiar en un quiz que vale 2 % no compensa el riesgo |
| **Tiempo ajustado por ítem** | Con parametrización, transcribir cada enunciado a una IA cuesta 40–60 s. Un límite de 75–90 s por ítem deja resolver con soltura pero no consultar |
| **Un ítem a la vez, sin retroceso** | Impide ver el examen completo antes de empezar y luego resolverlo en bloque afuera |
| **Entrega escalonada** | El ítem *n+1* solo se entrega al responder el *n*. El examen completo nunca existe en el cliente |
| **El peso vive en lo supervisado** | Quices en línea 10–15 % del curso; el 85 % restante en evaluación híbrida con procedimiento verificado (Módulo 3). **Este es el argumento estructural**: si la IA solo puede ganar el 15 %, deja de ser un problema |
| **Ventana de presentación corta** | Todo el grupo el mismo día, en la misma franja de 2 horas. Reduce el filtrado entre horarios |

> La pregunta que conviene hacerse no es «¿cómo impido que use IA?» sino **«¿cómo hago que
> usar IA no le sirva para aprobar?»**. La segunda sí tiene respuesta, y tu diseño híbrido
> 20/80 del Módulo 3 ya es esa respuesta.

---

### 7.7 Capa 6 · Disuasión y proceso

Medidas de bajo costo y efecto real.

#### Declaración de integridad

Pantalla obligatoria antes de cada intento, con casilla de aceptación y registro en
`audit_log` (quién, cuándo, desde qué IP hasheada). La literatura sobre códigos de honor
muestra un efecto modesto pero consistente, y sobre todo **elimina el «no sabía que estaba
prohibido»** en cualquier proceso posterior. Texto sugerido en §12.2.

#### Marca de agua por estudiante

Cada intento recibe una marca invisible en el enunciado: caracteres de ancho cero o
micro-variaciones de redacción, distintas por estudiante.

```
Estudiante A:  "El valor de cos(0°) es:"
Estudiante B:  "El valor de cos(0°)​ es:"      ← marca invisible
Estudiante C:  "¿Cuál es el valor de cos(0°)?"      ← variante de redacción
```

Si aparece una captura del examen en un grupo de WhatsApp, la marca identifica de quién salió.
No previene la filtración: **la vuelve atribuible**, que en la práctica disuade más.

#### Ítems canario

Uno o dos ítems por quiz cuya respuesta correcta **difiere entre estudiantes** de forma
deliberada, y que no puntúan. Si un estudiante marca la variante que corresponde al examen de
otro, eso es evidencia directa de que copió la clave ajena. Es la trampa clásica de los
cartógrafos —la calle falsa en el mapa— aplicada a evaluación.

#### Política escrita y publicada

Un documento de una página, entregado el primer día y enlazado desde la plataforma:
qué se considera trampa, qué se monitorea, qué se hace ante una alerta. **Monitorear sin
avisar es un problema legal bajo la Ley 1581**; avisar además aumenta el efecto disuasorio.

---

## 8. Contra la IA, específicamente

Reúno aquí lo disperso, porque es tu preocupación central.

### Lo que no funciona

| Idea | Por qué no |
|---|---|
| Detectar texto generado por IA | Falsos positivos inaceptables y sesgo documentado. No es evidencia válida para una decisión académica. |
| Bloquear los dominios de las IA | Solo funciona en tu red; el celular usa datos móviles. Y hay decenas de servicios nuevos cada mes. |
| Preguntas «que la IA no puede resolver» | En matemáticas de pregrado, los modelos actuales resuelven prácticamente todo, incluidas las que llevan gráficas o imágenes. Diseñar así es perseguir un blanco que se mueve más rápido que tú. |
| Vigilancia por cámara con IA | Ver §10. |

### Lo que sí funciona

Ordenado por efectividad real:

| # | Medida | Efecto sobre el uso de IA |
|---|---|---|
| 1 | **Celulares recogidos + aula supervisada** | ☠️ Lo elimina. Es la única medida con eficacia cercana al 100 % |
| 2 | **SEB** | ☠️ Elimina el uso en el equipo del examen |
| 3 | **Peso bajo del quiz + peso alto en procedimiento verificado** | ☠️ Lo vuelve irrelevante para la nota. **Tu mejor defensa estructural** |
| 4 | **Ítems parametrizados + tiempo ajustado** | 🔽 Lo encarece: hay que transcribir cada enunciado, y el reloj no alcanza |
| 5 | **Entrega escalonada, un ítem a la vez** | 🔽 Impide resolver el examen completo de una sola consulta |
| 6 | **Analítica de latencias** | 👁️ No lo impide, lo hace **visible** después |
| 7 | **Contraste en línea vs. presencial** | 👁️ El detector más confiable disponible |
| 8 | **Declaración de integridad** | 🔽 Efecto modesto, costo casi nulo |

### La conclusión honesta

> Para un quiz en línea **sin supervisión**, la respuesta técnica al uso de IA es: **no existe**.
> La respuesta pedagógica sí existe y es la que ya está en tu diseño: **que el quiz en línea
> valga poco y que la nota real dependa del procedimiento hecho a mano y verificado por ti**.
>
> Para un quiz en línea **en tu aula**, con SEB y celulares recogidos, la respuesta técnica sí
> existe y es sólida.

Por eso la pregunta de §9 es la que más condiciona el trabajo del módulo.

---

## 9. Configuraciones decididas

> **Decisión (2026-07-27):** los quices se presentan **en clase**. Excepcionalmente en casa, y
> en ese caso **con sustentación en clase obligatoria**.

Esto es lo mejor que podía pasarle al módulo. La Configuración A es la norma y alcanza un
nivel de integridad muy alto; el caso excepcional queda cubierto por la sustentación, que es
una defensa más fuerte que cualquier control de navegador.

### 9.1 Configuración A — Quiz en clase 🎯 *(por defecto)*

| Ajuste | Valor |
|---|---|
| Ítems parametrizados | ✅ Sí |
| SEB obligatorio | ✅ Sí (`require_seb = true`) — ver la salvedad de §9.4 |
| Celulares recogidos | ✅ Sí (protocolo §12.1) |
| Tiempo por ítem | 60–75 s |
| Entrega escalonada, sin retroceso | ✅ Sí |
| Retroalimentación | Al cerrar la evaluación |
| Umbral de foco | 2 episodios, **marcar** el intento (nunca cerrarlo) |
| Peso en el curso | **Hasta 30 %** — la integridad lo soporta |
| Analítica | Activa, como verificación |
| Sustentación | No requerida |

**Cobertura:** los siete perfiles del §5 quedan cubiertos, incluido A3 (segundo dispositivo
con IA), que se elimina por la recogida de celulares. A7 (suplantación) se cierra con la
verificación de identidad al ingresar al salón.

### 9.2 Configuración C — Quiz en casa **con sustentación** ⭐ *(caso excepcional)*

Sustituye a la antigua Configuración B. Tu regla —«si se hace en casa, se sustenta en
clase»— es más fuerte que todo lo que puede hacer el software, y merece estar modelada en la
plataforma, no quedar en una libreta.

| Ajuste | Valor |
|---|---|
| Ítems parametrizados | ✅ Sí — imprescindible aquí |
| SEB | ❌ No exigible sin supervisión |
| Tiempo por ítem | 45–60 s |
| Entrega escalonada, sin retroceso | ✅ Sí |
| Retroalimentación | Al cerrar |
| Ventana de presentación | Franja fija para todo el grupo |
| Umbral de foco | Informativo, sin cierre automático |
| **Nota** | **Provisional** hasta la sustentación |
| **Sustentación** | ✅ Obligatoria (§9.3) |
| Peso en el curso | Puede ser igual al de un quiz en clase, **porque la sustentación lo respalda** |

**El cambio importante frente a lo que te propuse antes:** ya no hace falta castigar el peso
del quiz en casa. Con sustentación, la nota está verificada presencialmente, así que puede
valer lo mismo. La sustentación convierte un quiz débil en uno fuerte.

### 9.3 Diseño del módulo de sustentación

Esta es la parte nueva. La sustentación no es una reevaluación: es una **verificación de
autoría** sobre el trabajo que el estudiante ya entregó.

#### Cómo funciona

```
1. El estudiante presenta el quiz desde casa
   → el servidor calcula answer_grade y la deja en estado 'provisional'
   → el estudiante ve "Nota pendiente de sustentación", no el número

2. La plataforma selecciona a quién sustentar (§9.3.2)

3. En clase, abres la ficha de sustentación del estudiante:
   ┌────────────────────────────────────────────────────┐
   │  Estudiante M · Quiz 3 · Nota provisional 4,7      │
   │  🚩 Marcado: 2 episodios de ausencia, 41 s          │
   ├────────────────────────────────────────────────────┤
   │  Ítem 7 (respondió CORRECTO en 8 s)                │
   │  "¿Cuál es el resultado de (-14) × (7)?"           │
   │  Su respuesta: -98                                 │
   │                                                     │
   │  → Pídele que lo resuelva en el tablero            │
   ├────────────────────────────────────────────────────┤
   │  Resultado:  ( ) Confirma  ( ) Parcial  ( ) No     │
   │  Observación: ______________________________       │
   └────────────────────────────────────────────────────┘

4. Registras el resultado → la nota se vuelve definitiva
```

**La clave está en la parametrización.** Como el ítem 7 de ese estudiante tiene *sus* números
—nadie más recibió `(-14) × (7)`— pedirle que lo reproduzca es una verificación limpia: o sabe
resolver ese problema concreto, o no. No hay banco que memorizar.

#### 9.3.1 Políticas de resolución

Configurable por evaluación (`defense_policy`):

| Política | Regla | Cuándo usarla |
|---|---|---|
| **`confirm`** *(por defecto)* | Confirma → la nota provisional queda firme. Parcial → se aplica un factor (por defecto 0,7). No confirma → la nota es la de la sustentación (típicamente 0) | Sustentación corta, 2–3 min por estudiante |
| **`weighted`** | `final = 0,2 × quiz + 0,8 × sustentación` — reutiliza exactamente la fórmula del Módulo 3 | Cuando quieras que la sustentación sea evaluación en sí misma |

`confirm` es la recomendada: el objetivo es verificar autoría, no volver a examinar. Y cuesta
un tercio del tiempo de clase.

#### 9.3.2 Sustentación por muestreo ⭐

**Sustentar a 30 estudiantes a 3 minutos son 90 minutos: una clase entera.** No es sostenible
como rutina. La solución es muestrear, y hacerlo público:

```
Se sustenta:
  · el 100 % de los intentos MARCADOS por la analítica (§7.4)
  · más un 25 % ALEATORIO del resto
  · más cualquiera que tú elijas
```

El efecto disuasorio no depende de sustentar a todos, sino de que **nadie sepa de antemano si
le toca**. Y como los marcados entran siempre, quien hizo trampa tiene una probabilidad muy
alta de caer. Con 30 estudiantes esto son ~10 sustentaciones, unos 30 minutos: eso sí cabe en
una clase.

Aquí es donde la analítica del §7.4 deja de ser un panel bonito y se vuelve accionable:
**decide a quién sustentar**. Se cierra el ciclo.

#### 9.3.3 Modelo de datos

```sql
-- Añadir a assessments
ALTER TABLE assessments ADD COLUMN requires_defense   INTEGER NOT NULL DEFAULT 0;
ALTER TABLE assessments ADD COLUMN defense_policy     TEXT NOT NULL DEFAULT 'confirm'
                                    CHECK (defense_policy IN ('confirm','weighted'));
ALTER TABLE assessments ADD COLUMN defense_sample_pct INTEGER NOT NULL DEFAULT 25;
ALTER TABLE assessments ADD COLUMN partial_factor     REAL NOT NULL DEFAULT 0.7;

CREATE TABLE defenses (
  id             INTEGER PRIMARY KEY,
  attempt_id     INTEGER NOT NULL UNIQUE REFERENCES attempts(id) ON DELETE CASCADE,
  student_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  selection      TEXT NOT NULL CHECK (selection IN ('flagged','random','manual')),
  flag_reasons   TEXT,                    -- JSON: por qué lo marcó la analítica
  probe_items    TEXT NOT NULL,           -- JSON: ítems elegidos para preguntar

  outcome        TEXT CHECK (outcome IN ('confirmed','partial','not_confirmed','absent')),
  observation    TEXT,
  provisional_grade REAL NOT NULL,        -- la nota del quiz, antes de sustentar
  final_grade    REAL,                    -- tras aplicar defense_policy
  policy_snapshot TEXT,                   -- JSON con la política aplicada

  defended_at    TEXT,
  defended_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_defenses_pending ON defenses(student_id, outcome);
```

`attempts.status` gana el valor `provisional`, y ninguna nota con `requires_defense = 1` se
publica sin `defenses.outcome`.

#### 9.3.4 Salvaguardas

- **La sustentación se registra siempre**, confirme o no. Es la evidencia que te respalda.
- **`policy_snapshot`** guarda la política aplicada, igual que en el Módulo 3: si cambias la
  regla después, las notas resueltas conservan la suya.
- **`absent`** es un resultado explícito, con su propia política — no es lo mismo no confirmar
  que no presentarse.
- **Derecho a réplica:** el estudiante ve el resultado y tu observación. Una sustentación no
  confirmada debe poder discutirse antes de quedar en firme.

### 9.4 Salvedad operativa sobre SEB — necesita tu confirmación

Safe Exam Browser **no existe para Android ni para Chromebook**. Y en
[public/app.js:441-474](reference/legacy/app.js.old#L441-L474) hay bastante código para móviles, lo que
sugiere que algunos de tus estudiantes presentan desde el celular.

Si eso es así, `require_seb = true` los dejaría fuera. Tres salidas, de mejor a peor:

| Opción | Implicación |
|---|---|
| **Sala de cómputo** con SEB preinstalado | La mejor con diferencia. SEB queda obligatorio y uniforme para todos. Requiere reservar sala |
| **Portátiles propios** (Windows/macOS) con SEB + los de Android en sala o al frente | Funciona, pero es desigual y hay que gestionarlo cada vez |
| **Sin SEB**, solo telemetría + celulares recogidos + parametrización | Sigue siendo una integridad alta: la recogida de celulares ya elimina A3, y la parametrización elimina A1/A4/A5. Se pierde solo el bloqueo de Alt+Tab en el propio equipo |

**Importante:** aun sin SEB, la Configuración A en aula supervisada es sólida. SEB añade el
cierre de A2, no es el que sostiene el esquema. Si conseguir sala es difícil, prefiero que
implementemos SEB como opcional (`require_seb` por evaluación) y lo actives cuando tengas
sala, en vez de bloquear la fase entera por eso.

---

## 10. Lo que NO recomiendo construir

### Vigilancia por cámara con IA (proctoring)

Es lo que ofrecen los productos comerciales y entiendo la tentación. Mi recomendación es
**no construirlo**, por cuatro razones concretas:

1. **Legal (Colombia).** La imagen facial y el análisis de comportamiento son **datos
   sensibles** bajo la Ley 1581 de 2012, art. 5. Exigen consentimiento previo, expreso e
   informado, específico y separado; el estudiante puede negarse **y tú debes ofrecerle una
   alternativa equivalente**. Además implica almacenar video de menores de edad en algunos
   casos, con obligaciones adicionales. El costo de cumplimiento supera con mucho el beneficio.
2. **Técnica.** Los sistemas de detección facial tienen tasas de error documentadamente
   mayores en personas de piel oscura y produce falsos positivos con condiciones normales:
   mirar hacia abajo para escribir, tics, iluminación deficiente, un familiar que pasa por
   detrás.
3. **Equidad.** Obliga al estudiante a mostrar su habitación. Penaliza a quien vive en un
   espacio compartido, sin buena conexión o sin un cuarto propio, que es exactamente el
   estudiante que ya está en desventaja.
4. **Eficacia.** No detiene A3: un celular fuera del encuadre de la cámara sigue funcionando.
   Pagas todo el costo legal, técnico y humano por una defensa que el vector principal elude.

**La alternativa que sí recomiendo** —aula supervisada + SEB + verificación de procedimiento
a mano— es más efectiva, más barata, sin riesgo legal y sin costo para la confianza con tus
estudiantes.

### Otras que descarto

| Medida | Por qué no |
|---|---|
| Biometría de tecleo | Precisión insuficiente para una decisión académica; dato biométrico bajo Ley 1581 |
| Detección de DevTools | Se elude en minutos y genera falsos positivos con extensiones legítimas |
| Bloqueo por dirección MAC / fingerprinting agresivo | Se falsifica con facilidad; recolección desproporcionada |
| Grabación de pantalla del estudiante | Los mismos problemas del proctoring, agravados |
| Cero automático por alerta estadística | Te expone a ti ante una reclamación. La alerta dispara revisión humana, nunca sanción |

---

## 11. Backlog priorizado

Impacto (1–5) sobre integridad, esfuerzo en días.

### 🔥 Inmediato — antes del próximo examen (0,5 días, sin esperar al resto del plan)

| # | Acción | Impacto | Esfuerzo |
|---|---|---|---|
| 1 | Eliminar los 7 detectores dañinos de §3.4 — hoy pueden anular el examen de un estudiante honesto que use el celular | 🛡️ Justicia | 0,2 d |
| 2 | Deduplicar `blur` + `visibilitychange` en ventana de 1 s (§4.3) | 🛡️ Justicia | 0,1 d |
| 3 | Quitar el parámetro `duration` de la URL, fijarlo en el servidor (§4.1) | 4 | 0,1 d |
| 4 | Eliminar los 6 controles de código muerto de §3.2 | Limpieza | 0,1 d |

### Fase 2A — Fundamento (parte de la Fase 2 del PLAN, 5–6 días)

| # | Acción | Impacto | Esfuerzo |
|---|---|---|---|
| 5 | Calificación en el servidor; sin clave de respuestas en el cliente | **5** | 1,5 d |
| 6 | Reloj y `deadline_at` del servidor | **5** | 0,5 d |
| 7 | Persistencia y reanudación del intento (elimina el *reroll*, §4.4) | **5** | 1 d |
| 8 | `show_feedback` configurable, `after_close` por defecto (§4.2) | **5** | 0,5 d |
| 9 | Entrega escalonada de ítems, uno a la vez, sin retroceso | 4 | 0,5 d |
| 10 | Latido firmado con número de secuencia (§7.3) | 4 | 1 d |
| 11 | Vinculación de sesión y dispositivo; detección de concurrencia | 3 | 0,5 d |

### Fase 2B — Parametrización ⭐ (4–5 días)

| # | Acción | Impacto | Esfuerzo |
|---|---|---|---|
| 12 | Extraer los 12 generadores del diagnóstico al servidor, con pruebas | **5** | 1,5 d |
| 13 | Modelo `attempt_items` con semilla determinista | **5** | 1 d |
| 14 | 8–10 generadores nuevos de trigonometría | **5** | 2 d |
| 15 | Ítems de respuesta numérica (sin opciones) | 4 | 0,5 d |

### Fase 2C — Detección (3 días)

| # | Acción | Impacto | Esfuerzo |
|---|---|---|---|
| 16 | Registro de latencia por ítem + panel de anomalías | 4 | 1 d |
| 17 | Contraste en línea vs. presencial (§7.4) | **5** | 0,5 d |
| 18 | Índice de errores idénticos compartidos | 3 | 0,5 d |
| 19 | Tablero de monitoreo en vivo durante el examen | 3 | 1 d |

### Fase 2D — Entorno y disuasión (2 días)

| # | Acción | Impacto | Esfuerzo |
|---|---|---|---|
| 20 | Soporte de Safe Exam Browser con verificación de Config Key | **5** (config. A) | 1 d |
| 21 | Declaración de integridad + registro en auditoría | 2 | 0,3 d |
| 22 | Marcas de agua por estudiante | 3 | 0,4 d |
| 23 | Ítems canario | 3 | 0,3 d |

### Fase 2E — Sustentación en clase ⭐ (2 días)

Para el caso «quiz en casa» (§9.2, §9.3).

| # | Acción | Impacto | Esfuerzo |
|---|---|---|---|
| 24 | Estado `provisional` del intento; la nota no se publica sin sustentar | **5** | 0,4 d |
| 25 | Tabla `defenses` + políticas `confirm` / `weighted` con `policy_snapshot` | **5** | 0,5 d |
| 26 | Selección por muestreo: 100 % marcados + 25 % aleatorio + manual (§9.3.2) | **5** | 0,4 d |
| 27 | Ficha de sustentación con ítems sonda y sus valores propios del estudiante | 4 | 0,5 d |
| 28 | Vista del estudiante: resultado, observación y derecho a réplica | 3 | 0,2 d |

**Total del módulo de quices con integridad completa: ~17 días**, frente a los 5–6 estimados
en la Fase 2 original del [PLAN.md](PLAN.md). La diferencia son las capas 1, 3 y 4 más el
módulo de sustentación.

---

## 12. Anexos

### 12.1 Protocolo de aula (Configuración A)

```
ANTES
  □ Verificar que SEB está instalado en todos los equipos (ensayo la clase anterior)
  □ Copia de respaldo de la base de datos
  □ Confirmar la ventana de apertura de la evaluación

AL INICIO
  □ Celulares y relojes inteligentes apagados, en caja al frente del salón
  □ Verificación de identidad al ingresar
  □ Lectura en voz alta de la política de integridad
  □ Los estudiantes abren SEB con el archivo de configuración; sin él, no hay acceso

DURANTE
  □ Tablero de monitoreo abierto en tu equipo
  □ Circular por el salón — la presencia física sigue siendo el mejor control
  □ Registrar por escrito cualquier incidente en el momento

AL CERRAR
  □ Cerrar la evaluación en la plataforma (esto libera la retroalimentación)
  □ Revisar el reporte de anomalías antes de publicar notas
  □ Devolver los celulares
```

### 12.2 Texto de la declaración de integridad

> **Declaración de integridad académica**
>
> Al iniciar esta evaluación declaro que:
>
> - La presento de forma **individual**, sin ayuda de otras personas.
> - **No** consultaré apuntes, internet, mensajería ni herramientas de inteligencia
>   artificial durante su desarrollo, salvo los materiales que la docente haya autorizado
>   de forma expresa.
> - **No** compartiré el contenido de esta evaluación —preguntas, respuestas o capturas—
>   con ninguna persona, durante ni después de su presentación.
> - Entiendo que la plataforma registra el tiempo de respuesta de cada pregunta y los
>   cambios de ventana durante el examen, con el único fin de verificar la integridad de
>   la evaluación, y que estos datos se conservan hasta el cierre del periodo académico.
> - Entiendo que un indicio de irregularidad da lugar a una **verificación presencial**
>   sobre el mismo contenido, y que las consecuencias se rigen por el reglamento estudiantil.
>
> ☐ He leído y acepto.   `[Nombre] · [Fecha y hora] · Registrado en el sistema`

### 12.3 Umbrales iniciales sugeridos

Valores de arranque. **Recalibrar con datos propios tras 2–3 aplicaciones.**

| Parámetro | Config. A (clase) | Config. C (casa + sustentación) |
|---|---:|---:|
| Episodios de ausencia antes de advertir | 1 | 2 |
| Episodios antes de marcar el intento | 2 | 3 |
| Segundos acumulados fuera de foco para marcar | 20 | 60 |
| Cierre automático del intento | ❌ nunca | ❌ nunca |
| Latidos perdidos consecutivos = ausencia | 3 (30 s) | 3 (30 s) |
| Deriva de reloj tolerada | 30 s | 30 s |
| Segundos por ítem | 60–75 | 45–60 |
| Ítems mostrados / tamaño del banco | ≥ 1:6 | ≥ 1:8 |
| Latencia sospechosa por ítem | > p90 del grupo | > p90 del grupo |

**Nota sobre el cierre automático:** recomiendo desactivarlo en ambas configuraciones. El
comportamiento actual —cerrar el examen al llegar a 5 violaciones— convierte un falso positivo
en la pérdida del examen, y ya vimos en §3.4 y §4.3 cuántos falsos positivos se producen. Con
el marcado del intento tú decides después, con la evidencia completa a la vista. Es más justo
y más defendible.

### 12.4 Matriz de cobertura final

| Perfil | Capa 0 | Capa 1 | Capa 2 | Capa 3 | Capa 4 | Capa 5 | Resultado |
|---|:--:|:--:|:--:|:--:|:--:|:--:|:--|
| A1 Compartir respuestas | | ☠️ | | 👁️ | | | **Eliminado** |
| A2 Segunda pestaña | | | 👁️ | 👁️ | ☠️ | | **Eliminado con SEB** |
| A3 Segundo dispositivo (IA) | | 🔽 | | 👁️ | ☠️* | 🔽 | **Eliminado** (celulares recogidos) |
| A4 Buscar el enunciado | | ☠️ | | | | 🔽 | **Eliminado** |
| A5 Banco filtrado | | ☠️ | | | | | **Eliminado** |
| A6 Manipulación técnica | ☠️ | | 👁️ | | | | **Eliminado** |
| A7 Suplantación | | | 👁️ | 👁️ | ☠️* | | **Eliminado** (identidad en la puerta) |

☠️ elimina · 🔽 encarece · 👁️ detecta · \* requiere clase supervisada

**Con la decisión de §9 (quices en clase), los siete perfiles quedan cubiertos.** Para el caso
excepcional del quiz en casa, A2, A3 y A7 los cierra la **sustentación** (§9.3): responder
desde casa con ayuda no sirve si hay que reproducir el ítem en el tablero.

---

## Resumen

1. **Hay cuatro correcciones que conviene hacer esta semana**, cuesten lo que cuesten las demás:
   quitar los detectores que expulsan a estudiantes honestos, deduplicar el contador, sacar la
   duración de la URL y limpiar el código muerto. Media jornada.
2. **La medida de mayor impacto es la parametrización de ítems**, y ya tienes los 12
   generadores escritos en el archivo del diagnóstico. Reutilizarlos elimina de raíz los
   perfiles A1, A4 y A5, que son la mayoría de la trampa real en un aula. Y es lo que hace
   posible la sustentación por ítem propio (§9.3).
3. **Con los quices en clase, la IA deja de ser el problema central.** Celulares recogidos
   elimina el único vector que el software no puede tocar. El esquema queda con cobertura
   completa sobre los siete perfiles de amenaza.
4. **La sustentación en clase es la pieza más valiosa del esquema** para el caso excepcional,
   y por eso queda modelada en la plataforma (§9.3) en vez de vivir en una libreta. Con
   muestreo (marcados + 25 % aleatorio) cuesta ~30 min de clase, no 90.
5. **No construir vigilancia por cámara.** Costo legal alto bajo la Ley 1581, eficacia baja
   contra el vector que te preocupa, y daño a la confianza con el grupo.

**Único punto abierto:** la salvedad de SEB en §9.4 — si los quices se presentan en sala de
cómputo o con equipos propios (incluidos celulares Android, que SEB no soporta). No bloquea:
implemento `require_seb` como opción por evaluación y lo activas cuando tengas sala.
