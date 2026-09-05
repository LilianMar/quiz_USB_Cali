# Plataforma Docente — USB Cali

Plataforma de apoyo a la docencia: quices en línea, evaluación diagnóstica y
calificación de evaluaciones manuales.

**Estado:** Fases 0 a 5 completas — los cuatro módulos funcionan de extremo a
extremo: quices con calificación en el servidor, diagnósticos, calificación
manual e híbrida 20/80 y libro de calificaciones. Queda la Fase 6 (endurecimiento
y despliegue).

- [PLAN.md](PLAN.md) — hoja de ruta completa. La
  [§15 Bitácora de hallazgos](PLAN.md#15-bitácora-de-hallazgos) registra lo que
  va apareciendo durante la implementación de cada fase.
- [EVALUACION_ANTITRAMPAS.md](EVALUACION_ANTITRAMPAS.md) — diseño de integridad académica.

---

## Requisitos

- Node.js 20.9 o superior.

## Puesta en marcha

```bash
npm install

cp .env.example .env
npm run secrets          # genera SESSION_SECRET y APP_SALT -> copiar al .env

npm run migrate          # crea el esquema de la base de datos
npm run seed:admin       # crea tu cuenta docente (pide la contraseña por teclado)
npm run migrate:legacy   # opcional: importa data/*.json del sistema anterior

npm start
```

| Página | Ruta |
|---|---|
| Iniciar sesión | `http://localhost:3000/login` |
| Panel docente | `http://localhost:3000/docente` |
| Panel estudiante | `http://localhost:3000/estudiante` |
| Mis notas (estudiante) | `http://localhost:3000/notas` |
| Registro de estudiantes | `http://localhost:3000/registro` |

La raíz (`/`) redirige según quién entre: al login sin sesión, a `/estudiante` o
a `/docente` con ella.

> Si la plataforma no vive en la raíz de un dominio sino colgada de una ruta
> —`https://lidis.usbcali.edu.co/quiz/`—, todas las direcciones de la tabla
> llevan ese prefijo delante: `/quiz/login`, `/quiz/docente`. El prefijo sale de
> `APP_URL` y no se configura por separado; ver [Despliegue](#despliegue).

El servidor **no arranca** si falta configuración obligatoria. Es deliberado:
antes existían una contraseña de administrador y un secreto de sesión embebidos
en el código, y arrancar con valores por defecto era el fallo de seguridad más
grave del proyecto.

## Cómo empezar un curso

1. **Panel docente → Nuevo periodo** (ej. `2026-2`).
2. **Nueva materia** dentro de ese periodo.
3. **Nuevo grupo** dentro de la materia → se genera un **código de matrícula**.
4. Comparte el código en clase (o el enlace `/registro?codigo=XXXX`).
   Los estudiantes crean su cuenta y quedan matriculados automáticamente.
5. Cierra la inscripción del grupo después de la primera semana.

**Alternativa sin autoservicio:** en la vista del grupo, *Importar CSV* con
columnas `nombre` y `correo`. Crea las cuentas y muestra **una sola vez** las
contraseñas temporales para que las entregues en persona.

**Si un estudiante olvida su contraseña:** en la lista del grupo, *Restablecer
clave* genera un código de un solo uso válido 24 horas. Se entrega en persona;
el estudiante lo usa en `/restablecer`.

## Cómo aplicar un quiz

1. En la materia → **Nuevo banco** de preguntas. Escríbelas o usa *Importar JSON*
   con el formato `{ question, options, answerIndex, explanation }`. Tu banco de
   trigonometría ya convertido está en `seeds/banco-trigonometria.json`.
2. En la materia → **Nueva evaluación**: título y duración.
3. En la evaluación, añade una **regla**: «8 preguntas fáciles del banco X».
   Con reglas, cada estudiante recibe una selección distinta.
4. Revisa la configuración y pulsa **Abrir**.
5. Durante el examen, **Monitorear** muestra quién va por dónde, cuánto lleva y
   qué intentos quedaron marcados. Desde ahí también se **reinicia** a quien se
   le corte el examen (ver abajo).
6. Al terminar, **Cerrar y publicar** libera los resultados de todo el grupo a la vez.

### Si a alguien se le corta el examen

En **Monitorear**, cada estudiante tiene dos botones que parecen lo mismo y no lo
son:

| | Qué hace | Cuándo |
|---|---|---|
| **Reiniciar** | Descarta el intento y **vuelve a presentar** desde cero | Se cayó la red, se apagó el equipo, se cerró el navegador |
| **Anular** | La entrega **no cuenta** | Decisión disciplinaria |

Los dos piden un motivo, que queda en la auditoría. La diferencia se guarda ahí:
meses después, «se le reinició porque se cayó la red» y «se le anuló» no son lo
mismo ante una reclamación.

Al reiniciar: el estudiante recibe **preguntas nuevas** y lo que llevaba
respondido no se recupera. El intento anterior no se borra —queda con sus
respuestas y su telemetría—, simplemente deja de contar.

> Si reinicias con la evaluación ya **cerrada**, el estudiante se queda sin el
> intento viejo y sin poder hacer uno nuevo. La pantalla te avisa cuando pasa.

### Por qué «Al cerrar» es la opción por defecto

Con retroalimentación inmediata, quien termina primero sale del salón con las
preguntas, sus respuestas y sus explicaciones. Publicar al cerrar evita eso.
Solo conviene la inmediata en diagnósticos y práctica, donde el objetivo es
aprender y la nota no cuenta.

> No hay envío de correo configurado. El control de acceso al curso es el código
> de matrícula, y la entrega de credenciales es presencial —lo que además
> verifica la identidad mejor que un correo. Ver [PLAN.md §15, H-011](PLAN.md#h-011).

## Después del quiz: a quién conviene sustentar

En la evaluación cerrada, **Analítica** abre un panel que ordena las entregas por
cuánta atención merecen. No dice quién copió. Dice a quién vale la pena pedirle
que explique su procedimiento en clase.

Cuatro indicadores, ninguno concluyente por separado:

| Indicador | Qué mira |
|---|---|
| Más rápido de lo que se puede leer | Un límite físico de lectura, no una comparación con el grupo |
| Lento pero correcto donde el grupo falla | Latencia muy por encima de la mediana + acierto atípico |
| Ritmo demasiado uniforme | Responder siempre en el mismo tiempo no es humano |
| Acierto tras una ausencia larga | Salida de la pestaña ≥ 20 s seguida de acierto en un ítem difícil |

Además: **pares con errores idénticos** (con ítems parametrizados casi nunca
aparecen, y esa ausencia es la señal de que la parametrización funciona) y
**contraste entre dos evaluaciones** de la misma materia, que es la base de la
comparación en línea/presencial cuando exista el Módulo 3.

Tres decisiones de diseño que conviene conocer antes de usarlo:

- Se usa **mediana y MAD**, no promedio y desviación estándar. Un solo estudiante
  que tardó veinte minutos desplaza el promedio lo suficiente como para esconder
  al resto.
- Si una señal afecta a **más del 60 % del grupo**, deja de puntuar y se informa
  aparte: es un umbral mal calibrado para ese examen, no cuarenta tramposos
  ([H-025](PLAN.md#h-025)).
- Las **salidas de la evaluación nunca se suprimen**: son un hecho registrado,
  no una inferencia.

Cada consulta al panel queda en la auditoría ([H-027](PLAN.md#h-027)).

## Libro de calificaciones (Fase 5)

Responde «¿cómo va este estudiante?» y «¿cómo va el grupo?» sin abrir una hoja de
cálculo. En la materia → **Libro**.

### Actual y proyectada no son lo mismo

Es la distinción que sostiene todo el módulo:

| | Qué significa |
|---|---|
| **Actual** | Cómo va con lo cursado **hasta hoy** |
| **Proyectada** | Cómo quedaría si lo que falta valiera cero |

A mitad de semestre, alguien con 5,0 en todo lo entregado tiene una proyectada de
2,5 — y eso no es «va mal», es «todavía no ha terminado». Van las dos, con la
cobertura al lado.

### De dónde sale cada nota

Una nota puede venir de tres sitios, y cada uno sustituye al anterior:

```
calificación manual  →  sustentación  →  nota del quiz
```

Y solo cuenta lo **publicado**: una manual con su `Publicar`, una sustentación
resuelta, un quiz con la evaluación cerrada.

La matriz distingue **«no presentó»** (—) de **«calificada, sin publicar»** (·).
La primera es del estudiante, la segunda es tuya ([H-049](PLAN.md#h-049)).

### Pesos

Si no suman 100 % te avisa — en la pantalla y **dentro del CSV**, porque un
archivo se abre meses después y fuera de contexto.

### Exportación

`Exportar CSV`, por grupo o del curso completo. Un estudiante llamado
`=HYPERLINK("http://malo","Reclama tu nota")` **no ejecuta nada** al abrir el
archivo en Excel: se le antepone un apóstrofo. Cada exportación queda en la
auditoría — sacar todas las notas del curso deja rastro.

### Lo que ve el estudiante

En `/notas`: sus notas publicadas, el peso de cada una, el desglose 20/80 cuando
aplica y su promedio con el porcentaje del curso ya calificado. Ver de dónde sale
cada punto evita la mitad de las reclamaciones.

### Estadísticas del grupo

Promedio **y mediana** juntos. Cuando se separan, esa distancia es en sí misma la
información: el grupo no es homogéneo y el promedio por sí solo esconde a alguien
— la pantalla lo dice cuando pasa.

## Evaluación diagnóstica (Fase 4)

Mide de dónde parte el grupo antes de empezar. **No lleva nota**: informa para
planear, no califica por no saber todavía.

### Cómo se usa

1. En la materia → **Diagnóstico**. Escribe el objetivo de aprendizaje y la
   temática en tus palabras.
2. **Generar borrador** — el servidor produce los ítems y los guarda inactivos.
3. **Revisar**: edita enunciado, tema y opciones de cada uno. Solo lo que marques
   como revisado se publica; lo demás queda fuera y se te dice cuánto.
4. **Publicar** → crea la evaluación. Se aplica con el mismo motor de quices.
5. **Reporte** cuando terminen.

### Dos calidades de generación, y conviene saber cuál te toca

| Si el tema es… | Qué sale |
|---|---|
| **Matemáticas** | Ejercicios reales, con respuesta verificable: *«¿Cuánto es el 50 % de 250?»* |
| Cualquier otra área | Ítems de plantilla que evalúan familiaridad, no dominio |

La pantalla te lo dice **mientras escribes la temática**, antes de generar nada.

> Para áreas fuera de matemáticas, trata el resultado como un **borrador para
> editar**, no como un examen ([H-044](PLAN.md#h-044)). Los ítems de plantilla
> parecen preguntas pero se responden por forma más que por saber.

### Lo que cambió respecto a tu herramienta actual

- **La generación ocurre en el servidor.** En el HTML original ocurría en el
  navegador, con las respuestas correctas del lado del estudiante desde el primer
  instante.
- **Es reproducible**: misma semilla, mismo diagnóstico.
- **Hay un paso de revisión** antes de publicar. Es el cambio más importante.
- Los 12 generadores matemáticos son los mismos que ya usan tus quices.

### El reporte

El valor está en el agregado, no en la nota individual. Saber que Ana sacó 3,2 no
sirve para planear; saber que el 70 % del grupo falla «fracciones» decide cómo
empieza la primera semana.

- **Acierto por tema**, ordenado de peor a mejor: lo primero que lees es lo que
  hay que reforzar.
- **Las preguntas que más se fallan**, en crudo.
- **Mapa de calor** tema × estudiante, para saber a quién buscar.
- **Cobertura**: si solo presentaron 6 de 30, te avisa — un 80 % de acierto sobre
  una quinta parte del grupo no dice nada del grupo.

## Calificación manual e híbrida (Fase 3)

El módulo del **20/80**: el estudiante responde en línea, pero la nota depende de
que el procedimiento hecho a mano respalde la respuesta.

### Los dos escenarios

| Tipo | Cuándo | Nota |
|---|---|---|
| **100 % manual** | Examen en papel, calificado a mano | La de la rúbrica |
| **Híbrida** | Respuesta en línea + procedimiento a mano | `0,2 × respuesta + 0,8 × procedimiento` |

Se elige en la configuración de la evaluación, en *Tipo de evaluación*.

### Cómo se usa

1. En la materia → **Rúbricas** → *Usar la de ejemplo* (planteamiento 2,
   desarrollo 4, justificación 2, notación 2). Trabaja sobre los puntos que
   quieras: el servidor escala solo a la escala del curso.
2. En la evaluación, elige el tipo y la rúbrica.
3. **Calificar** → *Generar lista*: crea una ficha por estudiante matriculado.
   Quien no entregó aparece igual, en rojo — que es justo a quien hay que ver.
4. Sube las fotos de las hojas y califica en la **vista dividida**: el
   procedimiento a la izquierda, sus respuestas en línea y la rúbrica a la
   derecha.
5. **Publicar todo** cuando termines.

Está pensada para no perder ritmo: *Guardar y siguiente* avanza solo, <kbd>↑</kbd>
y <kbd>↓</kbd> mueven entre estudiantes, y la nota se recalcula en vivo al
escribir cada criterio.

### Lo que hay que decirle al grupo el primer día

Con 20/80, **quien desarrolla impecablemente y comete un error aritmético al
final saca 4,0**. Y **quien acierta la respuesta sin mostrar cómo llegó saca
1,0**. Es deliberado —premia el proceso— pero es exactamente el tipo de regla que
genera reclamaciones si se descubre al ver la nota.

Si un estudiante no entrega procedimiento, decides tú qué pasa: que cuente solo
la respuesta, que la nota quede pendiente, o que se anule la evaluación.

### Las notas

Nada se publica hasta que tú lo publiques. Una vez publicada, **cambiarla exige
retirarla primero** ([H-043](PLAN.md#h-043)): el paso extra deja en la auditoría
quién la retiró, cuándo y cuál era.

El estudiante ve el desglose completo —cuánto puso la respuesta, cuánto el
procedimiento, qué dio cada criterio— y puede volver a mirar la foto de su propia
hoja. Ver de dónde sale la nota evita la mitad de las reclamaciones.

### Los archivos

Las fotos de los exámenes son datos personales: llevan el nombre y la letra de un
estudiante. Viven **fuera del webroot**, con nombre asignado por el servidor, y
solo se sirven por una ruta autenticada. Un estudiante ve su procedimiento —y
solo cuando su nota está publicada—; el de otro, nunca ([H-040](PLAN.md#h-040)).

Se aceptan JPG, PNG, HEIC, WebP y PDF, y el tipo se comprueba por el **contenido**
del archivo, no por lo que diga su nombre.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm start` | Inicia el servidor |
| `npm run dev` | Inicia con recarga automática |
| `npm run migrate` | Aplica las migraciones pendientes |
| `npm run migrate:status` | Muestra el estado de las migraciones |
| `npm run seed:admin` | Crea o actualiza la cuenta docente |
| `npm run migrate:legacy` | Importa `data/*.json` (acepta `-- --dry-run`) |
| `npm run secrets` | Genera secretos aleatorios para el `.env` |
| `npm test` | Ejecuta toda la suite |
| `npm run test:security` | Solo la suite de seguridad |
| `npm run backup` | Copia de respaldo (base + adjuntos) |
| `npm run backup:verify <ruta>` | Comprueba que un respaldo sirve |
| `npm run audit` | Auditoría de dependencias |

## Estructura

```
src/
  config/        Configuración validada con Zod (falla al arrancar si es inválida)
  db/            Conexión SQLite, migraciones, almacén de sesiones
  lib/           Utilidades: logger, criptografía, CSV seguro, errores HTTP
  middleware/    auth, CSRF, límite de tasa, validación, manejo de errores
  repositories/  Único lugar con SQL
  routes/        Encaminamiento y validación, sin lógica de negocio
  schemas/       Esquemas Zod compartidos
  services/      Lógica de negocio (assessment · items · analytics · defense ·
                 grading · diagnostic · gradebook)
  views/         Páginas del panel (fuera del webroot, requieren autenticación)
public/          Archivos estáticos: CSS, fuentes, JS del cliente
scripts/         Operación: seed-admin, migración legacy, generación de secretos
seeds/           Material docente importable (banco de preguntas)
storage/         Base de datos y procedimientos subidos — NO versionado, datos personales
tests/           unit · integration · security
```

## Seguridad

La Fase 0 cerró estos hallazgos de la auditoría (detalle en [PLAN.md §2.2](PLAN.md)):

| Hallazgo | Estado |
|---|---|
| C3 · Contraseña de administrador embebida en el código | ✅ Cerrado |
| C4 · Secreto de sesión embebido en el código | ✅ Cerrado |
| A1 · Sesiones en memoria (se perdían al reiniciar) | ✅ Cerrado |
| A2 · Sin protección CSRF | ✅ Cerrado |
| A3 · Sin límite de intentos de inicio de sesión | ✅ Cerrado |
| A4 · Pérdida de resultados por escritura concurrente | ✅ Cerrado |
| A5 · Sin cabeceras de seguridad | ✅ Cerrado |
| A6 · Cookie sin `sameSite` | ✅ Cerrado |
| M1 · Datos personales rumbo al repositorio | ✅ Cerrado |
| M2 · Sin registro de auditoría | ✅ Cerrado |
| M3 · Errores sin registrar | ✅ Cerrado |
| XSS almacenado en el panel docente | ✅ Cerrado |
| IDOR entre materias y grupos (Fase 1) | ✅ Cerrado, 25 pruebas |

**Aislamiento entre materias.** Ninguna cuenta —tampoco `admin`— accede a una
materia que no sea suya; un estudiante solo ve aquellas en las que está
matriculado. Se responde `404` en vez de `403` para no confirmar siquiera la
existencia del recurso ajeno. Verificado en
[tests/security/idor.test.js](tests/security/idor.test.js).

**Integridad del quiz (Fase 2A).** C1 y C2 —los dos hallazgos que invalidaban la
calificación— están cerrados:

| Antes | Ahora |
|---|---|
| Las respuestas viajaban en `questions.js` | El cliente nunca recibe la clave correcta |
| El navegador enviaba su propia nota | El servidor recalcula desde la base; `/submit` ignora el cuerpo |
| El temporizador vivía en el cliente | `deadline_at` en la base; el envío tardío se rechaza |
| Recargar sorteaba preguntas nuevas | Recargar reanuda el mismo intento con el mismo reloj |
| El examen completo llegaba al navegador | Se entrega una pregunta a la vez |
| La retroalimentación se veía al instante | Configurable; por defecto al cerrar la evaluación |

Verificado con **30 pruebas** en
[tests/security/attempt-integrity.test.js](tests/security/attempt-integrity.test.js),
comprobadas por mutación: se reintrodujeron ambas vulnerabilidades a propósito y
las pruebas las detectaron ([PLAN.md §15, H-016](PLAN.md#h-016)).

**Ítems paramétricos (Fase 2B).** Cada estudiante recibe **valores distintos** de
la misma pregunta, así que compartir la respuesta no le sirve a nadie:

```
Ana    ¿Cuál es la medida en radianes de un ángulo de 90°?
Luis   ¿Cuál es el resultado de (1) + (−18)?
Carla  Desde un punto a 26 m de la base de una torre…
Diego  Desde un punto a 49 m de la base de una torre…
```

23 generadores disponibles: los 12 de matemáticas fundamentales heredados del
diagnóstico y 11 nuevos de trigonometría. Cada ítem se produce a partir de una
semilla guardada, así que **se puede reproducir idéntico meses después** para
atender una reclamación.

**Cuánto protege, medido.** Si dos compañeros sentados juntos hacen el mismo
examen de 15 preguntas:

| Escenario | Preguntas en común | Ventaja máxima |
|---|---:|---:|
| Le dice la respuesta en voz alta | 0,69 de 15 | **0,23 / 5,0** |
| Copia lo que ve en su pantalla | 0,01 de 15 | ≈ 0 |

Los generadores van de 172 a 30 000 variantes según el tema. La excepción es
*Valores en ángulos notables*: tiene 49 combinaciones porque **esas son las que
existen** (17 ángulos × 3 funciones). Ahí la variedad la aporta tener varias
preguntas distintas en el examen, no el generador.

En el banco de preguntas, elige el tipo *Paramétrica*, escoge el generador y usa
**Generar ejemplos** para ver tres muestras de lo que recibirán tus estudiantes.

Esto es lo que hace segura la retroalimentación en vivo: si cada quien tiene
números distintos, ver la pantalla del vecino no ayuda.

**El quiz anterior quedó dado de baja (Fase 2C).** `/` ya no sirve la
herramienta vieja: redirige según quién llegue —sin sesión al login, estudiante
a `/estudiante`, docente a `/docente`—. Con ella se retiraron las tres vías de
escritura que no pedían autenticación:

| Retirado | Qué permitía |
|---|---|
| `POST /api/submit` | Enviar una nota calculada por el propio navegador |
| `POST /api/register-arrival` | Crear una identidad escribiendo un nombre |
| `POST /api/check-approval` | Consultar ese registro sin credencial |

Importaba porque todo el trabajo de integridad corría por una puerta mientras la
otra seguía abierta: quien quisiera una nota no tenía que vencer el motor nuevo,
le bastaba con no usarlo ([H-029](PLAN.md#h-029)).

**Tus 26 resultados de mayo y junio siguen ahí.** Se retiró la escritura, no el
historial: `/admin/resultados` y `/docente/historico` los consultan igual, y la
exportación a CSV sigue disponible. Antes de borrar nada se compararon campo por
campo contra los JSON originales.

## Entorno y disuasión (Fase 2D)

Cuatro medidas que **no impiden** hacer trampa: la encarecen o la vuelven
atribuible. Se configuran por evaluación, en *Integridad del examen*.

### Declaración de integridad

Activada por defecto. No es solo disuasión: es lo que hace **lícito** registrar
tiempos de respuesta y cambios de ventana. La Ley 1581 exige avisar, así que
monitorear sin declaración es una infracción por buena que sea la intención.

Se guarda el instante y la **versión** del texto aceptada. Si más adelante
reescribes la declaración, ante una reclamación se puede demostrar qué redacción
exacta vio ese estudiante ese día.

### Marca de agua

| Modo | Qué hace |
|---|---|
| Sin marca | Nada |
| Visible | Superpone nombre y hora en pantalla: una foto sale firmada |
| Visible + invisible | Además marca el enunciado con caracteres de ancho cero |

La invisible vuelve **atribuible** una filtración. Si el enunciado reaparece en
un chat, pégalo en *¿De dónde salió este texto?* y la marca dirá de qué sesión
salió. Basta con **un tercio** del texto; con 40 estudiantes no hay falsos
positivos ([H-031](PLAN.md#h-031)).

Dos límites que conviene tener claros: una **foto** de la pantalla no conserva la
marca —solo sobrevive al copiar y pegar— y reescribir la pregunta a mano tampoco.
Y la marca dice de qué *sesión* salió el texto, **no quién lo compartió**: un
equipo prestado produce el mismo resultado.

### Ítems canario

Una o dos preguntas cuya respuesta «correcta» **cambia según el estudiante**. No
puntúan —ni suman ni restan—. Si alguien marca la variante de otro, no acertó:
reprodujo una clave ajena. Es la única señal del sistema que distingue «copió» de
«respondió rápido», porque no depende de estadística.

Una coincidencia aislada **no es prueba**: con cuatro opciones ocurre una de cada
cuatro veces por azar, y el reporte muestra esa probabilidad junto a cada
hallazgo. Lo que significa algo es el mismo par coincidiendo varias veces.

### Safe Exam Browser

Lo único que **bloquea** de verdad: pantalla completa a nivel de sistema
operativo, sin Alt+Tab, sin portapapeles, sin capturas, solo tu dominio.

El servidor lo verifica de verdad —no se fía de que el navegador lo diga—
comparando el hash que envía SEB contra la Config Key de la evaluación.

> **Ensáyalo antes de usarlo en un examen con nota.** No existe para Android ni
> Chromebook: si un estudiante solo tiene eso, lo dejas fuera. Y el flujo tiene
> un paso fácil de olvidar: descarga el `.seb`, ábrelo en el **configurador de
> SEB**, y usa la Config Key que te muestre ahí. Un segundo dispositivo físico lo
> elude igual — eso lo resuelve el aula, no el software.

## Sustentación en clase (Fase 2E)

Aquí se cierra el ciclo: la analítica deja de ser un panel para mirar y pasa a
**decidir a quién pedirle que explique su procedimiento**.

### Cómo funciona

1. Marca *Exigir sustentación en clase* en la configuración de la evaluación.
2. Los estudiantes presentan. Las entregas quedan **provisionales** y ellos ven
   «tu nota queda pendiente de la sustentación», **no el número**. Es el centro
   del diseño: si vieran la nota, sabrían si les conviene presentarse.
3. En *Sustentación* → **Ver a quién tocaría**. Entran todos los marcados por la
   analítica más un porcentaje sorteado del resto.
4. En clase, abre la ficha de cada uno: trae los ejercicios que **acertó** y que
   conviene pedirle en el tablero.
5. Registras el resultado y la nota se vuelve definitiva.

### Por qué el muestreo

Sustentar a 30 estudiantes a 3 minutos son **90 minutos: una clase entera**. Con
muestreo al 25 % son unas 8 sustentaciones, **24 minutos**. Eso sí cabe.

El efecto no viene de sustentar a todos, sino de que **nadie sepa de antemano si
le toca** — y de que los marcados entren siempre.

> **Díselo al grupo el primer día.** Un muestreo que nadie conoce no disuade a
> nadie; solo sorprende.

### Lo que hace que esto funcione aquí

La **parametrización** de la Fase 2B. El ejercicio de ese estudiante tiene *sus*
números —nadie más recibió `(-14) × (7)`— así que pedirle que lo reproduzca es
una verificación limpia. No hay banco que memorizar ni respuesta que pedirle a un
compañero la noche anterior.

### Las dos políticas

| Política | Regla | Cuándo |
|---|---|---|
| **Confirmación** *(recomendada)* | Confirma → la nota queda firme · Parcial → factor 0,7 · No confirma → 0 | Sustentación corta, 2–3 min |
| **Ponderada** | `0,2 × quiz + 0,8 × sustentación` | Cuando la sustentación sea evaluación en sí misma |

Con **confirmación la nota nunca sube** ([H-039](PLAN.md#h-039)): verificar
autoría confirma lo que ya obtuvo, no es una segunda oportunidad. Si quieres que
sume, esa es la política ponderada.

**«No se presentó» no pone cero.** Deja la nota en suspenso y decides tú: faltar
no es lo mismo que no sustentar, y puede haber un motivo.

### El sorteo es reproducible

No usa `Math.random()`. Si alguien pregunta «¿por qué a mí?», la lista se puede
rehacer meses después y sale idéntica ([H-038](PLAN.md#h-038)).

### Lo que TODAVÍA no está resuelto

> Los quices ya son confiables **frente a la manipulación del navegador** y
> frente a compartir respuestas. Lo que sigue abierto:
>
> - La analítica (Fase 2C) **prioriza a quién sustentar, no prueba fraude**. Ningún
>   indicador de los cuatro basta por sí solo para sancionar.
> - Safe Exam Browser (Fase 2D) **no está ensayado con un grupo real**. Pruébalo
>   con dos o tres estudiantes antes de exigirlo en un examen con nota.
> - **Tu banco de 60 preguntas todavía no está importado**
>   ([H-030](PLAN.md#h-030)). Está listo en `seeds/banco-trigonometria.json`;
>   falta crear el banco desde el panel e importarlo.
> - Un generador **no impide que una IA resuelva el ítem**. Su valor es eliminar
>   el copieteo entre compañeros y encarecer el uso de IA en tiempo. Contra la
>   IA, lo que funciona es tu esquema de aula con celulares recogidos.

### Datos personales

El proyecto maneja nombres y resultados de estudiantes, sujetos a la
**Ley 1581 de 2012** (Habeas Data). `data/` y `storage/` están excluidos de git.
Antes de desplegar en producción, revisar [PLAN.md §7.10](PLAN.md).

## Docker

```bash
cp .env.example .env.docker
npm run secrets                          # pega SESSION_SECRET y APP_SALT

docker compose --env-file .env.docker up -d --build
docker compose --env-file .env.docker run --rm app npm run seed:admin
```

Listo: `http://localhost:3000`. Las migraciones corren solas al arrancar.

### Lo que hay que saber

**Todo el estado vive en el volumen `quiz-datos`** (`/data`): la base y las fotos
de los procedimientos. Sobrevive a `docker compose down` y a reconstruir la
imagen — verificado destruyendo el contenedor y levantando otro. Lo que **sí**
lo borra es `docker compose down -v`.

**`TRUST_PROXY` según lo que tengas delante.** Es el ajuste que más duele si se
queda corto ([H-057](PLAN.md#h-057)):

| Montaje | Valor |
|---|---|
| Acceso directo al contenedor | `0` |
| Un proxy (nginx, Caddy, ngrok, Cloudflare Tunnel) | `1` |
| Cloudflare proxy → nginx → app | `2` |

**En producción la cookie es `Secure` siempre**, sin importar `COOKIE_SECURE`.
Sobre HTTP plano **nadie puede iniciar sesión** — es deliberado. Para probar en
local sin TLS, arranca con `NODE_ENV=development`.

**El puerto se publica solo en `127.0.0.1`.** Quien expone al mundo es el proxy
inverso, que es el que tiene el certificado. Si no vas a poner proxy, cambia a
`"3000:3000"` en `docker-compose.yml`.

### Operación

```bash
docker compose exec app npm run backup       # aparece en ./backups del anfitrión
docker compose logs -f app                   # registro en vivo (JSON)
docker compose ps                            # incluye el estado de salud
docker compose down && docker compose up -d --build   # actualizar
```

> **Antes de `docker build`, borra los archivos `._*`** que macOS deja en discos
> exFAT: rompen el build con un mensaje que no ayuda
> (`failed to xattr: operation not permitted`). `npm test` ya los limpia, o:
> `find . -name "._*" -not -path "./node_modules/*" -delete`

### Verificado, no supuesto

| | |
|---|---|
| Imagen | 352 MB · construye en 24 s |
| Memoria | 23 MB en reposo |
| Usuario | `node`, sin privilegios |
| PID 1 | tini — el apagado ordenado con SIGTERM funciona |
| Salud | `/healthz`, con `start_period` |
| Persistencia | Contenedor destruido y recreado: los datos siguen |
| Arquitectura | Construido y probado en ARM64 (igual que Oracle Cloud) |

## Despliegue

Lo que sigue es lo mínimo para ponerlo en un servidor real. Está ordenado por
lo que duele si falta.

### 1. La direccion publica: `APP_URL`

`APP_URL` es la direccion **completa** por la que entran los estudiantes, con el
prefijo incluido si la plataforma no vive en la raiz de un dominio:

```bash
APP_URL=https://quiz.usbcali.edu.co          # dominio propio
APP_URL=https://lidis.usbcali.edu.co/quiz    # colgada de una ruta
```

De ahi sale todo lo demas: las redirecciones, los enlaces del HTML, el `Path` de
la cookie de sesion y las direcciones que verifica Safe Exam Browser. **No hay
una variable aparte para el prefijo**: dos valores que deben coincidir acaban
algun dia no coincidiendo, y el sintoma —un login que redirige fuera de la
aplicacion— solo aparece en produccion.

#### Si va bajo un prefijo, el proxy debe pasar la ruta entera

La aplicacion espera recibir `/quiz/login`, no `/login`. En nginx eso significa
`proxy_pass` **sin barra final**:

```nginx
# Sin la barra final la ruta llega completa: /quiz/login -> /quiz/login.
# Con barra ("http://quiz-app:3000/") nginx la recorta a /login y la
# aplicacion responde 404 a todo.
location ^~ /quiz/ {
    proxy_pass http://quiz-app:3000;

    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    # Los procedimientos se suben como fotos; el limite debe ir por encima de
    # MAX_UPLOAD_MB o nginx corta la subida antes de que llegue a la aplicacion.
    client_max_body_size 12m;
}

# Sin esto, https://lidis.usbcali.edu.co/quiz (sin barra) no coincide con el
# bloque de arriba.
location = /quiz {
    return 301 /quiz/;
}
```

`/healthz` responde en la raiz del contenedor ademas de bajo el prefijo, para
que el `HEALTHCHECK` de Docker siga funcionando sin pasar por el proxy.

**Como comprobar que quedo bien**, en este orden:

```bash
curl -sI https://lidis.usbcali.edu.co/quiz/         # 302 -> /quiz/login
curl -s  https://lidis.usbcali.edu.co/quiz/login | grep 'href="/'
```

En la segunda salida **toda** ruta debe empezar por `/quiz/`. Si aparece
`href="/css/..."` sin prefijo, el navegador pedira esa hoja de estilo a la raiz
del dominio, donde contesta otra aplicacion: la pagina saldra sin estilos y sin
JavaScript.

### 2. HTTPS, y `TRUST_PROXY` bien puesto

La plataforma **no termina TLS**: va detrás de un proxy inverso (nginx, Caddy) que
sirve HTTPS. En producción la cookie de sesión se marca `Secure` automáticamente,
así que **sobre http:// nadie podrá iniciar sesión** — es deliberado.

El detalle que arruina un examen si se pasa por alto es este:

```bash
TRUST_PROXY=1      # ← número EXACTO de proxies delante
```

Con el valor por defecto (`0`) detrás de un proxy, `req.ip` es la dirección del
proxy **para todo el mundo**. El limitador de inicio de sesión permite 5 intentos
fallidos por IP: compartida, cinco fallos de cualquiera dejan **al grupo entero**
sin poder entrar 15 minutos. Ver [H-057](PLAN.md#h-057).

Ponerlo demasiado alto es el problema contrario: `X-Forwarded-For` se falsifica y
el límite desaparece.

**Cómo comprobar que quedó bien:** tras unos días, mirar que `audit_log.ip_hash`
no sea idéntico para todos. Si lo es, está mal.

### 3. Respaldo — antes del primer examen, no después

```bash
npm run backup                          # base + adjuntos + manifiesto
npm run backup:verify backups/<fecha>/app.db
```

Usa `VACUUM INTO`, así que funciona **con el servidor encendido**. Copiar
`app.db` con `cp` no sirve: en modo WAL parte de los datos recientes está en
`app.db-wal` y la copia sale incompleta — el peor tipo de respaldo, porque parece
correcto hasta el día que lo necesitas.

Automatízalo con cron y **saca las copias del servidor**:

```cron
0 2 * * * cd /ruta/plataforma && npm run backup >> /var/log/quiz-backup.log 2>&1
```

> Un respaldo que nunca se ha restaurado no es un respaldo. Haz la prueba de
> restauración una vez, en una carpeta aparte, antes de confiar en él.

### 4. Que el proceso vuelva solo

El servidor cierra de forma ordenada con SIGTERM/SIGINT, pero no se reinicia
solo. Un servicio de systemd basta:

```ini
[Service]
ExecStart=/usr/bin/node src/server.js
Restart=always
EnvironmentFile=/ruta/plataforma/.env
WorkingDirectory=/ruta/plataforma
```

Las migraciones corren solas al arrancar: no hay forma de servir peticiones con
un esquema desactualizado.

### 5. Antes del primer examen con nota

- [ ] `npm run secrets` → `SESSION_SECRET` y `APP_SALT` nuevos en el `.env`
- [ ] `npm run seed:admin` con una contraseña que no esté en ningún archivo
- [ ] HTTPS activo y `TRUST_PROXY` verificado
- [ ] `APP_URL` con el prefijo correcto y las rutas del HTML comprobadas
- [ ] Un respaldo hecho **y restaurado** en una carpeta de prueba
- [ ] `npm test` en verde en el servidor
- [ ] Ensayo con 3–5 estudiantes voluntarios, con el aula y la red reales
- [ ] `git check-ignore -v data storage backups` confirma que no salen del servidor
- [ ] Aviso de privacidad publicado (Ley 1581)
- [ ] Plan B escrito: qué hacer si el servidor cae a mitad de examen

### Lo que conviene vigilar

| Qué | Por qué | Cuándo actuar |
|---|---|---|
| Espacio en disco | Cada procedimiento pesa hasta 10 MB; 40 estudiantes × 3 páginas ≈ 1,2 GB por evaluación | Al 80 % de uso |
| `audit_log` | Crece con cada acción y no se purga | Si supera unos cientos de miles de filas |
| `storage/app.db` | Con SQLite, un solo archivo es el punto único de fallo | Es el motivo del respaldo diario |

### Lo que todavía no está

- **Linter** (`npm run lint`): prometido en el plan, no configurado.
- **Purga de datos** al cerrar el periodo. La declaración de integridad promete a
  los estudiantes que la telemetría «se conserva hasta el cierre del periodo
  académico», y hoy nada la borra. Prometer un plazo y no cumplirlo es
  precisamente lo que la Ley 1581 no permite.
- **Cuota de disco** por evaluación para los adjuntos.

## Sobre la supervisión de exámenes

Ningún navegador puede impedir al 100 % el cambio de pestaña, la captura de
pantalla ni el uso de un segundo dispositivo. La plataforma **eleva el costo y
deja evidencia**; no produce un examen inviolable.

La estrategia completa de integridad académica —ítems parametrizados, autoridad
del servidor, analítica de detección, Safe Exam Browser y sustentación en
clase— está en [EVALUACION_ANTITRAMPAS.md](EVALUACION_ANTITRAMPAS.md).
