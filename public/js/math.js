/**
 * Renderizado de LaTeX embebido en texto, con KaTeX vendorizado localmente
 * (public/vendor/katex/, sin CDN: la CSP no permite dominios externos y el
 * entorno de examen puede bloquear la red).
 *
 * EXCEPCION UNICA a la regla de ui.js ("los datos del servidor se insertan
 * con textContent, nunca con innerHTML"): auto-render de KaTeX sí genera HTML,
 * pero solo a partir de los tramos delimitados por \( \) o \[ \] que reconoce
 * como comandos LaTeX — el texto fuera de esos delimitadores permanece intacto
 * como nodo de texto, y KaTeX escapa cualquier caracter que no sea parte de un
 * comando reconocido. No hay forma de inyectar atributos de evento ni URLs
 * arbitrarias a través de él. Por eso esta es la única función del frontend
 * que puede insertar HTML derivado de contenido, y queda aislada aquí.
 *
 * Convención del proyecto: `\( ... \)` para matemática en línea, `\[ ... \]`
 * para bloque (no `$...$`, para no chocar con signos de moneda en problemas
 * de palabras).
 */

let rendererPromise = null;

function loadRenderer() {
  if (!rendererPromise) {
    if (typeof window !== "undefined" && typeof window.renderMathInElement === "function") {
      rendererPromise = Promise.resolve(window.renderMathInElement);
    } else {
      rendererPromise = import("../vendor/katex/contrib/auto-render.mjs").then((mod) => mod.default);
    }
  }
  return rendererPromise;
}

/**
 * Renderiza en `container` el LaTeX delimitado dentro de su texto actual.
 * `container.textContent` debe estar ya asignado con el texto plano: si
 * KaTeX no llega a cargar (entorno sin red, error de carga), el usuario ve
 * igual el texto sin formatear en vez de una pantalla en blanco.
 */
const ZW_CHARS = /[​‌]/g;

export async function renderMath(container) {
  if (!container || !container.textContent) return;

  // Strip watermark zero-width chars before KaTeX parses the text.
  // The anti-cheat module embeds U+200B/U+200C between words in stems;
  // those chars inside \(...\) delimiters silently break KaTeX parsing.
  const cleaned = container.textContent.replace(ZW_CHARS, "");
  if (cleaned !== container.textContent) container.textContent = cleaned;

  let renderMathInElement;
  try {
    renderMathInElement = await loadRenderer();
  } catch {
    return;
  }

  renderMathInElement(container, {
    delimiters: [
      { left: "\\[", right: "\\]", display: true },
      { left: "\\(", right: "\\)", display: false }
    ],
    throwOnError: false
  });
}

/** Aplica renderMath a varios contenedores a la vez. */
export function renderMathAll(containers) {
  for (const container of containers) {
    if (container) renderMath(container);
  }
}
