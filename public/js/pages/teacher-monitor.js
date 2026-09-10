import { url } from "../base.js";
import { get, post } from "../api.js";
import {
  el,
  td,
  badge,
  showAlert,
  hideAlert,
  busy,
  formatDate,
  messageRow,
  renderTopbar,
  requireSession
} from "../ui.js";

const assessmentId = Number(window.location.pathname.split("/").pop());

const alertBox = document.getElementById("alert");
const attemptsBody = document.getElementById("attemptsBody");

let refreshTimer = null;

const STATUS = {
  in_progress: ["Presentando", "warn"],
  submitted: ["Entregado", "ok"],
  auto_submitted: ["Tiempo agotado", "warn"],
  provisional: ["Pend. sustentación", "warn"],
  voided: ["Anulado", "danger"],
  pending_approval: ["Esperando", "off"]
};

/** Tiempo transcurrido desde el inicio del intento. */
function elapsed(attempt) {
  const start = new Date(attempt.startedAt.replace(" ", "T") + "Z");
  const end = attempt.submittedAt
    ? new Date(attempt.submittedAt.replace(" ", "T") + "Z")
    : new Date();
  const seconds = Math.max(0, Math.floor((end - start) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function attemptRow(attempt) {
  const [label, kind] = STATUS[attempt.status] || [attempt.status, "off"];

  const nameCell = el("td", {}, [
    el("div", { text: attempt.studentName }),
    el("div", { class: "muted", text: attempt.email })
  ]);

  const statusCell = el("td", {}, [
    badge(label, kind),
    attempt.flagged ? el("div", {}, badge("Marcado", "danger")) : null
  ]);

  const actions = el("td", {}, [
    el("div", { class: "btn-row" }, [
      attempt.flagged || attempt.violations > 0
        ? el("button", {
            class: "btn small",
            type: "button",
            text: "Ver eventos",
            onClick: () => showEvents(attempt)
          })
        : null,
      attempt.status !== "voided"
        ? el("button", {
            class: "btn small",
            type: "button",
            text: "Reiniciar",
            title: "Descarta este intento para que el estudiante empiece de cero",
            onClick: () => openReset(attempt)
          })
        : null,
      attempt.status !== "voided"
        ? el("button", {
            class: "btn small danger",
            type: "button",
            text: "Anular",
            title: "La entrega no cuenta",
            onClick: () => voidAttempt(attempt)
          })
        : null
    ])
  ]);

  return el("tr", {}, [
    nameCell,
    statusCell,
    td(`${attempt.answered}/${attempt.totalItems}`, "numeric"),
    td(elapsed(attempt), "numeric"),
    td(attempt.violations, "numeric"),
    td(attempt.answerGrade ?? "—", "numeric"),
    actions
  ]);
}

/**
 * Exámenes congelados por pantalla dividida.
 *
 * Se pinta arriba y con su propio bloque porque es lo único de esta pantalla
 * con una persona esperando al otro lado. Liberar es UN clic: si hace falta
 * confirmar y escribir un motivo, la fila de estudiantes esperando crece.
 */
async function loadFrozen() {
  const card = document.getElementById("frozenCard");
  let frozen = [];
  try {
    ({ frozen } = await get(`/api/v1/assessments/${assessmentId}/congelados`));
  } catch {
    card.hidden = true;
    return;
  }

  if (!frozen.length) {
    card.hidden = true;
    return;
  }

  document.getElementById("frozenCount").textContent = `(${frozen.length})`;

  document.getElementById("frozenList").replaceChildren(
    ...frozen.map((f) => {
      const desde = f.frozenAt ? formatDate(f.frozenAt) : "—";
      const ev = f.evidence || {};
      const geo = ev.width && ev.height
        ? `${ev.width}×${ev.height} (era ${ev.baselineWidth}×${ev.baselineHeight})`
        : "sin datos de geometría";

      const btn = el("button", {
        class: "btn primary",
        type: "button",
        text: "Reactivar"
      });
      btn.addEventListener("click", async () => {
        const restore = busy(btn, "Reactivando...");
        try {
          const r = await post(`/api/v1/attempts/${f.attemptId}/liberar`, {});
          showAlert(alertBox, r.message, "success");
          await load();
        } catch (error) {
          showAlert(alertBox, error.message);
          restore();
        }
      });

      return el("div", {
        style:
          "display:flex;justify-content:space-between;align-items:center;gap:1rem;" +
          "padding:.7rem 0;border-bottom:1px solid var(--border,#ddd)"
      }, [
        el("div", {}, [
          el("strong", { text: f.studentName }),
          el("p", {
            class: "muted",
            style: "margin:.2rem 0 0;font-size:.85rem",
            text: `Desde ${desde} · ${geo}` +
              (f.freezeCount > 1 ? ` · ${f.freezeCount}.ª vez` : "") +
              (ev.questionPosition !== null && ev.questionPosition !== undefined
                ? ` · pregunta ${ev.questionPosition + 1}` : "")
          })
        ]),
        btn
      ]);
    })
  );
  card.hidden = false;
}

async function load() {
  hideAlert(alertBox);
  loadFrozen();

  try {
    const { assessment, attempts } = await get(`/api/v1/assessments/${assessmentId}/attempts`);

    document.title = `Monitoreo · ${assessment.title}`;
    document.getElementById("title").textContent = assessment.title;
    document.getElementById("meta").textContent =
      `${assessment.status === "open" ? "Abierta" : "Cerrada"} · ${assessment.durationMinutes} min`;
    document.getElementById("backLink").href = url(`/docente/evaluaciones/${assessmentId}`);

    const inProgress = attempts.filter((a) => a.status === "in_progress");
    const submitted = attempts.filter((a) =>
      ["submitted", "auto_submitted", "provisional"].includes(a.status)
    );
    const graded = submitted.filter((a) => a.answerGrade !== null);

    document.getElementById("statInProgress").textContent = inProgress.length;
    document.getElementById("statSubmitted").textContent = submitted.length;
    document.getElementById("statFlagged").textContent = attempts.filter((a) => a.flagged).length;
    document.getElementById("statAverage").textContent = graded.length
      ? (graded.reduce((sum, a) => sum + a.answerGrade, 0) / graded.length).toFixed(2)
      : "—";

    if (attempts.length === 0) {
      messageRow(attemptsBody, 7, "Nadie ha empezado todavía.");
      return;
    }

    attemptsBody.replaceChildren(...attempts.map(attemptRow));
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

async function showEvents(attempt) {
  try {
    const { events, summary } = await get(`/api/v1/attempts/${attempt.id}/events`);

    document.getElementById("evTitle").textContent = `Eventos de ${attempt.studentName}`;

    // Resumen por tipo: de un vistazo, qué clase de señales hubo y cuántas.
    document.getElementById("evSummary").replaceChildren(
      ...summary.map((s) =>
        el("span", {
          class: "badge",
          style: `background:${SEV_BG[s.severity]};color:${SEV_FG[s.severity]};` +
            "padding:.25rem .6rem;border-radius:999px;font-size:.82rem",
          text: `${s.label} · ${s.count}`
        })
      )
    );

    const list = document.getElementById("evList");
    if (!events.length) {
      list.replaceChildren(el("p", { class: "hint", text: "Sin eventos registrados." }));
    } else {
      list.replaceChildren(...events.map(eventRow));
    }

    document.getElementById("eventsDialog").showModal();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

/* ---------------- Reiniciar la evaluación de un estudiante ---------------- */

/**
 * Reiniciar y anular hacen lo mismo por debajo —descartan el intento— pero la
 * intención es distinta y queda escrita en la auditoría:
 *
 *   reiniciar  el estudiante VUELVE a presentar. Es una reparación.
 *   anular     la entrega no cuenta. Es una sanción.
 *
 * Meses después, ante una reclamación, la diferencia entre «se le reinició
 * porque se cayó la red» y «se le anuló» es justo lo que hay que demostrar.
 */
const resetDialog = document.getElementById("resetDialog");
let resetTarget = null;

function openReset(attempt) {
  resetTarget = attempt;
  hideAlert(document.getElementById("resetAlert"));

  document.getElementById("resetWho").textContent =
    `${attempt.studentName} · ${attempt.answered} de ${attempt.totalItems} respondidas`;
  document.getElementById("resetReason").value = "";

  resetDialog.showModal();
  document.getElementById("resetReason").focus();
}

document.getElementById("resetCancelBtn").addEventListener("click", () => resetDialog.close());

document.getElementById("resetConfirmBtn").addEventListener("click", async () => {
  const resetAlert = document.getElementById("resetAlert");
  hideAlert(resetAlert);

  const reason = document.getElementById("resetReason").value.trim();
  if (reason.length < 5) {
    showAlert(resetAlert, "Escribe el motivo: queda en el registro.", "error");
    return;
  }

  const restore = busy(document.getElementById("resetConfirmBtn"), "Reiniciando...");

  try {
    const result = await post(`/api/v1/attempts/${resetTarget.id}/reiniciar`, { reason });
    const nombre = resetTarget.studentName;

    resetDialog.close();
    await load();

    // El aviso importa: reiniciar con la evaluación cerrada deja al estudiante
    // sin el intento viejo y sin poder hacer uno nuevo.
    showAlert(
      alertBox,
      result.warning
        ? `${nombre} puede empezar de cero. ${result.warning}`
        : `${nombre} ya puede volver a entrar y empezar de cero.`,
      result.canRetake ? "success" : "warning"
    );
  } catch (error) {
    showAlert(resetAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

async function voidAttempt(attempt) {
  const reason = window.prompt(
    `Anular el intento de ${attempt.studentName}.\n\n` +
      "Escribe el motivo (queda en el registro de auditoría):"
  );
  if (reason === null) return;

  try {
    await post(`/api/v1/attempts/${attempt.id}/void`, { reason });
    await load();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

function syncAutoRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = null;
  if (document.getElementById("autoRefresh").checked) {
    refreshTimer = setInterval(load, 10_000);
  }
}

document.getElementById("refreshBtn").addEventListener("click", load);
document.getElementById("autoRefresh").addEventListener("change", syncAutoRefresh);

/* ---------------- Arranque ---------------- */

const user = await requireSession();
renderTopbar(document.getElementById("topbar"), { user, active: "materias" });
await load();
syncAutoRefresh();


/* ---------------- Eventos interpretados ---------------- */

const SEV_BG = { info: "#E8EAF1", warning: "#FDF3DE", alert: "#FCE7EC" };
const SEV_FG = { info: "#4A5165", warning: "#A9700A", alert: "#BE123C" };
const SEV_DOT = { info: "#8A90A3", warning: "#D9922B", alert: "#BE123C" };

/** Una señal, con sus causas posibles ordenadas por probabilidad. */
function eventRow(e) {
  const hora = e.occurredAt
    ? new Date(e.occurredAt.replace(" ", "T") + "Z").toLocaleTimeString("es-CO")
    : "—";

  const cabecera = el("div", {
    style: "display:flex;align-items:baseline;gap:.6rem;flex-wrap:wrap"
  }, [
    el("span", {
      style: `width:8px;height:8px;border-radius:50%;flex:none;background:${SEV_DOT[e.severity]}`
    }),
    el("strong", { text: e.label }),
    el("span", { class: "hint", style: "font-size:.82rem", text: hora }),
    e.duration ? el("span", { class: "hint", style: "font-size:.82rem", text: `· duró ${e.duration}` }) : null
  ]);

  const causas = el("ul", {
    style: "margin:.4rem 0 0 1.1rem;padding:0;font-size:.88rem;color:var(--muted-foreground,#555)"
  }, e.causes.map((c, i) =>
    // La primera es la más probable dado el contexto; se destaca.
    el("li", { style: i === 0 ? "font-weight:600" : "", text: c })
  ));

  const nota = e.note
    ? el("p", {
        class: "hint",
        style: `margin:.4rem 0 0;font-size:.82rem;color:${SEV_DOT[e.severity]}`,
        text: e.note
      })
    : null;

  return el("div", {
    style: "padding:.8rem 0;border-bottom:1px solid var(--border,#e5e5e5)"
  }, [cabecera, causas, nota]);
}

document.getElementById("evClose").addEventListener("click", () =>
  document.getElementById("eventsDialog").close()
);
