import { get, post } from "../api.js";
import {
  el,
  td,
  badge,
  showAlert,
  hideAlert,
  messageRow,
  formatDate,
  renderTopbar,
  requireSession
} from "../ui.js";

const alertBox = document.getElementById("alert");
const resultsBody = document.getElementById("resultsBody");

const assignDialog = document.getElementById("assignDialog");
const assignAlert = document.getElementById("assignAlert");
const searchInput = document.getElementById("searchInput");
const candidatesBody = document.getElementById("candidatesBody");

let currentResult = null;
let searchTimer = null;

/* ---------------- Render ---------------- */

function resultRow(result) {
  const nameCell = el("td", {}, [
    el("div", { text: result.studentName }),
    result.looksLikeGroup ? badge("Parece grupo", "warn") : null
  ]);

  const assignedCell = el("td", {}, [
    result.reconciledName
      ? el("div", {}, [
          el("div", { text: result.reconciledName }),
          el("div", { class: "muted", text: result.reconciledEmail })
        ])
      : result.reconciledAt
        ? badge("No asignable", "off")
        : badge("Pendiente", "warn")
  ]);

  const actions = el("td", {}, [
    el("div", { class: "btn-row" }, [
      el("button", {
        class: "btn small",
        type: "button",
        text: result.reconciledAt ? "Cambiar" : "Asociar",
        onClick: () => openAssign(result)
      }),
      result.reconciledAt
        ? el("button", {
            class: "btn small",
            type: "button",
            text: "Limpiar",
            onClick: () => clearAssignment(result)
          })
        : null
    ])
  ]);

  return el("tr", {}, [
    td(formatDate(result.submittedAt, { withTime: false })),
    nameCell,
    td(`${result.grade} (${result.correctAnswers}/${result.totalQuestions})`, "numeric"),
    assignedCell,
    actions
  ]);
}

async function loadResults() {
  hideAlert(alertBox);

  try {
    const { stats, results } = await get("/api/v1/legacy/results");

    document.getElementById("statTotal").textContent = stats.total;
    document.getElementById("statAssigned").textContent = stats.assigned || 0;
    document.getElementById("statUnassignable").textContent = stats.marked_unassignable || 0;
    document.getElementById("statPending").textContent =
      stats.total - (stats.assigned || 0) - (stats.marked_unassignable || 0);

    if (results.length === 0) {
      messageRow(resultsBody, 5, "No hay resultados históricos importados.");
      return;
    }

    resultsBody.replaceChildren(...results.map(resultRow));
  } catch (error) {
    showAlert(alertBox, error.message);
    messageRow(resultsBody, 5, "No se pudo cargar el histórico.");
  }
}

/* ---------------- Asociación ---------------- */

function openAssign(result) {
  currentResult = result;
  hideAlert(assignAlert);

  document.getElementById("assignSubtitle").textContent =
    `Registro de "${result.studentName}" del ${formatDate(result.submittedAt, { withTime: false })}.`;

  searchInput.value = "";
  candidatesBody.replaceChildren();
  assignDialog.showModal();
  searchInput.focus();
}

async function searchCandidates(query) {
  if (query.length < 2) {
    candidatesBody.replaceChildren();
    return;
  }

  try {
    const candidates = await get(`/api/v1/legacy/candidates?q=${encodeURIComponent(query)}`);

    if (candidates.length === 0) {
      messageRow(candidatesBody, 2, "Sin coincidencias.");
      return;
    }

    candidatesBody.replaceChildren(
      ...candidates.map((candidate) =>
        el("tr", {}, [
          el("td", {}, [
            el("div", { text: candidate.fullName }),
            el("div", { class: "muted", text: candidate.email })
          ]),
          el("td", {}, [
            el("button", {
              class: "btn small primary",
              type: "button",
              text: "Asociar",
              onClick: () => assign(candidate.id)
            })
          ])
        ])
      )
    );
  } catch (error) {
    showAlert(assignAlert, error.message);
  }
}

searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  const query = searchInput.value.trim();
  searchTimer = setTimeout(() => searchCandidates(query), 250);
});

async function assign(studentId) {
  try {
    await post("/api/v1/legacy/reconcile", { resultId: currentResult.id, studentId });
    assignDialog.close();
    await loadResults();
  } catch (error) {
    showAlert(assignAlert, error.message, "error", error.details);
  }
}

document.getElementById("markUnassignableBtn").addEventListener("click", async () => {
  try {
    await post("/api/v1/legacy/reconcile", { resultId: currentResult.id, studentId: null });
    assignDialog.close();
    await loadResults();
  } catch (error) {
    showAlert(assignAlert, error.message, "error", error.details);
  }
});

async function clearAssignment(result) {
  try {
    await post(`/api/v1/legacy/reconcile/${result.id}/clear`);
    await loadResults();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

assignDialog.querySelector("[data-close]").addEventListener("click", () => assignDialog.close());

/* ---------------- Arranque ---------------- */

const user = await requireSession();
renderTopbar(document.getElementById("topbar"), { user, active: "historico" });
await loadResults();
