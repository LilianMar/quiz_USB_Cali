/**
 * Gestión del tema claro/oscuro.
 *
 * Se importa como módulo ES en las páginas del estudiante.
 * También aplica el tema inmediatamente al importarse, pero para evitar
 * el parpadeo inicial (FOUC) cada vista HTML incluye un script inline
 * síncrono que lee localStorage antes de que cargue cualquier CSS.
 */

const KEY = "quiz-theme";

export function getTheme() {
  try { return localStorage.getItem(KEY) || "dark"; } catch { return "dark"; }
}

export function applyTheme(t) {
  document.documentElement.dataset.theme = t;
}

export function toggleTheme() {
  const next = getTheme() === "light" ? "dark" : "light";
  try { localStorage.setItem(KEY, next); } catch {}
  applyTheme(next);
  return next;
}

// Aplicar en cuanto este módulo se carga (sincroniza con el script inline).
applyTheme(getTheme());
