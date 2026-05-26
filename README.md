# Quiz Interactivo - Matematicas Fundamentales (USB Cali)

Aplicacion web para evaluaciones con:

- Preguntas en orden aleatorio por estudiante.
- Registro de cambios de pestana/ventana/pantalla completa.
- Almacenamiento de nombre, aciertos y nota final.
- Formula de nota: `(correctas * 5) / total`.
- Panel docente para consultar y descargar resultados.

## Requisitos

- Node.js 18+.

## Ejecutar

```bash
npm install
npm start
```

Abrir en navegador:

- Quiz estudiantes: `http://localhost:3000`
- Panel docente: `http://localhost:3000/admin`

## Importante sobre supervision

Ningun navegador permite bloquear al 100% el cambio de pestana/ventana por razones de seguridad del usuario. Esta aplicacion implementa:

- Deteccion de `visibilitychange`.
- Deteccion de perdida de foco (`blur`).
- Deteccion de salida de pantalla completa.
- Registro de eventos y cierre automatico del intento al superar un limite configurable.

Puedes ajustar el limite en `public/app.js` modificando `MAX_FOCUS_VIOLATIONS`.
