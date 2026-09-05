import { get, post } from "../api.js";
import { el, showAlert, hideAlert, busy, badge, renderTopbar, requireSession } from "../ui.js";
import { url } from "../base.js";
import { renderMath } from "../math.js";

/**
 * Sustentación en clase (Fase 2E).
 *
 * DECISIONES DE REDACCIÓN, que aquí no son cosmética.
 *
 * Esta pantalla produce una lista de nombres. Si esa lista se lee como «los que
 * hicieron trampa», el muestreo aleatorio —que es la mitad del diseño— se vuelve
 * una acusación contra gente elegida por sorteo. Por eso:
 *
 *  - Nunca aparecen las palabras «trampa», «fraude» ni «copió».
 *  - El motivo de selección se muestra SIEMPRE, y «sorteado» se dice tal cual.
 *  - El resultado esperado es «confirma». La interfaz lo pone primero.
 */

const assessmentId = Number(window.location.pathname.split("/").pop());

const alertBox = document.getElementById("alert");
const dialog = document.getElementById("defenseDialog");
const dlgAlert = document.getElementById("dlgAlert");

let data = null;
let current = null;

/* ---------------- Etiquetas ---------------- */

const SELECTION = {
  flagged: { text: "Marcado", kind: "warn" },
  random: { text: "Sorteado", kind: "off" },
  manual: { text: "Elegido por ti", kind: "ok" }
};

const OUTCOME = {
  confirmed: { text: "Confirma", kind: "ok" },
  partial: { text: "Parcial", kind: "warn" },
  not_confirmed: { text: "No confirma", kind: "danger" },
  absent: { text: "No se presentó", kind: "off" }
};

const OUTCOME_HINT = {
  confirmed: "La nota del quiz queda firme.",
  partial: "Se aplica el factor configurado sobre la nota del quiz.",
  not_confirmed: "La nota pasa a ser la de la sustentación.",
  absent:
    "La nota queda en suspenso. No se pone un cero automático: faltar no es lo " +
    "mismo que no sustentar, y puede haber un motivo."
};

/* ---------------- Muestreo ---------------- */

function renderSummary(summary) {
  const box = document.getElementById("sampleSummary");
  box.replaceChildren(
    ...[
      ["Entregas", summary.total],
      ["Marcadas", summary.flagged],
      ["Sorteadas", summary.random],
      ["A sustentar", summary.selected],
      ["Minutos aprox.", summary.estimatedMinutes]
    ].map(([label, value]) =>
      el("div", { class: "stat" }, [
        el("div", { class: "value", text: String(value) }),
        el("div", { class: "label", text: label })
      ])
    )
  );
}

document.getElementById("previewBtn").addEventListener("click", async () => {
  const restore = busy(document.getElementById("previewBtn"), "Calculando...");
  hideAlert(alertBox);

  try {
    const preview = await get(`/api/v1/assessments/${assessmentId}/sustentacion/muestreo`);
    renderSummary(preview.summary);

    const list = document.getElementById("samplePreview");
    if (preview.selected.length === 0) {
      list.replaceChildren(
        el("p", { class: "empty", text: "No hay entregas pendientes de sustentación." })
      );
    } else {
      list.replaceChildren(
        el("p", { class: "hint", text: preview.note }),
        el(
          "ul",
          { style: "margin: 0.6rem 0 0; padding-left: 1.1rem" },
          preview.selected.map((s) =>
            el("li", { text: `${s.studentName} — ${SELECTION[s.selection].text.toLowerCase()}` })
          )
        )
      );
      document.getElementById("selectBtn").hidden = false;
    }
  } catch (error) {
    showAlert(alertBox, error.message);
  } finally {
    restore();
  }
});

document.getElementById("selectBtn").addEventListener("click", async () => {
  const restore = busy(document.getElementById("selectBtn"), "Creando...");

  try {
    await post(`/api/v1/assessments/${assessmentId}/sustentacion/seleccionar`, { manual: [] });
    document.getElementById("samplePreview").replaceChildren();
    document.getElementById("selectBtn").hidden = true;
    await load();
    showAlert(alertBox, "Fichas creadas. Ya puedes empezar a sustentar.", "success");
  } catch (error) {
    showAlert(alertBox, error.message);
  } finally {
    restore();
  }
});

/* ---------------- Lista de fichas ---------------- */

function renderList() {
  const list = document.getElementById("defenseList");

  if (data.defenses.length === 0) {
    list.replaceChildren(
      el("p", {
        class: "empty",
        text: "Todavía no hay fichas. Usa «Ver a quién tocaría» para crearlas."
      })
    );
    return;
  }

  list.replaceChildren(
    ...data.defenses.map((d) => {
      const sel = SELECTION[d.selection] || SELECTION.random;
      const done = Boolean(d.outcome);

      const row = el("div", {
        class: "card",
        style: "margin: 0.7rem 0; padding: 0.9rem 1.1rem; cursor: pointer"
      });

      row.appendChild(
        el("div", { style: "display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap" }, [
          el("b", { text: d.studentName || "Estudiante" }),
          badge(sel.text, sel.kind),
          ...(done ? [badge(OUTCOME[d.outcome].text, OUTCOME[d.outcome].kind)] : [])
        ])
      );

      const nota = done
        ? `Provisional ${d.provisionalGrade} → final ${d.finalGrade ?? "en suspenso"}`
        : `Nota provisional ${d.provisionalGrade}`;
      row.appendChild(el("p", { class: "hint", style: "margin:0.3rem 0 0", text: nota }));

      if (d.reasons.length > 0) {
        row.appendChild(
          el("p", { class: "hint", style: "margin:0.2rem 0 0", text: d.reasons.join(" · ") })
        );
      }

      row.addEventListener("click", () => openDefense(d));
      return row;
    })
  );
}

/* ---------------- Ficha ---------------- */

function openDefense(defense) {
  current = defense;
  hideAlert(dlgAlert);

  document.getElementById("dlgName").textContent = defense.studentName || "Estudiante";
  document.getElementById("dlgMeta").textContent =
    `Nota provisional ${defense.provisionalGrade} · ${
      (SELECTION[defense.selection] || SELECTION.random).text
    }`;

  const reasons = document.getElementById("dlgReasons");
  reasons.replaceChildren();
  if (defense.reasons.length > 0) {
    reasons.appendChild(
      el("div", { class: "alert warning show" }, [
        el("span", { text: `Marcado por: ${defense.reasons.join(" · ")}` })
      ])
    );
  }

  const probes = document.getElementById("dlgProbes");
  if (defense.probeItems.length === 0) {
    probes.replaceChildren(
      el("p", {
        class: "hint",
        text:
          "No hay ejercicios que verificar: no acertó ninguno. Sin respuestas " +
          "correctas no hay autoría que comprobar."
      })
    );
  } else {
    probes.replaceChildren(
      ...defense.probeItems.map((probe) =>
        el("div", { class: "card", style: "margin:0.5rem 0; padding:0.8rem 1rem" }, [
          el("p", { class: "probe-stem", style: "margin:0 0 0.4rem", text: probe.stem }),
          el("p", {
            class: "hint",
            style: "margin:0",
            text: `Respondió: ${probe.studentAnswer ?? "—"}${
              probe.parametric ? " · valores propios de este estudiante" : ""
            }`
          })
        ])
      )
    );

    // Los enunciados vienen del banco y llevan LaTeX: sin esto la docente ve
    // el codigo fuente en plena sustentacion, no la formula.
    for (const stem of probes.querySelectorAll(".probe-stem")) renderMath(stem);
  }

  const outcome = document.getElementById("dlgOutcome");
  outcome.value = defense.outcome || "confirmed";
  syncOutcome();

  document.getElementById("dlgObservation").value = defense.observation || "";
  dialog.showModal();
}

function syncOutcome() {
  const value = document.getElementById("dlgOutcome").value;
  document.getElementById("dlgOutcomeHint").textContent = OUTCOME_HINT[value] || "";

  // La nota de sustentación solo existe en la política ponderada, y no tiene
  // sentido pedirla a quien no se presentó.
  document.getElementById("dlgGradeField").hidden =
    data.policy !== "weighted" || value === "absent";
  document.getElementById("dlgGrade").max = String(data.scaleMax);
}

document.getElementById("dlgOutcome").addEventListener("change", syncOutcome);
document.getElementById("dlgCancel").addEventListener("click", () => dialog.close());

document.getElementById("resolveForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(dlgAlert);

  const outcome = document.getElementById("dlgOutcome").value;
  const gradeField = document.getElementById("dlgGrade");

  const payload = {
    outcome,
    observation: document.getElementById("dlgObservation").value.trim(),
    defenseGrade:
      data.policy === "weighted" && outcome !== "absent" && gradeField.value !== ""
        ? Number(gradeField.value)
        : null
  };

  try {
    const result = await post(`/api/v1/sustentacion/${current.id}`, payload);
    dialog.close();
    await load();
    showAlert(alertBox, result.explanation, result.pending ? "warning" : "success");
  } catch (error) {
    showAlert(dlgAlert, error.message, "error", error.details);
  }
});

/* ---------------- Arranque ---------------- */

async function load() {
  data = await get(`/api/v1/assessments/${assessmentId}/sustentacion`);

  const hecho = data.defenses.filter((d) => d.outcome).length;
  document.getElementById("defenseHint").textContent =
    data.defenses.length > 0
      ? `${hecho} de ${data.defenses.length} sustentadas. Política: ${
          data.policy === "weighted" ? "ponderada 20/80" : "confirmación"
        }.`
      : data.disclaimer;

  renderList();
}

async function init() {
  const user = await requireSession();
  renderTopbar(document.getElementById("topbar"), { user });

  document.getElementById("backLink").href = url(`/docente/evaluaciones/${assessmentId}`);

  try {
    await load();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

init();
