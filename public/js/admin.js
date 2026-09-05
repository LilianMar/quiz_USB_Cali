import { request, errorMessage } from "./api.js";
import { url } from "./base.js";

/**
 * Panel docente.
 *
 * Nota de seguridad: aqui NO se usa innerHTML con datos del servidor. La version
 * anterior construia las filas interpolando el nombre del estudiante en una
 * plantilla HTML, lo que permitia XSS almacenado: bastaba registrarse con el
 * nombre `<img src=x onerror=...>` para ejecutar codigo en el navegador de la
 * docente. Todo texto se inserta ahora con textContent.
 */

const approvalsBody = document.getElementById("approvalsBody");
const resultsBody = document.getElementById("resultsBody");
const refreshBtn = document.getElementById("refreshBtn");
const refreshApprovalsBtn = document.getElementById("refreshApprovalsBtn");
const pendingCount = document.getElementById("pendingCount");
const logoutBtn = document.getElementById("logoutBtn");
const tabBtns = document.querySelectorAll(".tab-btn");
const tabContents = document.querySelectorAll(".tab-content");

const STATUS_LABEL = {
  pending: "Pendiente",
  approved: "Aprobado",
  declined: "Declinado"
};

function handleUnauthorized() {
  window.location.href = url("/login");
}

function dateText(value) {
  if (!value) return "-";
  const date = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString();
}

/** Crea una fila con una sola celda de mensaje, ocupando todo el ancho. */
function messageRow(tbody, colspan, message) {
  tbody.replaceChildren();
  const tr = document.createElement("tr");
  const td = document.createElement("td");
  td.colSpan = colspan;
  td.textContent = message;
  tr.appendChild(td);
  tbody.appendChild(tr);
}

function cell(text) {
  const td = document.createElement("td");
  td.textContent = text;
  return td;
}

/* ---------------- Sesion ---------------- */

logoutBtn.addEventListener("click", async () => {
  try {
    const response = await request("/api/v1/auth/logout", { method: "POST" });
    if (response.ok) {
      window.location.href = url("/login");
      return;
    }
  } catch {
    // cae al redireccionamiento de abajo
  }
  handleUnauthorized();
});

/* ---------------- Pestanas ---------------- */

function switchTab(tabName, button) {
  tabContents.forEach((c) => c.classList.remove("active"));
  tabBtns.forEach((b) => {
    b.classList.remove("active");
    b.setAttribute("aria-selected", "false");
  });

  const panel = document.getElementById(tabName);
  if (panel) panel.classList.add("active");
  if (button) {
    button.classList.add("active");
    button.setAttribute("aria-selected", "true");
  }

  if (tabName === "approvals") loadApprovals();
  if (tabName === "results") loadResults();
}

tabBtns.forEach((btn) => {
  btn.addEventListener("click", (event) => {
    switchTab(event.currentTarget.dataset.tab, event.currentTarget);
  });
});

/* ---------------- Aprobaciones ---------------- */

async function decideStudent(studentId, action) {
  const endpoint = action === "approve" ? "/api/approve-student" : "/api/decline-student";

  try {
    const response = await request(endpoint, { method: "POST", body: { id: Number(studentId) } });

    if (response.status === 401) return handleUnauthorized();

    if (!response.ok) {
      window.alert(await errorMessage(response, "No se pudo completar la accion."));
      return;
    }

    loadApprovals();
  } catch {
    window.alert("Error de red.");
  }
}

// Delegacion de eventos: los botones se crean dinamicamente y la CSP no
// permite manejadores onclick en linea.
approvalsBody.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  decideStudent(button.dataset.id, button.dataset.action);
});

function approvalRow(student) {
  const tr = document.createElement("tr");
  tr.appendChild(cell(dateText(student.registeredAt)));
  tr.appendChild(cell(student.name));

  const statusTd = document.createElement("td");
  const badge = document.createElement("span");
  badge.className = `status-badge status-${student.status}`;
  badge.textContent = STATUS_LABEL[student.status] || student.status;
  statusTd.appendChild(badge);
  tr.appendChild(statusTd);

  const actionsTd = document.createElement("td");
  if (student.status === "pending") {
    const wrapper = document.createElement("div");
    wrapper.className = "action-buttons";

    for (const [action, label, className] of [
      ["approve", "Aceptar", "btn-approve"],
      ["decline", "Declinar", "btn-decline"]
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = className;
      button.dataset.action = action;
      button.dataset.id = student.id;
      button.textContent = label;
      wrapper.appendChild(button);
    }

    actionsTd.appendChild(wrapper);
  }
  tr.appendChild(actionsTd);

  return tr;
}

async function loadApprovals() {
  messageRow(approvalsBody, 4, "Cargando...");

  try {
    const response = await request("/api/pending-students");
    if (response.status === 401) return handleUnauthorized();

    const data = await response.json();

    if (!Array.isArray(data) || data.length === 0) {
      messageRow(approvalsBody, 4, "No hay solicitudes pendientes.");
      pendingCount.textContent = "0 pendientes";
      return;
    }

    pendingCount.textContent = `${data.filter((s) => s.status === "pending").length} pendiente(s)`;

    const rows = data
      .slice()
      .sort((a, b) => new Date(b.registeredAt) - new Date(a.registeredAt))
      .map(approvalRow);

    approvalsBody.replaceChildren(...rows);
  } catch {
    messageRow(approvalsBody, 4, "Error al cargar.");
  }
}

/* ---------------- Resultados ---------------- */

function resultRow(row) {
  const tr = document.createElement("tr");
  tr.appendChild(cell(dateText(row.submittedAt)));
  tr.appendChild(cell(row.name));
  tr.appendChild(cell(row.correctAnswers));
  tr.appendChild(cell(row.totalQuestions));
  tr.appendChild(cell(row.grade));
  tr.appendChild(cell(row.violations));
  return tr;
}

async function loadResults() {
  messageRow(resultsBody, 6, "Cargando...");

  try {
    const response = await request("/api/results");
    if (response.status === 401) return handleUnauthorized();

    const data = await response.json();

    if (!Array.isArray(data) || data.length === 0) {
      messageRow(resultsBody, 6, "Sin resultados por el momento.");
      return;
    }

    resultsBody.replaceChildren(...data.map(resultRow));
  } catch {
    messageRow(resultsBody, 6, "Error al cargar.");
  }
}

refreshBtn.addEventListener("click", loadResults);
refreshApprovalsBtn.addEventListener("click", loadApprovals);

loadApprovals();
