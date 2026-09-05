import { url } from "../base.js";
import { get, post, del } from "../api.js";
import {
  el,
  td,
  badge,
  showAlert,
  hideAlert,
  busy,
  messageRow,
  formatDate,
  copyToClipboard,
  renderTopbar,
  requireSession
} from "../ui.js";

const groupId = Number(window.location.pathname.split("/").pop());

const alertBox = document.getElementById("alert");
const studentsBody = document.getElementById("studentsBody");

const addDialog = document.getElementById("addDialog");
const addForm = document.getElementById("addForm");
const addAlert = document.getElementById("addAlert");

const importDialog = document.getElementById("importDialog");
const importForm = document.getElementById("importForm");
const importAlert = document.getElementById("importAlert");

const credentialsDialog = document.getElementById("credentialsDialog");
const credentialsBody = document.getElementById("credentialsBody");

let currentGroup = null;
let lastCredentials = [];

/* ---------------- Render ---------------- */

function studentRow(student) {
  const statusCell = el("td", {}, [
    student.enrollmentStatus === "active"
      ? badge("Matriculado", "ok")
      : badge("Retirado", "off")
  ]);

  const actions = el("td", {}, [
    el("div", { class: "btn-row" }, [
      el("button", {
        class: "btn small",
        type: "button",
        text: "Restablecer clave",
        onClick: () => issueReset(student)
      }),
      student.enrollmentStatus === "active"
        ? el("button", {
            class: "btn small danger",
            type: "button",
            text: "Retirar",
            onClick: () => setEnrollment(student, "withdraw")
          })
        : el("button", {
            class: "btn small",
            type: "button",
            text: "Reactivar",
            onClick: () => setEnrollment(student, "reactivate")
          }),
      el("button", {
        class: "btn small danger",
        type: "button",
        text: "Eliminar",
        onClick: () => deleteEnrollment(student)
      })
    ])
  ]);

  return el("tr", {}, [
    td(student.fullName),
    td(student.email),
    td(student.documentId || "—"),
    statusCell,
    td(student.lastLoginAt ? formatDate(student.lastLoginAt) : "Nunca"),
    actions
  ]);
}

async function loadGroup() {
  hideAlert(alertBox);

  try {
    const data = await get(`/api/v1/groups/${groupId}/students`);
    currentGroup = data.group;

    document.title = `${data.group.name} | Panel docente`;
    document.getElementById("groupName").textContent = data.group.name;
    document.getElementById("groupMeta").textContent = data.group.courseName;
    document.getElementById("enrollCode").textContent = data.group.enrollCode;

    const courseLink = document.getElementById("courseLink");
    courseLink.href = url(`/docente/materias/${data.group.courseId}`);
    courseLink.textContent = data.group.courseName;

    const active = data.students.filter((s) => s.enrollmentStatus === "active");
    document.getElementById("statActive").textContent = active.length;
    document.getElementById("statNeverEntered").textContent = active.filter(
      (s) => !s.lastLoginAt
    ).length;

    if (data.students.length === 0) {
      messageRow(
        studentsBody,
        6,
        "Nadie se ha matriculado todavía. Comparte el código o importa la lista."
      );
      return;
    }

    studentsBody.replaceChildren(...data.students.map(studentRow));
  } catch (error) {
    showAlert(alertBox, error.message);
    messageRow(studentsBody, 6, "No se pudo cargar la lista.");
  }
}

/* ---------------- Acciones ---------------- */

async function setEnrollment(student, action) {
  const verb = action === "withdraw" ? "retirar" : "reactivar";
  if (!window.confirm(`¿Seguro que quieres ${verb} a ${student.fullName}?`)) return;

  try {
    await post(`/api/v1/enrollments/${student.enrollmentId}/${action}`);
    await loadGroup();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

/**
 * Elimina la matricula del estudiante en este grupo.
 *
 * El aviso distingue explicitamente de "Retirar" porque son cosas distintas y
 * la diferencia importa: eliminar es para deshacer una matricula equivocada, no
 * para dar de baja a alguien que ya presento. Si tiene intentos, el servidor lo
 * rechaza y dice que use "Retirar".
 */
async function deleteEnrollment(student) {
  const confirmed = window.confirm(
    `¿Eliminar la matrícula de ${student.fullName} en este grupo?\n\n` +
      "Su cuenta NO se borra: sigue existiendo y en sus otras materias.\n\n" +
      'Si ya presentó evaluaciones, usa "Retirar" en vez de esto: conserva sus notas.'
  );
  if (!confirmed) return;

  try {
    await del(`/api/v1/enrollments/${student.enrollmentId}`);
    await loadGroup();
    showAlert(alertBox, `${student.fullName} ya no figura en este grupo.`, "success");
  } catch (error) {
    showAlert(alertBox, error.message, "error", error.details);
  }
}

async function issueReset(student) {
  try {
    const data = await post(`/api/v1/students/${student.id}/password-reset`);

    showCredentials([
      {
        fullName: data.student.fullName,
        email: data.student.email,
        temporaryPassword: data.token
      }
    ]);
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

function showCredentials(entries) {
  lastCredentials = entries;

  credentialsBody.replaceChildren(
    ...entries.map((entry) =>
      el("tr", {}, [
        td(entry.fullName),
        td(entry.email),
        el("td", {}, el("code", { class: "inline", text: entry.temporaryPassword }))
      ])
    )
  );

  credentialsDialog.showModal();
}

document.getElementById("copyCredentialsBtn").addEventListener("click", async (event) => {
  const text = lastCredentials
    .map((c) => `${c.fullName}\t${c.email}\t${c.temporaryPassword}`)
    .join("\n");
  const ok = await copyToClipboard(text);
  event.currentTarget.textContent = ok ? "Copiado" : "No se pudo copiar";
  setTimeout(() => {
    event.currentTarget.textContent = "Copiar todas";
  }, 1500);
});

document.getElementById("copyCodeBtn").addEventListener("click", async (event) => {
  const ok = await copyToClipboard(currentGroup.enrollCode);
  event.currentTarget.textContent = ok ? "Copiado" : "No se pudo copiar";
  setTimeout(() => {
    event.currentTarget.textContent = "Copiar código";
  }, 1500);
});

document.getElementById("copyLinkBtn").addEventListener("click", async (event) => {
  const link = `${window.location.origin}/registro?codigo=${currentGroup.enrollCode}`;
  const ok = await copyToClipboard(link);
  event.currentTarget.textContent = ok ? "Copiado" : "No se pudo copiar";
  setTimeout(() => {
    event.currentTarget.textContent = "Copiar enlace de registro";
  }, 1500);
});

/* ---------------- Alta manual ---------------- */

for (const dialog of [addDialog, importDialog, credentialsDialog]) {
  for (const button of dialog.querySelectorAll("[data-close]")) {
    button.addEventListener("click", () => dialog.close());
  }
}

document.getElementById("addStudentBtn").addEventListener("click", () => {
  hideAlert(addAlert);
  addForm.reset();
  addDialog.showModal();
});

addForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(addAlert);

  const payload = {
    fullName: document.getElementById("addName").value.trim(),
    email: document.getElementById("addEmail").value.trim(),
    documentId: document.getElementById("addDocument").value.trim()
  };

  const restore = busy(document.getElementById("addSaveBtn"));

  try {
    const data = await post(`/api/v1/groups/${groupId}/students`, payload);
    addDialog.close();
    await loadGroup();

    if (data.temporaryPassword) {
      showCredentials([
        {
          fullName: data.student.fullName,
          email: data.student.email,
          temporaryPassword: data.temporaryPassword
        }
      ]);
    } else {
      showAlert(alertBox, `${data.student.fullName} quedó matriculado.`, "success");
    }
  } catch (error) {
    showAlert(addAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

/* ---------------- Importación CSV ---------------- */

document.getElementById("importBtn").addEventListener("click", () => {
  hideAlert(importAlert);
  importForm.reset();
  importDialog.showModal();
});

document.getElementById("csvFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  document.getElementById("csvText").value = await file.text();
});

importForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(importAlert);

  const csv = document.getElementById("csvText").value.trim();
  if (!csv) {
    showAlert(importAlert, "Selecciona un archivo o pega el contenido.");
    return;
  }

  const restore = busy(document.getElementById("importSaveBtn"), "Importando...");

  try {
    const { report } = await post(`/api/v1/groups/${groupId}/students/import`, { csv });

    importDialog.close();
    await loadGroup();

    const summary =
      `${report.created.length} cuenta(s) creada(s), ` +
      `${report.enrolled.length} matriculada(s), ` +
      `${report.skipped.length} omitida(s).`;

    showAlert(
      alertBox,
      summary,
      report.errors.length ? "warning" : "success",
      report.errors.length ? report.errors : null
    );

    if (report.created.length) showCredentials(report.created);
  } catch (error) {
    showAlert(importAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

/* ---------------- Arranque ---------------- */

const user = await requireSession();
renderTopbar(document.getElementById("topbar"), { user, active: "materias" });
await loadGroup();
