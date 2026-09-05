import { url } from "../base.js";
import { get, post, put, del } from "../api.js";
import {
  el,
  td,
  badge,
  showAlert,
  hideAlert,
  busy,
  messageRow,
  copyToClipboard,
  renderTopbar,
  requireSession,
  onPageRestore
} from "../ui.js";

const courseId = Number(window.location.pathname.split("/").pop());

const alertBox = document.getElementById("alert");
const groupsBody = document.getElementById("groupsBody");
const groupDialog = document.getElementById("groupDialog");
const groupForm = document.getElementById("groupForm");
const groupAlert = document.getElementById("groupAlert");

let editingGroupId = null;
let currentCourse = null;

/* ---------------- Render ---------------- */

function groupRow(group) {
  const codeCell = el("td", {}, [
    el("code", { class: "inline", text: group.enrollCode }),
    el("button", {
      class: "btn small",
      type: "button",
      text: "Copiar",
      style: "margin-left:.5rem",
      onClick: async (event) => {
        const ok = await copyToClipboard(group.enrollCode);
        event.currentTarget.textContent = ok ? "Copiado" : "Error";
        setTimeout(() => {
          event.currentTarget.textContent = "Copiar";
        }, 1500);
      }
    })
  ]);

  const actions = el("td", {}, [
    el("div", { class: "btn-row" }, [
      el("a", {
        class: "btn small",
        href: url(`/docente/grupos/${group.id}`),
        text: "Estudiantes"
      }),
      el("button", {
        class: "btn small",
        type: "button",
        text: "Editar",
        onClick: () => openGroupDialog(group)
      }),
      el("button", {
        class: "btn small",
        type: "button",
        text: "Nuevo código",
        onClick: () => regenerateCode(group)
      }),
      el("button", {
        class: "btn small danger",
        type: "button",
        text: "Eliminar",
        onClick: () => deleteGroup(group)
      })
    ])
  ]);

  return el("tr", {}, [
    td(group.name),
    codeCell,
    el("td", {}, group.enrollOpen ? badge("Abierta", "ok") : badge("Cerrada", "off")),
    td(group.studentCount, "numeric"),
    actions
  ]);
}

async function loadCourse() {
  hideAlert(alertBox);

  try {
    const course = await get(`/api/v1/courses/${courseId}`);
    currentCourse = course;

    document.title = `${course.name} | Panel docente`;
    document.getElementById("courseName").textContent = course.name;
    document.getElementById("courseMeta").textContent =
      `${course.code} · ${course.termName} · escala ${course.gradeScaleMin}–${course.gradeScaleMax}, ` +
      `aprueba con ${course.passingGrade}`;

    if (course.groups.length === 0) {
      messageRow(groupsBody, 5, "Aún no hay grupos. Crea el primero para generar su código.");
      return;
    }

    groupsBody.replaceChildren(...course.groups.map(groupRow));
  } catch (error) {
    showAlert(alertBox, error.message);
    messageRow(groupsBody, 5, "No se pudo cargar la materia.");
  }
}

/* ---------------- Acciones ---------------- */

const courseDialog = document.getElementById("courseDialog");
const courseForm = document.getElementById("courseForm");
const courseAlert = document.getElementById("courseAlert");

function openCourseDialog() {
  if (!currentCourse) return;
  hideAlert(courseAlert);

  document.getElementById("courseCode").value = currentCourse.code;
  document.getElementById("courseFormName").value = currentCourse.name;
  document.getElementById("courseDescription").value = currentCourse.description || "";
  document.getElementById("courseScaleMin").value = currentCourse.gradeScaleMin;
  document.getElementById("courseScaleMax").value = currentCourse.gradeScaleMax;
  document.getElementById("coursePassingGrade").value = currentCourse.passingGrade;

  courseDialog.showModal();
}

document.getElementById("editCourseBtn").addEventListener("click", openCourseDialog);

courseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(courseAlert);

  const payload = {
    code: document.getElementById("courseCode").value.trim(),
    name: document.getElementById("courseFormName").value.trim(),
    description: document.getElementById("courseDescription").value.trim(),
    gradeScaleMin: Number(document.getElementById("courseScaleMin").value),
    gradeScaleMax: Number(document.getElementById("courseScaleMax").value),
    passingGrade: Number(document.getElementById("coursePassingGrade").value)
  };

  const restore = busy(document.getElementById("courseSaveBtn"));

  try {
    await put(`/api/v1/courses/${courseId}`, payload);
    courseDialog.close();
    await loadCourse();
  } catch (error) {
    showAlert(courseAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

function openGroupDialog(group = null) {
  editingGroupId = group ? group.id : null;
  hideAlert(groupAlert);

  document.getElementById("groupDialogTitle").textContent = group ? "Editar grupo" : "Nuevo grupo";
  document.getElementById("groupName").value = group ? group.name : "";
  document.getElementById("groupMax").value = group && group.maxStudents ? group.maxStudents : "";
  document.getElementById("groupOpen").checked = group ? group.enrollOpen : true;

  groupDialog.showModal();
}

/**
 * Elimina un grupo con sus matriculas.
 *
 * El aviso nombra cuantos estudiantes se van con el: el servidor solo rechaza
 * si hay intentos presentados, asi que un grupo con gente matriculada pero sin
 * evaluaciones SI se borra, y conviene que eso no sorprenda a nadie.
 */
async function deleteGroup(group) {
  const cuantos = Number(group.studentCount) || 0;
  const confirmed = window.confirm(
    `¿Eliminar el grupo "${group.name}"?\n\n` +
      (cuantos > 0
        ? `Se eliminaran tambien las ${cuantos} matricula(s) del grupo. Las cuentas de los ` +
          "estudiantes NO se borran: siguen en sus otras materias.\n\n"
        : "") +
      "Solo es posible si nadie ha presentado evaluaciones del grupo. Esta acción no se puede deshacer."
  );
  if (!confirmed) return;

  try {
    await del(`/api/v1/groups/${group.id}`);
    await loadCourse();
    showAlert(alertBox, `Grupo "${group.name}" eliminado.`, "success");
  } catch (error) {
    showAlert(alertBox, error.message, "error", error.details);
  }
}

async function regenerateCode(group) {
  const confirmed = window.confirm(
    `¿Generar un código nuevo para "${group.name}"?\n\n` +
      "El código actual dejará de funcionar. Úsalo si el anterior se filtró."
  );
  if (!confirmed) return;

  try {
    await post(`/api/v1/groups/${group.id}/regenerate-code`);
    await loadCourse();
    showAlert(alertBox, "Código regenerado. Comparte el nuevo en clase.", "success");
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

groupDialog.querySelector("[data-close]").addEventListener("click", () => groupDialog.close());

document.getElementById("newGroupBtn").addEventListener("click", () => openGroupDialog());

groupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(groupAlert);

  const maxValue = document.getElementById("groupMax").value.trim();
  const payload = {
    name: document.getElementById("groupName").value.trim(),
    enrollOpen: document.getElementById("groupOpen").checked,
    maxStudents: maxValue === "" ? null : Number(maxValue)
  };

  const restore = busy(document.getElementById("groupSaveBtn"));

  try {
    if (editingGroupId) await put(`/api/v1/groups/${editingGroupId}`, payload);
    else await post(`/api/v1/courses/${courseId}/groups`, payload);

    groupDialog.close();
    await loadCourse();
  } catch (error) {
    showAlert(groupAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

/* ---------------- Bancos de preguntas ---------------- */

const banksBody = document.getElementById("banksBody");
const bankDialog = document.getElementById("bankDialog");
const bankForm = document.getElementById("bankForm");
const bankAlert = document.getElementById("bankAlert");

let editingBankId = null;

function bankRow(bank) {
  return el("tr", {}, [
    td(bank.name),
    td(bank.questionCount, "numeric"),
    el("td", {}, [
      el("div", { class: "btn-row" }, [
        el("a", {
          class: "btn small",
          href: url(`/docente/bancos/${bank.id}`),
          text: "Abrir"
        }),
        el("button", {
          class: "btn small",
          type: "button",
          text: "Editar",
          onClick: () => openBankDialog(bank)
        }),
        el("button", {
          class: "btn small danger",
          type: "button",
          text: "Eliminar",
          onClick: () => deleteBank(bank)
        })
      ])
    ])
  ]);
}

async function loadBanks() {
  try {
    const banks = await get(`/api/v1/courses/${courseId}/banks`);

    if (banks.length === 0) {
      messageRow(banksBody, 3, "Sin bancos. Crea uno para empezar a escribir preguntas.");
      return;
    }

    banksBody.replaceChildren(...banks.map(bankRow));
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

function openBankDialog(bank = null) {
  editingBankId = bank ? bank.id : null;
  hideAlert(bankAlert);
  bankForm.reset();

  document.getElementById("bankDialogTitle").textContent =
    bank ? "Editar banco de preguntas" : "Nuevo banco de preguntas";
  document.getElementById("bankSaveBtn").textContent = bank ? "Guardar" : "Crear";

  if (bank) {
    document.getElementById("bankName").value = bank.name;
    document.getElementById("bankDescription").value = bank.description || "";
  }

  bankDialog.showModal();
}

async function deleteBank(bank) {
  const confirmed = window.confirm(
    `¿Eliminar el banco "${bank.name}"?\n\n` +
    "Solo puedes eliminarlo si no tiene preguntas. Esta acción no se puede deshacer."
  );
  if (!confirmed) return;

  try {
    await del(`/api/v1/banks/${bank.id}`);
    await loadBanks();
    showAlert(alertBox, `Banco "${bank.name}" eliminado.`, "success");
  } catch (error) {
    showAlert(alertBox, error.message, "error", error.details);
  }
}

document.getElementById("newBankBtn").addEventListener("click", () => openBankDialog());

bankForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(bankAlert);

  const payload = {
    name: document.getElementById("bankName").value.trim(),
    description: document.getElementById("bankDescription").value.trim()
  };

  const restore = busy(document.getElementById("bankSaveBtn"));

  try {
    if (editingBankId) {
      await put(`/api/v1/banks/${editingBankId}`, payload);
      bankDialog.close();
      await loadBanks();
    } else {
      const bank = await post(`/api/v1/courses/${courseId}/banks`, payload);
      bankDialog.close();
      window.location.href = url(`/docente/bancos/${bank.id}`);
    }
  } catch (error) {
    showAlert(bankAlert, error.message, "error", error.details);
    restore();
  }
});

/* ---------------- Evaluaciones ---------------- */

const assessmentsBody = document.getElementById("assessmentsBody");
const assessmentDialog = document.getElementById("assessmentDialog");
const assessmentForm = document.getElementById("assessmentForm");
const assessmentAlert = document.getElementById("assessmentAlert");

const ASSESSMENT_STATUS = {
  draft: ["Borrador", "off"],
  scheduled: ["Programada", "off"],
  open: ["Abierta", "ok"],
  closed: ["Cerrada", "warn"],
  archived: ["Archivada", "off"]
};

async function loadAssessments() {
  try {
    const assessments = await get(`/api/v1/courses/${courseId}/assessments`);

    if (assessments.length === 0) {
      messageRow(assessmentsBody, 5, "Sin evaluaciones todavía.");
      return;
    }

    assessmentsBody.replaceChildren(
      ...assessments.map((a) => {
        const [label, kind] = ASSESSMENT_STATUS[a.status] || [a.status, "off"];

        return el("tr", {}, [
          td(a.title),
          el("td", {}, badge(label, kind)),
          td(a.groupName || "Todos"),
          td(a.submittedCount || 0, "numeric"),
          el("td", {}, [
            el("div", { class: "btn-row" }, [
              el("a", {
                class: "btn small",
                href: url(`/docente/evaluaciones/${a.id}`),
                text: "Configurar"
              }),
              el("a", {
                class: "btn small",
                href: url(`/docente/monitor/${a.id}`),
                text: "Monitorear"
              })
            ])
          ])
        ]);
      })
    );
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

document.getElementById("newAssessmentBtn").addEventListener("click", async () => {
  hideAlert(assessmentAlert);
  assessmentForm.reset();

  const course = await get(`/api/v1/courses/${courseId}`);
  document.getElementById("aGroup").replaceChildren(
    el("option", { value: "", text: "Todos los grupos" }),
    ...course.groups.map((g) => el("option", { value: g.id, text: g.name }))
  );

  assessmentDialog.showModal();
});

assessmentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(assessmentAlert);

  const groupValue = document.getElementById("aGroup").value;
  const restore = busy(document.getElementById("assessmentSaveBtn"));

  try {
    const created = await post(`/api/v1/courses/${courseId}/assessments`, {
      title: document.getElementById("aTitle").value.trim(),
      durationMinutes: Number(document.getElementById("aDuration").value),
      courseGroupId: groupValue ? Number(groupValue) : null,
      kind: "quiz"
    });
    assessmentDialog.close();
    window.location.href = url(`/docente/evaluaciones/${created.id}`);
  } catch (error) {
    showAlert(assessmentAlert, error.message, "error", error.details);
    restore();
  }
});

for (const dialog of [bankDialog, assessmentDialog, courseDialog]) {
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
}

/* ---------------- Arranque ---------------- */

const user = await requireSession();
renderTopbar(document.getElementById("topbar"), { user, active: "materias" });

document.getElementById("rubricsLink").href = url(`/docente/rubricas/${courseId}`);
document.getElementById("diagnosticLink").href = url(`/docente/diagnostico/${courseId}`);
document.getElementById("gradebookLink").href = url(`/docente/libro/${courseId}`);
await loadCourse();
await loadBanks();
await loadAssessments();
onPageRestore(() => {
  loadCourse();
  loadBanks();
  loadAssessments();
});
