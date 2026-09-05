import { get, post, put } from "../api.js";
import { el, td, badge, showAlert, hideAlert, busy, messageRow, renderTopbar, requireSession } from "../ui.js";
import { url } from "../base.js";

/**
 * Editor de rúbricas (Fase 3).
 *
 * Los puntos se trabajan en la escala que la docente prefiera —sobre 10, sobre
 * 20— y el servidor los escala solos a la del curso. Es deliberado: obligar a
 * pensar en quintos al repartir «Planteamiento 2, Desarrollo 4» convertiría una
 * tarea de un minuto en aritmética innecesaria.
 */

const courseId = Number(window.location.pathname.split("/").pop());

const alertBox = document.getElementById("alert");
const editorAlert = document.getElementById("editorAlert");
const editorCard = document.getElementById("editorCard");
const criteriaBody = document.getElementById("criteriaBody");

let rubrics = [];
let criteria = [];
let editingId = null;

/** La rúbrica de PLAN.md §16.2, lista para usar. */
const EXAMPLE = {
  name: "Procedimiento matemático",
  description: "Rúbrica general para verificar el desarrollo hecho a mano.",
  criteria: [
    { name: "Planteamiento", maxPoints: 2, description: "Identifica datos, incógnitas y estrategia adecuada" },
    { name: "Desarrollo algebraico", maxPoints: 4, description: "Aplica correctamente las operaciones y propiedades" },
    { name: "Justificación", maxPoints: 2, description: "Explica los pasos con lenguaje matemático apropiado" },
    { name: "Notación y orden", maxPoints: 2, description: "Escritura clara, notación correcta, resultado destacado" }
  ]
};

/* ---------------- Lista ---------------- */

function renderList() {
  const list = document.getElementById("rubricList");

  if (rubrics.length === 0) {
    list.replaceChildren(
      el("p", { class: "empty", text: "Todavía no tienes rúbricas. Empieza por la de ejemplo." })
    );
    return;
  }

  list.replaceChildren(
    ...rubrics.map((r) => {
      const row = el("div", {
        class: "card",
        style: "margin: 0.6rem 0; padding: 0.8rem 1rem; cursor: pointer"
      });

      row.appendChild(
        el("div", { style: "display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap" }, [
          el("b", { text: r.name }),
          ...(r.isTemplate ? [badge("Plantilla", "ok")] : [])
        ])
      );
      row.appendChild(
        el("p", {
          class: "hint",
          style: "margin:0.25rem 0 0",
          text: `${r.criteriaCount} criterio(s) · ${r.totalPoints} puntos`
        })
      );

      row.addEventListener("click", () => edit(r.id));
      return row;
    })
  );
}

/* ---------------- Editor ---------------- */

function criterionRow(criterion, index) {
  const nameInput = el("input", {
    type: "text",
    maxlength: "120",
    value: criterion.name || "",
    onInput: (e) => {
      criteria[index].name = e.target.value;
    }
  });

  const descInput = el("input", {
    type: "text",
    maxlength: "500",
    value: criterion.description || "",
    onInput: (e) => {
      criteria[index].description = e.target.value;
    }
  });

  const pointsInput = el("input", {
    type: "number",
    min: "0.5",
    step: "0.5",
    style: "max-width: 6rem",
    value: String(criterion.maxPoints ?? 1),
    onInput: (e) => {
      criteria[index].maxPoints = Number(e.target.value);
      renderTotal();
    }
  });

  return el("tr", {}, [
    el("td", {}, [nameInput]),
    el("td", {}, [descInput]),
    el("td", { class: "numeric" }, [pointsInput]),
    el("td", {}, [
      el("button", {
        class: "btn small danger",
        type: "button",
        text: "Quitar",
        onClick: () => {
          criteria.splice(index, 1);
          renderCriteria();
        }
      })
    ])
  ]);
}

function renderTotal() {
  const total = criteria.reduce((sum, c) => sum + (Number(c.maxPoints) || 0), 0);
  document.getElementById("totalPoints").textContent = String(Math.round(total * 100) / 100);
}

function renderCriteria() {
  if (criteria.length === 0) {
    messageRow(criteriaBody, 4, "Sin criterios. Añade al menos uno.");
  } else {
    criteriaBody.replaceChildren(...criteria.map(criterionRow));
  }
  renderTotal();
}

function openEditor(rubric) {
  hideAlert(editorAlert);
  editingId = rubric ? rubric.id : null;

  document.getElementById("editorTitle").textContent = rubric ? "Editar rúbrica" : "Nueva rúbrica";
  document.getElementById("rName").value = rubric ? rubric.name : "";
  document.getElementById("rDescription").value = rubric ? rubric.description || "" : "";
  document.getElementById("rTemplate").checked = rubric ? rubric.isTemplate : false;

  criteria = rubric
    ? rubric.criteria.map((c) => ({ name: c.name, description: c.description, maxPoints: c.maxPoints }))
    : [{ name: "", description: "", maxPoints: 1 }];

  renderCriteria();
  editorCard.hidden = false;
  editorCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function edit(id) {
  try {
    const rubric = await get(`/api/v1/rubricas/${id}`);
    openEditor(rubric);
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

document.getElementById("newBtn").addEventListener("click", () => openEditor(null));
document.getElementById("cancelBtn").addEventListener("click", () => {
  editorCard.hidden = true;
});

document.getElementById("exampleBtn").addEventListener("click", () => {
  openEditor(null);
  document.getElementById("rName").value = EXAMPLE.name;
  document.getElementById("rDescription").value = EXAMPLE.description;
  document.getElementById("rTemplate").checked = true;
  criteria = EXAMPLE.criteria.map((c) => ({ ...c }));
  renderCriteria();
});

document.getElementById("addCriterionBtn").addEventListener("click", () => {
  criteria.push({ name: "", description: "", maxPoints: 1 });
  renderCriteria();
});

document.getElementById("rubricForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(editorAlert);

  const limpios = criteria.filter((c) => c.name.trim() !== "");
  if (limpios.length === 0) {
    showAlert(editorAlert, "Añade al menos un criterio con nombre.", "error");
    return;
  }

  const payload = {
    name: document.getElementById("rName").value.trim(),
    description: document.getElementById("rDescription").value.trim(),
    isTemplate: document.getElementById("rTemplate").checked,
    criteria: limpios.map((c) => ({
      name: c.name.trim(),
      description: (c.description || "").trim(),
      maxPoints: Number(c.maxPoints)
    }))
  };

  const restore = busy(document.getElementById("saveBtn"));

  try {
    if (editingId) {
      await put(`/api/v1/rubricas/${editingId}`, payload);
    } else {
      await post(`/api/v1/courses/${courseId}/rubricas`, payload);
    }
    editorCard.hidden = true;
    await load();
    showAlert(alertBox, "Rúbrica guardada.", "success");
  } catch (error) {
    showAlert(editorAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

/* ---------------- Arranque ---------------- */

async function load() {
  rubrics = await get(`/api/v1/courses/${courseId}/rubricas`);
  renderList();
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
