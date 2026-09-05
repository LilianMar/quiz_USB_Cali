import { el } from "../ui.js";

/** Muestrario de color: se lee el token real del CSS, no un hex copiado a mano. */
const TOKENS = [
  ["--background", "Fondo", "superficie"],
  ["--card", "Tarjeta", "superficie"],
  ["--muted", "Apagado", "superficie"],
  ["--secondary", "Secundario", "superficie"],
  ["--border", "Borde", "superficie"],
  ["--primary", "Violeta", "marca"],
  ["--primary-glow", "Violeta claro", "marca"],
  ["--accent", "Naranja", "marca"],
  ["--success", "Verde", "estado"],
  ["--destructive", "Rojo", "estado"],
  ["--foreground", "Texto", "texto"],
  ["--muted-foreground", "Texto secundario", "texto"]
];

/** Convierte el valor calculado del navegador a hex para poder citarlo. */
function toHex(cssColor) {
  const probe = document.createElement("span");
  probe.style.color = cssColor;
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();

  const match = computed.match(/(\d+(?:\.\d+)?)/g);
  if (!match) return cssColor;

  return (
    "#" +
    match
      .slice(0, 3)
      .map((n) => Math.round(Number(n)).toString(16).padStart(2, "0"))
      .join("")
  );
}

const root = getComputedStyle(document.documentElement);
const container = document.getElementById("swatches");

container.replaceChildren(
  ...TOKENS.map(([token, name, group]) => {
    const value = root.getPropertyValue(token).trim();

    return el("div", { class: "p-card", style: "margin:0;padding:0;overflow:hidden" }, [
      el("div", { style: `height:64px;background:${value}` }),
      el("div", { style: "padding:.7rem .85rem" }, [
        el("div", { class: "p-eyebrow", text: group }),
        el("div", { style: "font-weight:600", text: name }),
        el("code", { class: "p-inline", text: toHex(value) })
      ])
    ]);
  })
);
