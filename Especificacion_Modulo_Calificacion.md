# Especificación — Módulo de Calificación de Exámenes (Herramienta de Evaluaciones Online)

> Documento de referencia para replicar en la herramienta el proceso de calificación usado en el Quiz de Cálculo Diferencial (límites): numeración automática de exámenes, rúbrica con énfasis en el procedimiento, anotaciones para el estudiante y consolidado en el monitoreo.

## 1. Objetivo y alcance

Replicar el proceso que ya se validó manualmente:

- Captura de exámenes fotografiados con **numeración automática** (`1_a`, `1_b`, `2_a`, `2_b`, `2_c`...).
- Botón **"Nuevo examen"** siempre visible.
- Calificación por problema con **más peso al procedimiento** (rúbrica 1.5 procedimiento + 1.0 resultado por problema).
- **Anotaciones y justificación de la nota** para cada estudiante.
- **Consolidado** visible en el monitoreo de la evaluación.

La herramienta NO es un evaluador automático: la calificación la decide la profesora. La herramienta organiza, numera, registra y comunica.

## 2. Flujo general (3 etapas)

1. **Captura**: la profesora sube las fotos de los exámenes → la herramienta las numera automáticamente.
2. **Revisión y calificación**: la profesora revisa cada examen, le asigna el nombre del estudiante y califica con la rúbrica + anotaciones.
3. **Publicación**: cada estudiante ve su nota con la justificación en su sesión; la profesora ve el consolidado en el monitoreo.

## 3. Numeración automática de exámenes

### 3.1 Regla de nombres

- Formato: `{número_de_examen}_{letra_de_página}`
- Ejemplos: `1_a`, `1_b` (primer examen, 2 hojas), `2_a`, `2_b`, `2_c` (segundo examen, 3 hojas), `3_a`...
- Las páginas del mismo examen reciben letras consecutivas (`a`, `b`, `c`...) según el orden final de las hojas.
- Al subir varias fotos a la vez, todas pertenecen al examen actual y se ordenan según el orden de carga (reordenable después — ver §8.1).

### 3.2 Botón "Nuevo examen"

- **Siempre visible**: botón fijo/flotante (p. ej. abajo a la derecha) en todas las pantallas del módulo, no solo en la de captura.
- Al pulsarlo: cierra el examen actual y abre el siguiente número (`1` → `2` → `3`...).
- Comportamientos a implementar:
  - Si el examen actual **no tiene páginas aún** → avisar: "El examen N no tiene páginas. ¿Pasar igualmente al examen N+1?" (Sí / No).
  - Si el examen actual **sí tiene páginas** → cerrarlo y mostrar "Examen N+1 listo para cargar páginas".
- La numeración **nunca se reutiliza**: si se elimina un examen, el número queda con hueco. Renumerar todo es más peligroso (confunde calificaciones ya hechas).

### 3.3 Asignación del nombre tras la revisión

- Los archivos conservan su nombre técnico (`N_a.jpg`). El nombre del estudiante es un **dato del examen**, no parte del nombre del archivo (evita problemas con tildes, espacios y caracteres especiales).
- Flujo esperado: la profesora revisa el examen, identifica al estudiante y le asigna el nombre. La herramienta debe permitir editarlo en cualquier momento y dejar el nombre vacío mientras no se haya identificado.

### 3.4 Ojo con la doble numeración

- Si los estudiantes aún escriben un número a mano en la hoja, ese número puede **no coincidir** con el de la herramienta. La numeración de la herramienta es la fuente de verdad.
- Recomendación: indicar a los estudiantes que **ya no numeren a mano** (la herramienta lo hace), o dejar un campo opcional "número escrito en la hoja" para cruzar información.

## 4. Rúbrica de calificación

### 4.1 Puntajes

Cada problema vale **2.5 puntos**:

- **Procedimiento: 1.5** → planteamiento 0.5 + simplificación 0.5 + evaluación del límite 0.5
- **Resultado: 1.0**
- **Nota final = P1 + P2 sobre 5.0**

### 4.2 Puntaje del resultado (1.0)

| Puntaje | Cuándo |
|---|---|
| 1.0 | Respuesta correcta **y coherente** con el procedimiento |
| 0.5 | La respuesta está implícita en un procedimiento correcto, pero no se escribió / salto leve |
| 0.25 | Expresión dejada lista para evaluar, sin respuesta |
| 0.0 | Respuesta incorrecta o ausente |

### 4.3 Criterio de coherencia (detección de copia)

Si el procedimiento está incompleto, se saltan pasos o hay pasos incoherentes que aun así "llegan" a la respuesta correcta → se descuenta **en procedimiento y en resultado**. La respuesta sin desarrollo no recibe el puntaje de resultado.

Señales que la herramienta debe permitir **marcar** en cada problema:

- Respuesta correcta escrita junto al enunciado, sin desarrollo.
- Salto directo a la respuesta (ej. `= 1·2 = 2` sin pasos intermedios).
- Procedimiento que no conecta con la respuesta final.
- Pasos idénticos o marcas repetidas entre exámenes (misma firma, misma nota al margen).
- Conclusiones incorrectas con desarrollo parcial (ej. concluir "no existe" en un límite que existe).

> Importante: la herramienta **sugiere o permite marcar** estas señales, pero la decisión de penalizar es siempre de la profesora.

### 4.4 Errores menores (penalización leve)

Cuando el estudiante se equivoca en **un signo**, escribe **un número mal** o **olvida un elemento** (p. ej. no escribe el `= 0` final), pero su procedimiento es **congruente** y demuestra que sabe lo que hace:

- Penalización **leve** (típicamente 0.25, no más).
- **Anotación obligatoria** al estudiante para que lo tenga en cuenta.
- Prima el proceso en general.

### 4.5 Anotaciones (obligatorias al descontar)

Toda deducción debe llevar su anotación. La herramienta ofrece **chips reutilizables** + texto libre:

- "Anotación: escribe siempre el resultado final (= 0)."
- "Anotación: cuidado con los signos al transcribir."
- "Anotación: al cancelar, elimina por completo el factor común."
- "Anotación: organiza la evaluación y escribe = 2 con claridad."
- "Anotación: completa la evaluación y escribe el resultado."

Las justificaciones se redactan en **segunda persona (tú)** para que el estudiante entienda qué se revisó de su procedimiento.

## 5. Vista del estudiante (en su sesión)

Cada estudiante ve **solo su examen**:

- Número del examen y su nombre.
- Puntaje por problema y nota final.
- **"Errores y justificación de la nota"**: las anotaciones de la profesora, dejando claro que se revisó el procedimiento y que esa es la nota obtenida.
- La rúbrica, para que entienda cómo se calificó.

## 6. Monitoreo de la evaluación (consolidado para la profesora)

Tabla consolidada con estas columnas (las validadas en el proceso manual):

| Examen N° | Nombre | Problema 1 (2.5) | Problema 2 (2.5) | Nota Final (5.0) | Errores y justificación de la nota |

Extras:

- Fila final: **Promedio del curso**.
- Orden y filtros: por nota, por nombre, por estado ("sin calificar", "calificado", "publicado").
- **Banderas de copia** visibles en la tabla (para el seguimiento de la profesora, no del estudiante).
- **Exportar a Excel** con las mismas columnas + hoja de rúbrica (estructura ya probada con openpyxl).

## 7. Modelo de datos (referencia)

```jsonc
{
  "examen": {
    "numero": 1,                       // 1, 2, 3... (nunca se reutiliza)
    "nombre_estudiante": null,         // se asigna tras la revisión
    "estado": "pendiente",             // pendiente | calificado | publicado
    "paginas": ["1_a.jpg", "1_b.jpg"], // orden = letras
    "problemas": [
      {
        "id": 1,
        "procedimiento": 1.5,          // máx 1.5 (0.5+0.5+0.5)
        "resultado": 1.0,              // máx 1.0
        "nota": 2.5,                   // procedimiento + resultado
        "anotaciones": ["Anotación: escribe siempre el resultado final (= 0)."],
        "banderas": []                 // ej. "salto_de_pasos", "respuesta_sin_procedimiento", "error_menor"
      }
      // problema 2 igual
    ],
    "nota_final": 5.0                  // suma de problemas
  }
}
```

La configuración del quiz (número de problemas, puntaje de cada uno, componentes del procedimiento) debe ser **por evaluación**, para que el módulo sirva también para otros quizzes y no solo para este de límites.

## 8. Casos borde (implementar desde el inicio)

1. **Fotos subidas en desorden** → permitir reordenar las páginas arrastrándolas; las letras (`a`, `b`, `c`) siguen al orden final.
2. **Un lote subido con 2 exámenes mezclados** → acción "dividir aquí en nuevo examen" para partir el lote en el punto correcto.
3. **Página subida al examen equivocado** → acción "mover página a otro examen".
4. **Examen eliminado por error** → el número queda sin usar; no se renumeran los demás.
5. **Misma foto subida dos veces** → avisar por comparación del archivo (hash) y preguntar si se elimina el duplicado.
6. **Exámenes con distinta cantidad de páginas** (1, 2 o 3 hojas) → soportado por diseño.
7. **Estudiante vuelve a enviar el examen** (fotos corregidas) → permitir reemplazar páginas conservando la calificación o marcando el examen para recalificar.

## 9. UX de las pantallas principales

- **Captura**: zona para arrastrar fotos o tomarlas desde el celular; contador visible "Examen 3 · páginas: a, b"; botón flotante **"Nuevo examen"** siempre visible.
- **Revisión y calificación**: lista de exámenes con miniaturas y estado; panel de calificación con la **imagen a la izquierda** y el **formulario a la derecha**:
  - Procedimiento: 3 casillas (planteamiento / simplificación / evaluación) de 0.5 cada una, con posibilidad de medio punto parcial.
  - Resultado: botones 0 / 0.25 / 0.5 / 1.0 con sus descripciones.
  - Chips de anotación + campo de texto libre.
  - Banderas de coherencia/copia.
  - Campo "nombre del estudiante".
- **Monitoreo**: tabla consolidada + promedio + exportar Excel.

## 10. Lectura de fotos con IA (OCR) — recomendación

En el proceso manual, el OCR de matemáticas manuscritas resultó **poco confiable** (confunde signos, orden y símbolos). Si se integra IA de visión:

- Usarla **solo como asistente/borrador**: transcribe y sugiere, pero la foto sigue siendo la fuente de verdad.
- La profesora **confirma o corrige** cada lectura antes de calificar.
- Empezar el MVP **sin OCR** y agregarlo después como mejora opcional.

## 11. Roadmap sugerido

- **MVP**: captura con numeración automática (`N_a`, `N_b`...) + botón "Nuevo examen" + calificación manual con la rúbrica y anotaciones + consolidado con promedio y exportación a Excel.
- **v1.1**: vista del estudiante con su nota y justificación en su sesión.
- **v2**: asistente OCR opcional, detección de similitud entre exámenes (apoyo a la revisión de copia) y analíticas (distribución de notas, promedio por problema).

## 12. Checklist de aceptación

- [ ] Subir fotos → se nombran `1_a`, `1_b`... automáticamente según el examen y el orden de páginas.
- [ ] El botón "Nuevo examen" es siempre visible y al pulsarlo pasa a `2_a`, `3_a`... sucesivamente.
- [ ] Se pueden reordenar, dividir y mover páginas entre exámenes.
- [ ] Calificar cada problema con procedimiento (máx 1.5) + resultado (máx 1.0) y nota final sobre 5.0.
- [ ] Toda deducción lleva anotación visible para el estudiante.
- [ ] Errores menores (signo, número, elemento olvidado) con procedimiento congruente → penalización leve + anotación.
- [ ] Se pueden marcar banderas de coherencia/copia y se ven en el monitoreo.
- [ ] Asignar el nombre del estudiante tras la revisión (sin renombrar los archivos).
- [ ] El estudiante ve su nota + justificación; la profesora ve el consolidado con promedio y puede exportar a Excel.
