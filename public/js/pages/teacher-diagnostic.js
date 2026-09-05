import { get, post } from "../api.js";
import { el, badge, showAlert, hideAlert, busy, renderTopbar, requireSession } from "../ui.js";
import { url } from "../base.js";

/**
 * Generación de diagnósticos (Fase 4, Módulo 2).
 *
 * La pantalla insiste en una cosa por encima de todo: **lo generado es un
 * borrador**. La herramienta original generaba y entregaba; aquí se genera, se
 * revisa ítem por ítem y solo lo revisado se publica.
 *
 * Cuando el tema no es de matemáticas, los ítems salen de plantillas y evalúan
 * familiaridad, no dominio. Eso se avisa antes de generar y otra vez después,
 * porque es la diferencia entre un diagnóstico útil y un cuestionario que
 * parece uno.
 */

const courseId = Number(window.location.pathname.split("/").pop());
const alertBox = document.getElementById("alert");

/**
 * Adelanto de lo que va a detectar el servidor.
 *
 * Se duplica aquí a propósito —el servidor vuelve a decidir, y su decisión es
 * la que manda— para que la docente sepa qué va a salir ANTES de generar
 * treinta ítems y descubrir que son genéricos.
 */
const MATH_HINTS = [
  "matematic",
  "algebra",
  "aritmetic",
  "calculo",
  "geometria",
  "trigonometri",
  "numeros reales",
  "numeros enteros",
  "razonamiento cuantitativo"
];

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function updateDomainHint() {
  const text = normalize(
    `${document.getElementById("objetivo").value} ${document.getElementById("tema").value}`
  );
  const hint = document.getElementById("domainHint");

  if (text.trim().length < 4) {
    hint.textContent = "";
    return;
  }

  if (MATH_HINTS.some((k) => text.includes(k))) {
    hint.textContent =
      "Se detecta matemáticas: los ítems saldrán como ejercicios reales, con respuesta verificable.";
  } else {
    hint.textContent =
      "No se detecta matemáticas: los ítems saldrán de plantillas y evalúan familiaridad con el tema, no dominio. Tendrás que editarlos.";
  }
}

document.getElementById("objetivo").addEventListener("input", updateDomainHint);
document.getElementById("tema").addEventListener("input", updateDomainHint);

/* ---------------- Generar ---------------- */

document.getElementById("genForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const restore = busy(document.getElementById("genBtn"), "Generando...");

  try {
    const result = await post(`/api/v1/courses/${courseId}/diagnosticos`, {
      objetivo: document.getElementById("objetivo").value.trim(),
      tema: document.getElementById("tema").value.trim(),
      type: document.getElementById("tipo").value,
      count: Number(document.getElementById("cantidad").value)
    });

    if (result.warning) showAlert(alertBox, result.warning, "warning");
    window.location.href = url(`/docente/diagnostico/revisar/${result.bankId}`);
  } catch (error) {
    showAlert(alertBox, error.message, "error", error.details);
    restore();
  }
});

/* ---------------- Lista ---------------- */

async function load() {
  const [banks, assessments] = await Promise.all([
    get(`/api/v1/courses/${courseId}/banks`),
    get(`/api/v1/courses/${courseId}/assessments`)
  ]);

  const diagnosticBanks = banks.filter((b) => b.isDiagnostic);
  const diagnosticAssessments = assessments.filter((a) => a.kind === "diagnostic");

  const list = document.getElementById("bankList");

  if (diagnosticBanks.length === 0 && diagnosticAssessments.length === 0) {
    list.replaceChildren(
      el("p", { class: "empty", text: "Todavía no has generado ningún diagnóstico." })
    );
    return;
  }

  list.replaceChildren(
    ...diagnosticBanks.map((b) =>
      el("div", { class: "card", style: "margin:0.6rem 0; padding:0.8rem 1rem" }, [
        el("div", { style: "display:flex;align-items:center;gap:0.6rem;flex-wrap:wrap" }, [
          el("b", { text: b.name }),
          badge("Borrador", "warn")
        ]),
        el("p", {
          class: "hint",
          style: "margin:0.25rem 0 0.5rem",
          text: `${b.questionCount} pregunta(s) revisada(s). ${b.description || ""}`
        }),
        el("a", {
          class: "btn small",
          href: url(`/docente/diagnostico/revisar/${b.id}`),
          text: "Revisar y publicar"
        })
      ])
    ),
    ...diagnosticAssessments.map((a) =>
      el("div", { class: "card", style: "margin:0.6rem 0; padding:0.8rem 1rem" }, [
        el("div", { style: "display:flex;align-items:center;gap:0.6rem;flex-wrap:wrap" }, [
          el("b", { text: a.title }),
          badge("Aplicado", "ok")
        ]),
        el("p", {
          class: "hint",
          style: "margin:0.25rem 0 0.5rem",
          text: `${a.submittedCount || 0} entrega(s)`
        }),
        el("div", { class: "btn-row" }, [
          el("a", {
            class: "btn small",
            href: url(`/docente/diagnostico/reporte/${a.id}`),
            text: "Ver reporte"
          }),
          el("a", {
            class: "btn small",
            href: url(`/docente/evaluaciones/${a.id}`),
            text: "Configurar"
          })
        ])
      ])
    )
  );
}

async function init() {
  const user = await requireSession();
  renderTopbar(document.getElementById("topbar"), { user });
  document.getElementById("courseLink").href = url(`/docente/materias/${courseId}`);

  try {
    await load();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

init();
