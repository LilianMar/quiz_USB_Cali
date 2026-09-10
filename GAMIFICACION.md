# Diseño de gamificación — Quiz USB Cali

**Fecha:** 7 de septiembre de 2026
**Alcance:** Fase 6 del plan de arquitectura ([ARQUITECTURA_V2.md](ARQUITECTURA_V2.md))
**Estado:** propuesta para revisión

---

## 1. Tres principios, y de dónde sale todo lo demás

### 1.1 Premia la capacidad, no el estatus

**Es la distinción más importante de este documento**, y la que ya intuiste al
pedir comodines.

Un punto de nota **se acumula y separa**: quien lo gana se aleja de quien no, y el
que va último ve la distancia crecer sin poder alcanzarla. Un comodín **se gasta y
acerca**: solo sirve cuando estás en aprietos, desaparece al usarlo, y no deja
ninguna ventaja permanente.

Además, un comodín crea una decisión —*¿lo uso en esta pregunta o me lo guardo
para una más difícil?*— y esa decisión es lo único de todo el sistema que se
parece de verdad a un juego. El resto son marcadores.

> **Regla práctica:** cuando dudes entre dar puntos o dar una herramienta, da la
> herramienta.

### 1.2 Premia la trayectoria, no solo el nivel

Este es el error que hunde la mayoría de sistemas gamificados en educación, y es
silencioso: **si todas las recompensas van a quien ya iba primero, el tercio de
abajo se desengancha más de lo que estaba.**

Piénsalo desde el estudiante que va en 2,8. El podio no lo va a alcanzar. El
pelotón 1 de velocidad tampoco. La insignia de nota perfecta, menos. Cada semana
el sistema le confirma que el juego no es para él — y la gamificación termina
haciendo daño justo a quien más necesitaba engancharse.

La corrección no es bajar el listón: es **añadir una categoría de insignias que
premie el movimiento**. Subir de 2,8 a 3,6 es un logro mayor que mantenerse en
4,8, y un sistema honesto debería poder decirlo.

### 1.3 Lo que se premia, se hace

Cada mecánica enseña un comportamiento. No es metáfora: es literal.

| Si premias… | Enseñas… |
|---|---|
| Velocidad | A terminar rápido |
| Nota más alta | A competir |
| Ayudar a otros | A explicar |
| Pedir ayuda | A no esconder que no entiendes |
| Constancia | A no abandonar |

Ninguna es mala. Pero **la mezcla define la cultura del salón**, así que conviene
elegirla a propósito. Tu sistema actual premia velocidad con puntos de nota — eso
va a producir estudiantes que corren. Si además quieres estudiantes que expliquen,
la recompensa por ayudar tiene que ser visible y valiosa, aunque no sea en notas.

---

## 2. Las cuatro monedas, y para qué sirve cada una

El error más común es tener una sola moneda para todo. Con cuatro, cada una hace
un trabajo y ninguna se desvirtúa.

| Moneda | Se gana por | Sirve para | ¿Toca la nota? |
|---|---|---|---|
| **XP** | Todo | Nivel, progreso visible | No |
| **Puntos** | Solo velocidad (pelotón 1 y 2) | Décimas en la nota | **Sí** |
| **Comodines** | Rachas de aciertos | Gastar en preguntas | No |
| **Insignias** | Hitos concretos | Reconocimiento | No |

**Solo una toca la nota**, y es la más acotada de las cuatro (0,30 por
evaluación). Eso es deliberado: si las cuatro pagaran en notas, la calificación
dejaría de medir lo que sabe el estudiante y pasaría a medir cuánto jugó.

---

## 3. Comodines

### 3.1 Cómo se ganan

**Cuatro respuestas correctas seguidas → 1 comodín.** La racha se reinicia al
fallar.

Mostrar la racha en pantalla mientras se responde (`🔥 3 seguidas`) es, por sí
solo, una de las mecánicas más motivantes del sistema — y no cuesta nada. La
tensión de no querer romper una racha de 3 es real.

Tope: **2 comodines por evaluación**, para que una racha larga no convierta la
segunda mitad del examen en otra cosa.

### 3.2 El problema que hay que resolver antes de elegir cuáles

**Un comodín que ayuda a responder corrompe la medición.**

Si Ana usa un 50/50 y Beto no, sus dos 4,0 no significan lo mismo. La nota deja de
ser comparable, y con ella el promedio del curso, el podio y la definitiva.

No es un argumento para no tener comodines: es un argumento para **separarlos en
dos clases.**

### 3.3 Comodines neutrales — no cambian lo que se mide

Se pueden usar en cualquier evaluación calificada.

| Comodín | Efecto | Por qué es neutral |
|---|---|---|
| **Vida extra** | Recupera un corazón perdido | Toca el presupuesto antitrampas, no el conocimiento |
| **Tiempo extra** | +2 minutos | Cambia el ritmo, no la dificultad |

**Vida extra** es el más interesante de los dos, porque conecta con un sistema que
ya existe: los cinco corazones. Ganártelo respondiendo cuatro seguidas dice
«demostraste concentración, tienes una tolerancia más». Límite: **una sola vida
recuperada por intento**, y queda registrada para que la veas en el monitor.

### 3.4 Comodines de contenido — sí cambian lo que se mide

Solo en **práctica**, o en evaluaciones que marques explícitamente como
formativas (peso 0 o muy bajo).

| Comodín | Efecto |
|---|---|
| **Descarte** | Elimina dos opciones incorrectas |
| **Pista** | Muestra el primer paso de la explicación |
| **Segunda oportunidad** | Reintentar una pregunta fallada |

Aquí es donde los comodines brillan de verdad, porque **en práctica no hay nada
que corromper**: el objetivo es que el estudiante aprenda, y una pista en el
momento justo enseña más que un fallo sin explicación.

### 3.5 La configuración

Cada evaluación decide qué comodines admite. Por defecto:

- **Evaluación calificada** → solo neutrales
- **Práctica** → todos
- **Diagnóstico** → ninguno (se busca una foto sin ayudas del punto de partida)

---

## 4. Insignias

### 4.1 Cómo está armado el catálogo

Cinco categorías, y **cada una alcanzable por un tipo distinto de estudiante**. Si
todas premiaran rendimiento, serían la misma insignia con cinco nombres.

### A · Dominio — para quien va bien

| Insignia | Se gana por |
|---|---|
| 🏆 **Doble corona** | Nota más alta del curso en **dos evaluaciones seguidas** |
| 🎯 **Tema dominado** | ≥90 % en un tema, con 10+ preguntas respondidas |
| 💎 **Sin fallos** | Una evaluación perfecta |
| ⚡ **Relámpago** | Pelotón 1 en tres evaluaciones |

### B · Progreso — para quien va mejorando

**Es la categoría que sostiene al tercio de abajo, y la que no puede faltar.**

| Insignia | Se gana por |
|---|---|
| 📈 **Remontada** | Subir 1,0 o más respecto a tu evaluación anterior |
| 🧗 **De menos a más** | Mejorar en tres evaluaciones consecutivas |
| 🎓 **Superaste tu marca** | Tu mejor nota personal del semestre |

Fíjate en que **ninguna se compara con los demás**: todas se comparan contigo
mismo. Un estudiante en 2,8 puede ganar las tres; uno en 4,9 no puede ganar
ninguna, porque ya no tiene de dónde subir. Esa asimetría es intencional y
compensa la de las demás categorías.

### C · Comunidad — para quien conecta

| Insignia | Se gana por |
|---|---|
| 🤝 **Mentor** | 10 ayudas confirmadas como quien ayuda |
| 🌟 **Mentor de oro** | 25 ayudas confirmadas |
| 🕸️ **Red** | Ayudaste a **8 compañeros distintos** |
| 🙋 **Preguntar es de valientes** | 5 ayudas pedidas y confirmadas |

Dos observaciones sobre esta categoría:

**«Red» exige compañeros distintos, y eso no es decorativo:** es una quinta
barrera contra el farmeo de ayudas. Un par que solo transacciona entre sí nunca la
consigue, por muchas ayudas que se inventen.

**«Preguntar es de valientes» es la insignia más importante del catálogo.** Pedir
ayuda tiene un costo social —admitir en público que no entendiste— y ese costo es
la razón principal por la que los estudiantes no piden. Convertirlo en un logro
visible invierte el signo del gesto. Vale la pena que el nombre sea explícito.

### D · Constancia — para quien no falla

| Insignia | Se gana por |
|---|---|
| 🔥 **Racha de 7** | Siete días seguidos con actividad |
| 🔥 **Racha de 30** | Treinta días seguidos |
| 📅 **Puntual** | Todas las evaluaciones del corte presentadas a tiempo |
| ✅ **Asistencia perfecta** | Un corte completo sin faltas (ver §6) |

### E · Práctica — para quien se prepara

| Insignia | Se gana por |
|---|---|
| 🏋️ **Practicante** | 100 preguntas de práctica |
| 🌡️ **Calentamiento** | Practicaste el tema antes de la evaluación |
| 🧠 **Insistente** | Volviste a un tema que fallaste, y lo aprobaste |

**«Insistente» es la que mejor representa lo que quieres que hagan:** fallar,
volver, y corregir. Es exactamente el comportamiento que produce aprendizaje, y
casi ningún sistema lo premia porque es más difícil de detectar que una nota alta.

### 4.2 Niveles bronce / plata / oro

Las repetibles llevan tres niveles, para que sigan vivas todo el semestre:

| Insignia | Bronce | Plata | Oro |
|---|---|---|---|
| Mentor | 10 | 25 | 50 |
| Practicante | 100 | 300 | 600 |
| Tema dominado | 1 tema | 3 temas | 6 temas |

### 4.3 Criterios visibles

**Cada insignia muestra su criterio y cuánto te falta**, siempre. Una insignia
cuyo requisito es secreto no motiva a nadie: solo sorprende. «Te faltan 3 ayudas
para Mentor» es una instrucción; «🤝 Mentor» a secas es un adorno.

---

## 5. Qué no hacer

- **No pongas puntos de nota en las insignias.** En el momento en que la insignia
  vale décimas, deja de ser reconocimiento y pasa a ser una tarea más. Y las de
  Comunidad se vuelven farmeables con incentivo real.
- **No hagas público el ranking completo.** Los tres primeros con consentimiento
  es una cosa; una tabla con los 30 puestos le dice a quince personas que van en la
  mitad de abajo, cada semana.
- **No premies solo el resultado.** Sin la categoría Progreso, el sistema le habla
  únicamente a quien ya iba bien.
- **No añadas mecánicas a mitad de corte.** Cambiar las reglas cuando alguien ya
  lleva ventaja se percibe como injusto aunque el cambio sea a mejor.
- **No prometas nada que no puedas sostener.** Una insignia retirada duele más que
  una que nunca existió.

---

## 6. Asistencia

Módulo aparte de la gamificación, aunque conecte con ella por una insignia.

### 6.1 Modelo de datos

```sql
CREATE TABLE class_sessions (
  id         BIGSERIAL PRIMARY KEY,
  course_id  BIGINT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  group_id   BIGINT REFERENCES course_groups(id) ON DELETE CASCADE,
  held_on    DATE   NOT NULL,
  topic      TEXT,                       -- opcional: qué se vio ese día
  term_part  TEXT,                       -- corte 1 | 2 | 3
  created_by BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (course_id, group_id, held_on)  -- una sola lista por clase y día
);

CREATE TABLE attendance (
  id         BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT   NOT NULL CHECK (status IN ('present','absent','late','excused')),
  note       TEXT,                       -- «llegó 20 min tarde», «incapacidad»
  marked_by  BIGINT NOT NULL REFERENCES users(id),
  marked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, student_id)
);
```

### 6.2 Cuatro estados, no dos

Pediste chulo y equis. **Recomiendo cuatro**, y la razón es práctica:

| Estado | Símbolo | Por qué existe |
|---|---|---|
| Presente | ✓ | |
| Ausente | ✗ | |
| **Tarde** | ⏱ | Llegó, pero no a tiempo. Ni ✓ ni ✗ lo dicen. |
| **Excusa** | ⊙ | Incapacidad, calamidad. **No cuenta como falla** en el consolidado. |

**Con solo dos estados, las excepciones se salen del sistema.** La incapacidad
médica acaba anotada en un cuaderno o en un correo, el consolidado de fin de corte
sale mal, y hay que corregirlo a mano recordando quién tenía excusa — que es
exactamente el trabajo que el módulo venía a evitar.

Los cuatro estados caben en el mismo gesto: un toque sobre el nombre cicla
✓ → ✗ → ⏱ → ⊙.

### 6.3 Llamar a lista, rápido

**Todos empiezan en ✓ y solo marcas las excepciones.**

En un salón de 30, lo normal es que falten dos o tres. Marcar 30 asistencias una
por una para registrar 3 faltas son 27 toques desperdiciados y medio minuto de
clase. Empezar con todos presentes convierte el pase de lista en tres toques.

La pantalla muestra:

- Fecha y grupo, con la fecha de hoy ya puesta.
- La lista con foto o inicial, ordenada por apellido.
- Contador vivo: **«27 presentes · 2 ausentes · 1 tarde»**.
- Un botón para guardar, y aviso si sales sin guardar.

Editable después: se registra quién cambió qué y cuándo, porque una asistencia
corregida tres semanas más tarde necesita poder explicarse.

### 6.4 Consolidado del corte

Por estudiante y por corte:

| Estudiante | Clases | ✓ | ✗ | ⏱ | ⊙ | % asistencia |
|---|---|---|---|---|---|---|
| … | 16 | 14 | 1 | 1 | 0 | 87,5 % |

- `% asistencia = (presentes + tardes + excusas) / clases`
- Las excusas **no penalizan**; las tardanzas cuentan como asistencia pero se
  muestran aparte, porque son información distinta.
- Umbral de alerta configurable por curso (por defecto 80 %), que resalta a quien
  está por debajo mientras todavía se puede hacer algo.
- Exportable a CSV con las mismas columnas.

### 6.5 Conexión con la gamificación

Una sola, y deliberadamente moderada: la insignia **✅ Asistencia perfecta** por un
corte completo sin faltas.

**No recomiendo dar XP por sesión asistida.** Asistir depende de cosas que el
estudiante no siempre controla —trabajo, transporte, salud, cuidado de familiares—
y convertir la asistencia en moneda castiga circunstancias en lugar de conducta. La
insignia reconoce el logro sin penalizar a quien no puede.

---

## 7. Orden de implementación

Dentro de la fase 6, en este orden y por esta razón:

| # | Qué | Por qué en este puesto |
|---|---|---|
| 1 | Asientos de XP, nivel, racha real | Todo lo demás cuelga de aquí |
| 2 | Racha visible en pantalla (`🔥 3 seguidas`) | Lo más motivante por lo que menos cuesta |
| 3 | Comodines neutrales | Cierra el bucle de la racha |
| 4 | Insignias de Dominio y Progreso | Progreso **junto a** Dominio, nunca después |
| 5 | Ayudas + insignias de Comunidad | Necesita las ayudas construidas |
| 6 | Comodines de contenido | Necesitan el modo práctica |
| 7 | Podio con consentimiento | El más prescindible de la lista |

**El punto 4 no se parte.** Si las de Dominio entran solas «y las de Progreso
después», durante ese intervalo el sistema le está diciendo al tercio de abajo que
no hay nada para ellos — y esa primera impresión no se corrige con un despliegue
posterior.

La asistencia (§6) no depende de nada de esto y puede ir antes, con la fase 5.

---

## 8. Lo que falta decidir

1. **¿Vida extra como comodín?** Recupera un corazón del presupuesto antitrampas.
   Coherente —premia concentración demostrada— pero afloja una defensa. Mi
   recomendación: sí, con tope de una por intento y registrada en el monitor.
2. **¿Comodines de contenido en evaluaciones formativas?** O solo en práctica.
3. **Nombres de las insignias.** Los de aquí son propuestas; los que funcionan son
   los que reconocen tus estudiantes. «Preguntar es de valientes» vale más que
   «Colaborador nivel 1».
4. **Umbral de asistencia** para la alerta. Por defecto 80 %.
