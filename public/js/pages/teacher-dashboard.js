import { url } from "../base.js";
import { get, post } from "../api.js";
import {
  el,
  showAlert,
  hideAlert,
  busy,
  renderTopbar,
  requireSession,
  onPageRestore
} from "../ui.js";

const alertBox = document.getElementById("alert");
const coursesGrid = document.getElementById("courses");

const courseDialog = document.getElementById("courseDialog");
const courseForm = document.getElementById("courseForm");
const courseAlert = document.getElementById("courseAlert");
const courseTermSelect = document.getElementById("courseTerm");

const termDialog = document.getElementById("termDialog");
const termForm = document.getElementById("termForm");
const termAlert = document.getElementById("termAlert");

let terms = [];

/* ---------------- Carga ---------------- */

async function loadTerms() {
  terms = await get("/api/v1/terms");

  courseTermSelect.replaceChildren(
    ...terms.map((t) =>
      el("option", { value: t.id, text: `${t.code} — ${t.name}`, selected: Boolean(t.is_active) })
    )
  );
}

function courseCard(course) {
  const meta = [
    `${course.groupCount} grupo${course.groupCount === 1 ? "" : "s"}`,
    `${course.studentCount} estudiante${course.studentCount === 1 ? "" : "s"}`
  ].join(" · ");

  return el(
    "a",
    { class: "card course-card", href: url(`/docente/materias/${course.id}`) },
    [
      el("div", { class: "course-code", text: `${course.code} · ${course.termCode}` }),
      el("h3", { text: course.name }),
      el("div", { class: "meta", text: meta })
    ]
  );
}

async function loadCourses() {
  hideAlert(alertBox);

  try {
    const courses = await get("/api/v1/courses");

    if (courses.length === 0) {
      coursesGrid.replaceChildren(
        el("div", { class: "card empty" }, [
          el("h3", { text: "Aún no tienes materias" }),
          el("p", {
            text: "Crea un periodo académico y luego tu primera materia para empezar."
          })
        ])
      );
      return;
    }

    coursesGrid.replaceChildren(...courses.map(courseCard));
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

/* ---------------- Diálogos ---------------- */

for (const dialog of [courseDialog, termDialog]) {
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
}

document.getElementById("newCourseBtn").addEventListener("click", () => {
  if (terms.length === 0) {
    showAlert(
      alertBox,
      "Primero crea un periodo académico: toda materia pertenece a uno.",
      "warning"
    );
    return;
  }
  hideAlert(courseAlert);
  courseForm.reset();
  courseTermSelect.replaceChildren(
    ...terms.map((t) =>
      el("option", { value: t.id, text: `${t.code} — ${t.name}`, selected: Boolean(t.is_active) })
    )
  );
  courseDialog.showModal();
});

document.getElementById("newTermBtn").addEventListener("click", () => {
  hideAlert(termAlert);
  termForm.reset();
  termDialog.showModal();
});

courseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(courseAlert);

  const payload = {
    termId: Number(courseTermSelect.value),
    code: document.getElementById("courseCode").value.trim(),
    name: document.getElementById("courseName").value.trim(),
    description: document.getElementById("courseDescription").value.trim(),
    gradeScaleMin: Number(document.getElementById("scaleMin").value),
    gradeScaleMax: Number(document.getElementById("scaleMax").value),
    passingGrade: Number(document.getElementById("passingGrade").value)
  };

  const restore = busy(document.getElementById("courseSaveBtn"));

  try {
    await post("/api/v1/courses", payload);
    courseDialog.close();
    await loadCourses();
  } catch (error) {
    showAlert(courseAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

termForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(termAlert);

  const payload = {
    code: document.getElementById("termCode").value.trim(),
    name: document.getElementById("termName").value.trim(),
    startsOn: document.getElementById("termStart").value,
    endsOn: document.getElementById("termEnd").value,
    isActive: true
  };

  const restore = busy(document.getElementById("termSaveBtn"));

  try {
    await post("/api/v1/terms", payload);
    termDialog.close();
    await loadTerms();
    showAlert(alertBox, `Periodo "${payload.code}" creado.`, "success");
  } catch (error) {
    showAlert(termAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

/* ---------------- Arranque ---------------- */

const user = await requireSession();
renderTopbar(document.getElementById("topbar"), { user, active: "materias" });
await loadTerms();
await loadCourses();
onPageRestore(loadCourses);
