/**
 * Utilidades de interfaz.
 *
 * Regla de seguridad de todo el frontend: los datos del servidor se insertan
 * con textContent, nunca con innerHTML. El nombre de un estudiante es entrada
 * no confiable aunque quien lo lea sea la docente (ver PLAN.md §15, H-001).
 */

import { url } from "./base.js";
import { getTheme, toggleTheme } from "./theme.js";

/** Crea un elemento con atributos y texto, sin interpretar HTML. */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;

    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "html") throw new Error("No se permite HTML sin escapar.");
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === "disabled" || key === "checked" || key === "required") {
      node[key] = Boolean(value);
    } else {
      node.setAttribute(key, value);
    }
  }

  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }

  return node;
}

export const td = (text, className) => el("td", { text: String(text ?? ""), class: className });

export function badge(text, kind = "off") {
  return el("span", { class: `badge ${kind}`, text });
}

/** Muestra un aviso en un contenedor .alert. */
export function showAlert(node, message, kind = "error", details = null) {
  node.className = `alert ${kind} show`;
  node.replaceChildren(document.createTextNode(message));

  if (Array.isArray(details) && details.length) {
    const list = el("ul");
    for (const detail of details) {
      list.appendChild(el("li", { text: typeof detail === "string" ? detail : detail.message }));
    }
    node.appendChild(list);
  }
}

export function hideAlert(node) {
  node.className = "alert";
  node.replaceChildren();
}

/** Fechas de SQLite (UTC sin zona) y también ISO. */
export function formatDate(value, { withTime = true } = {}) {
  if (!value) return "—";
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("es-CO", {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {})
  });
}

/** Fila de mensaje que ocupa toda la tabla. */
export function messageRow(tbody, colspan, message) {
  tbody.replaceChildren(el("tr", {}, el("td", { colspan, class: "empty", text: message })));
}

/** Deja un botón en estado de carga y devuelve la función para restaurarlo. */
export function busy(button, label = "Guardando...") {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  return () => {
    button.disabled = false;
    button.textContent = original;
  };
}

export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Cierra la sesión y vuelve al inicio. Compartido por ambas barras. */
async function logout() {
  const { post } = await import("./api.js");
  await post("/api/v1/auth/logout").catch(() => {});
  window.location.href = url("/login");
}

/** Barra superior del panel docente. `active` marca la sección actual. */
export function renderTopbar(container, { user, active = "" }) {
  const links = [
    ["/docente", "Materias", "materias"],
    ["/docente/historico", "Histórico", "historico"],
    ["/admin/resultados", "Resultados del quiz", "resultados"]
  ];

  const nav = el("nav", { class: "topbar-nav" });
  for (const [href, label, key] of links) {
    nav.appendChild(el("a", { href: url(href), text: label, class: key === active ? "active" : "" }));
  }

  nav.appendChild(el("span", { class: "muted", text: user.fullName }));
  nav.appendChild(
    el("button", { class: "logout-btn", type: "button", text: "Cerrar sesión", onClick: logout })
  );

  container.replaceChildren(
    el("div", { class: "topbar-inner" }, [
      el("a", { class: "topbar-brand", href: url("/docente") }, [
        el("img", { src: url("/img/usb-logo.png"), alt: "" }),
        document.createTextNode("Plataforma USB")
      ]),
      nav
    ])
  );
}

/**
 * HUD del estudiante: la barra arcade con marca, racha, XP y barra de nivel.
 *
 * Las cifras de racha y XP son una capa cosmética sobre el progreso real; no
 * intervienen en la nota, que sigue calculándose en el servidor.
 */
export function renderHud(container, { user, stats = {}, hideExit = false }) {
  const { streak = 0, xp = 0, level = 1, levelProgress = 0 } = stats;

  const exitBtn = hideExit
    ? null
    : el("button", {
        class: "pill",
        type: "button",
        text: "Salir",
        title: `${user.fullName} · cerrar sesión`,
        onClick: logout
      });

  const themeBtn = el("button", {
    class: "theme-toggle",
    type: "button",
    title: "Cambiar modo claro/oscuro",
    text: getTheme() === "light" ? "🌙" : "☀️",
    onClick() {
      const next = toggleTheme();
      this.textContent = next === "light" ? "🌙" : "☀️";
    }
  });

  container.replaceChildren(
    el("div", { class: "hud-inner" }, [
      el("div", { class: "hud-row" }, [
        el("a", { class: "hud-brand", href: url("/estudiante") }, [
          el("span", { class: "hud-logo" }, el("img", { src: url("/img/usb-logo.png"), alt: "" })),
          el("span", { class: "hud-text" }, [
            el("span", { class: "hud-title", text: "BUENAVENTURA" }),
            el("br"),
            el("span", { class: "hud-sub", text: "> QUIZ.USB" })
          ])
        ]),
        el("div", { style: "display:flex;align-items:center;gap:0.4rem" }, [
          themeBtn,
          ...(exitBtn ? [exitBtn] : [])
        ])
      ]),
      el("div", { class: "levelbar" }, [
        el("span", {}, [document.createTextNode("LV "), el("b", { text: String(level) })]),
        el("span", { class: "levelbar-track" }, [
          el("span", { class: "levelbar-fill", style: `width:${levelProgress}%` })
        ]),
        el("span", {}, [document.createTextNode("LV "), el("b", { text: String(level + 1) })])
      ])
    ])
  );
}

/**
 * Marca de agua con la identidad del estudiante.
 *
 * No impide una captura de pantalla —nada en la web puede hacerlo— pero la
 * vuelve atribuible: si una foto del examen circula, lleva escrito de quién
 * salió. Es disuasión, no bloqueo.
 *
 * `label` debe venir del SERVIDOR (`attempt.watermark.label`). Componerlo aquí
 * a partir de la sesión funciona igual de bien hasta que alguien edita la
 * variable en la consola y fotografía el examen sin firma. Se acepta un objeto
 * o una cadena; el respaldo desde `user` queda solo para las pantallas donde
 * todavía no hay intento.
 */
export function renderWatermark(source) {
  const existing = document.querySelector(".watermark");
  if (existing) existing.remove();

  if (!source) return;

  const name =
    typeof source === "string" ? source : source.label || source.fullName || "";
  if (!name) return;

  const stamp = `${name} · ${new Date().toLocaleString("es-CO")}`;
  const layer = el("div", { class: "watermark", "aria-hidden": "true" });

  for (let i = 0; i < 40; i += 1) {
    layer.appendChild(el("span", { text: stamp }));
  }

  document.body.appendChild(layer);
}

/** Carga el usuario de la sesión; redirige al login si no hay. */
export async function requireSession() {
  const { get } = await import("./api.js");
  try {
    const data = await get("/api/v1/auth/me");
    return data.user;
  } catch {
    window.location.href = url("/login");
    throw new Error("Sin sesion");
  }
}

/**
 * Vuelve a cargar los datos cuando el navegador restaura la pagina desde el
 * bfcache (volver atras tras editar en otra pagina, por ejemplo).
 *
 * Sin esto, "atras" muestra la foto congelada de antes de editar: el script
 * no se vuelve a ejecutar y el usuario ve el nombre viejo aunque el guardado
 * si funciono.
 */
export function onPageRestore(callback) {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) callback();
  });
}
