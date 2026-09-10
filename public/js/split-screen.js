/**
 * Deteccion de pantalla dividida y redimensionado del viewport.
 *
 * ESTE MODULO NO ESTA CONECTADO A NADA, Y ES DELIBERADO.
 *
 * Se escribio y se probo aqui, pero la decision fue que la congelacion del
 * intento entre en la v2 y no en esta version: el bloqueo con liberacion por el
 * docente necesita estado en el servidor, reloj en pausa y aviso en el monitor,
 * y eso no se toca en un motor de examenes con clases en curso.
 *
 * Nadie lo importa, asi que no altera el comportamiento actual. Es la
 * implementacion de referencia que la v2 porta tal cual: no depende del DOM del
 * quiz, solo de `window`. Ver ARQUITECTURA_V2.md §2.5.4.
 *
 * POR QUE NO BASTA CON LAS SENALES ACTUALES
 *
 * `window_blur`, `visibility_hidden` y `fullscreen_exit` detectan lo mismo: que
 * el navegador perdio el foco. En la pantalla dividida de Android eso no ocurre
 * —las dos apps estan visibles a la vez y el navegador conserva el foco— asi que
 * el estudiante puede leer un chat al lado sin disparar ninguna.
 *
 * La senal correcta no es el foco, es la GEOMETRIA: al dividir, la ventana pasa
 * a ocupar aproximadamente la mitad.
 *
 * POR QUE AREA Y NO ALTO
 *
 * Se compara el AREA (ancho x alto) contra la linea base, no el alto suelto. Al
 * rotar el dispositivo, ancho y alto se intercambian y el area apenas cambia;
 * comparando solo el alto, cada rotacion seria una infraccion.
 *
 * POR QUE NO ResizeObserver
 *
 * `ResizeObserver` observa ELEMENTOS. Sobre `documentElement` funciona, pero no
 * aporta nada que `window.resize` no de ya, y deja fuera el dato que de verdad
 * hace falta: `visualViewport`, que es lo unico que distingue el teclado del
 * movil de una division real (ver mas abajo).
 *
 * EL TECLADO ES EL FALSO POSITIVO GRAVE
 *
 * En Android el teclado puede encoger el viewport hasta un 40 %, que es el mismo
 * orden que una division. Las preguntas `numeric` abren teclado, asi que sin
 * proteccion cada respuesta numerica costaria una vida.
 *
 * Se ataca por dos lados:
 *
 *   1. En la vista, declarar `interactive-widget=resizes-visual` en el meta
 *      viewport. Con eso el teclado encoge SOLO el viewport visual y deja
 *      `window.innerHeight` quieto, que es el que aqui se mide:
 *
 *        <meta name="viewport"
 *              content="width=device-width, initial-scale=1.0,
 *                       interactive-widget=resizes-visual" />
 *
 *   2. Aqui, ignorar cualquier cambio mientras un campo tiene el foco, por si el
 *      navegador no respeta lo anterior.
 *
 * LA ESPERA ANTES DE CONFIRMAR
 *
 * No se confirma al instante. Un viewport que se encoge y vuelve en 300 ms era
 * el teclado o la barra de direcciones; uno que sigue encogido cuatro segundos
 * despues es una decision. La espera es una VENTANA DE CONFIRMACION, y es lo que
 * vuelve la deteccion defendible ante un reclamo de nota.
 */

const DEFAULTS = {
  /** Fraccion del area base por debajo de la cual se sospecha. 0.75 = perdio 25 %. */
  threshold: 0.75,
  /** Cuanto debe sostenerse la reduccion para confirmarla. */
  delayMs: 4000,
  /** Cambios por debajo de esto son ruido (barra de direcciones). */
  noiseRatio: 0.9
};

/**
 * @param {object} opts
 * @param {(evidence: object) => void} opts.onConfirmed  Reduccion sostenida: congelar.
 * @param {(evidence: object) => void} [opts.onShrink]   Aviso inmediato, antes de confirmar.
 * @param {(evidence: object) => void} [opts.onRestored] Volvio al tamano normal a tiempo.
 */
export function createSplitScreenDetector(opts = {}) {
  const { threshold, delayMs, noiseRatio } = { ...DEFAULTS, ...opts };
  const { onConfirmed, onShrink, onRestored } = opts;

  let baseline = null;
  let pendingTimer = null;
  let shrunkAt = 0;
  let active = false;

  const area = () => window.innerWidth * window.innerHeight;

  /** Un campo de texto con el foco significa teclado abierto: no medimos. */
  function isTyping() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
  }

  function snapshot(ratio) {
    return {
      ratio: Number(ratio.toFixed(3)),
      width: window.innerWidth,
      height: window.innerHeight,
      baselineWidth: baseline?.width ?? null,
      baselineHeight: baseline?.height ?? null,
      screenWidth: screen.width,
      screenHeight: screen.height,
      // Si el viewport visual es mucho menor que el de maquetacion, hay un
      // teclado u otro widget encima: queda registrado para poder descartarlo.
      visualHeight: window.visualViewport ? Math.round(window.visualViewport.height) : null,
      occurredAt: new Date().toISOString()
    };
  }

  function cancelPending() {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  }

  function evaluate() {
    if (!active || !baseline || isTyping()) return;

    const ratio = area() / baseline.area;

    // Volvio a un tamano normal antes de que venciera la espera.
    if (ratio >= noiseRatio) {
      if (pendingTimer) {
        cancelPending();
        onRestored?.({ ...snapshot(ratio), shrunkForMs: Date.now() - shrunkAt });
      }
      return;
    }

    // Reduccion pequena: ruido de la barra de direcciones.
    if (ratio >= threshold) return;

    // Ya hay una espera en curso para esta misma reduccion.
    if (pendingTimer) return;

    shrunkAt = Date.now();
    onShrink?.(snapshot(ratio));

    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      // Se vuelve a medir: la espera solo vale si la reduccion SIGUE ahi.
      if (!active || isTyping()) return;
      const finalRatio = area() / baseline.area;
      if (finalRatio < threshold) {
        onConfirmed?.({ ...snapshot(finalRatio), sustainedMs: Date.now() - shrunkAt });
      }
    }, delayMs);
  }

  return {
    /** Se llama al arrancar el intento, ya en pantalla completa. */
    start() {
      baseline = { width: window.innerWidth, height: window.innerHeight, area: area() };
      active = true;
      window.addEventListener("resize", evaluate);
      window.visualViewport?.addEventListener("resize", evaluate);
    },

    /** Tras liberar el intento: la nueva geometria pasa a ser la referencia. */
    rebaseline() {
      baseline = { width: window.innerWidth, height: window.innerHeight, area: area() };
      cancelPending();
    },

    stop() {
      active = false;
      cancelPending();
      window.removeEventListener("resize", evaluate);
      window.visualViewport?.removeEventListener("resize", evaluate);
    },

    /** Para pruebas y para el panel de diagnostico. */
    inspect() {
      return {
        active,
        baseline,
        currentRatio: baseline ? Number((area() / baseline.area).toFixed(3)) : null,
        pending: Boolean(pendingTimer),
        typing: isTyping()
      };
    }
  };
}
