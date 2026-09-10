"use strict";

/**
 * Traduce las senales tecnicas del examen a lo que pudo pasar de verdad.
 *
 * UNA SENAL, VARIAS CAUSAS
 *
 * El navegador no informa de intenciones, informa de estados. `visibility_hidden`
 * significa exactamente "esta pagina dejo de estar visible", y eso ocurre igual
 * si el estudiante abrio un chat que si se le apago la pantalla o le entro una
 * llamada. Presentar una sola causa —"cambio de pestana"— seria inventar
 * certeza donde no la hay, y sobre esa certeza inventada se toman decisiones de
 * nota.
 *
 * Por eso cada evento devuelve una LISTA de causas plausibles, ordenada de mas
 * a menos probable segun el contexto disponible (duracion, correlacion). La
 * docente decide; el sistema le da el abanico, no un veredicto.
 *
 * LA DURACION DESAMBIGUA
 *
 * Tres segundos fuera es una notificacion. Cinco minutos fuera es otra cosa. La
 * misma senal cambia de significado con el tiempo que duro, asi que la lista se
 * reordena en funcion de eso.
 */

const SEVERITY = { INFO: "info", WARNING: "warning", ALERT: "alert" };

/** Causas base por tipo de senal. */
const EVENTS = {
  window_blur: {
    label: "La ventana perdio el foco",
    severity: SEVERITY.WARNING,
    causes: [
      "Cambio a otra ventana o aplicacion",
      "Pantalla dividida: la pagina sigue visible pero el foco se fue al otro lado",
      "Apareció un dialogo del sistema (permiso, notificacion)",
      "Clic fuera de la ventana del navegador"
    ]
  },

  visibility_hidden: {
    label: "La pagina dejo de estar visible",
    severity: SEVERITY.WARNING,
    causes: [
      "Cambio de pestana",
      "Cambio a otra aplicacion",
      "Se apago la pantalla o el dispositivo entro en reposo",
      "Llamada entrante",
      "Bajo la cortina de notificaciones",
      "Minimizo el navegador"
    ]
  },

  visibility_visible: {
    label: "Volvio a la evaluacion",
    severity: SEVERITY.INFO,
    causes: ["Regreso a la pestana o desbloqueo el dispositivo"]
  },

  fullscreen_exit: {
    label: "Salio de pantalla completa",
    severity: SEVERITY.WARNING,
    causes: [
      "Pulso Escape o el gesto de salida",
      "Cambio de aplicacion: algunos navegadores salen solos",
      "El sistema mostro una ventana encima"
    ]
  },

  screen_share_started: {
    label: "Empezo a compartir pantalla",
    severity: SEVERITY.ALERT,
    causes: [
      "Videollamada compartiendo la pantalla",
      "Grabacion de pantalla",
      "Sesion de escritorio remoto"
    ]
  },

  screen_share_active: {
    label: "Sigue compartiendo pantalla",
    severity: SEVERITY.ALERT,
    causes: ["La transmision continua activa"]
  },

  viewport_shrink: {
    label: "La ventana se encogio",
    severity: SEVERITY.WARNING,
    causes: [
      "Posible pantalla dividida",
      "Redimensiono la ventana del navegador",
      "Aparecio el teclado (se descarta si habia un campo enfocado)"
    ]
  },

  viewport_restored: {
    label: "La ventana volvio a su tamano",
    severity: SEVERITY.INFO,
    causes: ["Cerro la pantalla dividida o restauro el tamano"]
  },

  split_screen_freeze: {
    label: "Pantalla dividida confirmada",
    severity: SEVERITY.ALERT,
    causes: [
      "Pantalla dividida sostenida mas de 4 segundos",
      "Ventana redimensionada a la mitad y mantenida asi"
    ]
  }
};

const UNKNOWN = {
  label: "Senal no reconocida",
  severity: SEVERITY.INFO,
  causes: ["Evento registrado sin interpretacion disponible"]
};

/**
 * Reordena las causas de una ausencia segun cuanto duro.
 *
 * Un parpadeo de dos segundos casi nunca es un cambio de aplicacion
 * deliberado; cinco minutos casi nunca es una notificacion.
 */
function byDuration(causes, durationMs) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return causes;
  const s = durationMs / 1000;

  if (s < 5) {
    return [
      "Notificacion o aviso momentaneo",
      "Gesto accidental",
      ...causes.filter((c) => !/notificac/i.test(c))
    ];
  }
  if (s > 120) {
    return [
      "Se apago la pantalla o el dispositivo entro en reposo",
      "Cambio prolongado a otra aplicacion",
      ...causes.filter((c) => !/reposo|prolongado/i.test(c))
    ];
  }
  return causes;
}

/** Segundos legibles: "3 s", "1 min 20 s". */
function humanDuration(durationMs) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return null;
  const total = Math.round(durationMs / 1000);
  if (total < 60) return `${total} s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}

/**
 * Interpreta una lista de eventos crudos.
 *
 * LA CORRELACION QUE MAS DICE
 *
 * En pantalla dividida el navegador pierde el FOCO pero la pagina sigue
 * VISIBLE: dispara `window_blur` y no dispara `visibility_hidden`. Un blur
 * huerfano —sin ocultacion en los segundos siguientes— es, por tanto, la firma
 * de que otra ventana se puso al lado, no encima.
 *
 * Es la unica pista que existia de la pantalla dividida antes de la deteccion
 * geometrica, y sigue sirviendo para los intentos ya registrados.
 *
 * @param {Array<{type,occurredAt,durationMs}>} events
 * @returns {Array} los mismos eventos con label, severity, causes y nota
 */
/**
 * Fecha de un evento a milisegundos.
 *
 * Conviven dos formatos: el de SQLite (`2026-09-07 13:45:09`, sin zona, que es
 * UTC) y el ISO que manda el cliente (`2026-09-07T13:45:09.734Z`, ya con zona).
 * Anadirle "Z" al segundo produce "...ZZ", que es NaN —y una fecha NaN rompe la
 * correlacion en silencio: nada coincide con nada y TODOS los blur acaban
 * marcados como pantalla dividida.
 */
function toMillis(value) {
  if (!value) return NaN;
  const raw = String(value);
  const iso = /[Zz]$|[+-]\d{2}:?\d{2}$/.test(raw)
    ? raw.replace(" ", "T")
    : `${raw.replace(" ", "T")}Z`;
  return Date.parse(iso);
}

function interpretEvents(events = []) {
  const times = events.map((e) => toMillis(e.occurredAt));

  return events.map((event, i) => {
    const base = EVENTS[event.type] || UNKNOWN;
    let causes = [...base.causes];
    let severity = base.severity;
    let note = null;

    if (event.type === "visibility_hidden" || event.type === "visibility_visible") {
      causes = byDuration(causes, event.durationMs);
    }

    // Blur sin ocultacion asociada: la pagina perdio el foco pero siguio
    // visible, que es la firma de la pantalla dividida.
    //
    // La ventana mira en AMBAS direcciones: el orden entre `blur` y
    // `visibilitychange` no esta garantizado y varia por plataforma. Mirando
    // solo hacia adelante, un `hidden` que llega 1 ms antes deja el blur
    // huerfano y lo marca como dividida cuando fue un cambio de app normal.
    if (event.type === "window_blur") {
      const t = times[i];
      const hidden = events.some(
        (o, j) =>
          o.type === "visibility_hidden" &&
          Number.isFinite(times[j]) &&
          Number.isFinite(t) &&
          Math.abs(times[j] - t) <= 3000
      );

      // Sin fechas utilizables no se puede afirmar nada: se deja como estaba.
      if (!hidden && Number.isFinite(t)) {
        causes = [
          "Posible pantalla dividida: perdio el foco pero la pagina siguio visible",
          ...causes.filter((c) => !/dividida/i.test(c))
        ];
        severity = SEVERITY.ALERT;
        note = "No hubo ocultacion asociada: la pagina no se fue a segundo plano.";
      }
    }

    return {
      ...event,
      label: base.label,
      severity,
      causes,
      duration: humanDuration(event.durationMs),
      note
    };
  });
}

/** Resumen por tipo, para la cabecera del panel. */
function summarize(interpreted = []) {
  const counts = new Map();
  for (const e of interpreted) {
    const key = e.label;
    const prev = counts.get(key) || { label: key, severity: e.severity, count: 0 };
    prev.count += 1;
    if (e.severity === SEVERITY.ALERT) prev.severity = SEVERITY.ALERT;
    counts.set(key, prev);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}

module.exports = { interpretEvents, summarize, toMillis, EVENTS, SEVERITY };
