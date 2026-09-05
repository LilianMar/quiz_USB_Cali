import { get, post, del } from "../api.js";
import { el, badge, showAlert, hideAlert, busy, renderTopbar, requireSession } from "../ui.js";
import { url } from "../base.js";

/**
 * Revisión del borrador diagnóstico (Fase 4).
 *
 * Es el paso que la herramienta original no tenía, y la razón por la que existe
 * este módulo en vez de un botón de «generar y aplicar».
 *
 * Cada pregunta se puede editar en el sitio —enunciado, tema, opciones, cuál es
 * la correcta— y marcar como revisada. **Solo lo revisado se publica**: las que
 * queden sin mirar se quedan fuera, y la pantalla lo dice antes de publicar, no
 * después.
 */

const bankId = Number(window.location.pathname.split("/").pop());
const alertBox = document.getElementById("alert");
const publishAlert = document.getElementById("publishAlert");
const dialog = document.getElementById("publishDialog");

let data = null;
let courseId = null;

/* ---------------- Progreso ---------------- */

function renderProgress() {
  const s = data.summary;
  document.getElementById("progress").replaceChildren(
    ...[
      ["Preguntas", s.total],
      ["Revisadas", s.reviewed],
      ["Sin revisar", s.total - s.reviewed]
    ].map(([label, value]) =>
      el("div", { class: "stat" }, [
        el("div", { class: "value", text: String(value) }),
        el("div", { class: "label", text: label })
      ])
    )
  );
}

/* ---------------- Una pregunta ---------------- */

function questionCard(question, index) {
  const card = el("div", {
    class: "card",
    style: `margin:0.7rem 0; padding:1rem 1.1rem; ${
      question.reviewed ? "" : "border-left:3px solid var(--warning);"
    }`
  });

  card.appendChild(
    el("div", { style: "display:flex;align-items:center;gap:0.6rem;margin-bottom:0.6rem" }, [
      el("span", { class: "hint", text: `${index + 1}.` }),
      question.reviewed ? badge("Revisada", "ok") : badge("Sin revisar", "warn")
    ])
  );

  /* Enunciado */
  const stem = el("textarea", { rows: "2", maxlength: "2000" });
  stem.value = question.stem;
  card.appendChild(el("div", { class: "field" }, [el("label", { text: "Enunciado" }), stem]));

  /* Tema */
  const topic = el("input", { type: "text", maxlength: "120", value: question.topic || "" });
  card.appendChild(
    el("div", { class: "field" }, [
      el("label", { text: "Tema" }),
      topic,
      el("p", {
        class: "hint",
        text: "El reporte agrupa por este campo. Un tema claro es lo que hace útil el diagnóstico."
      })
    ])
  );

  /* Opciones */
  const inputs = [];
  const options = el("div", { class: "field" }, [el("label", { text: "Opciones" })]);

  for (const option of question.options) {
    const radio = el("input", {
      type: "radio",
      name: `correct-${question.id}`,
      checked: option.isCorrect
    });
    const label = el("input", { type: "text", maxlength: "500", value: option.label });

    inputs.push({ radio, label });

    options.appendChild(
      el(
        "label",
        {
          class: "checkbox",
          style: "align-items:center; gap:0.6rem; margin-bottom:0.35rem"
        },
        [radio, label]
      )
    );
  }

  options.appendChild(
    el("p", { class: "hint", text: "Marca el círculo de la opción correcta." })
  );
  card.appendChild(options);

  /* Acciones */
  const saveBtn = el("button", {
    class: "btn primary small",
    type: "button",
    text: question.reviewed ? "Guardar cambios" : "Marcar como revisada"
  });

  saveBtn.addEventListener("click", async () => {
    hideAlert(alertBox);
    const restore = busy(saveBtn);

    try {
      await post(`/api/v1/diagnosticos/preguntas/${question.id}/revisar`, {
        stem: stem.value.trim(),
        topic: topic.value.trim(),
        options: inputs.map((i) => ({
          label: i.label.value.trim(),
          isCorrect: i.radio.checked
        }))
      });
      await load();
    } catch (error) {
      showAlert(alertBox, error.message, "error", error.details);
      restore();
    }
  });

  const dropBtn = el("button", {
    class: "btn small danger",
    type: "button",
    text: "Descartar",
    onClick: async () => {
      try {
        await del(`/api/v1/diagnosticos/preguntas/${question.id}`);
        await load();
      } catch (error) {
        showAlert(alertBox, error.message);
      }
    }
  });

  card.appendChild(el("div", { class: "btn-row" }, [saveBtn, dropBtn]));
  return card;
}

function renderQuestions() {
  const list = document.getElementById("questionList");

  if (data.questions.length === 0) {
    list.replaceChildren(el("p", { class: "empty", text: "Este borrador está vacío." }));
    return;
  }

  // Las sin revisar primero: son las que exigen atención.
  const ordered = [...data.questions].sort((a, b) => Number(a.reviewed) - Number(b.reviewed));
  list.replaceChildren(...ordered.map(questionCard));
}

/* ---------------- Aceptar todas ---------------- */

document.getElementById("reviewAllBtn").addEventListener("click", async () => {
  const pendientes = data.questions.filter((q) => !q.reviewed);
  if (pendientes.length === 0) {
    showAlert(alertBox, "Ya están todas revisadas.", "success");
    return;
  }

  const restore = busy(document.getElementById("reviewAllBtn"), "Aceptando...");

  try {
    // Sin cuerpo: se aceptan tal como están, sin editar.
    for (const q of pendientes) {
      await post(`/api/v1/diagnosticos/preguntas/${q.id}/revisar`, {});
    }
    await load();
    showAlert(
      alertBox,
      `${pendientes.length} pregunta(s) aceptadas sin cambios. Conviene leerlas igual.`,
      "warning"
    );
  } catch (error) {
    showAlert(alertBox, error.message);
  } finally {
    restore();
  }
});

/* ---------------- Publicar ---------------- */

document.getElementById("publishBtn").addEventListener("click", async () => {
  hideAlert(publishAlert);

  const sinRevisar = data.summary.total - data.summary.reviewed;
  document.getElementById("publishHint").textContent =
    sinRevisar > 0
      ? `Se publicarán ${data.summary.reviewed} pregunta(s). Las ${sinRevisar} sin revisar quedarán fuera.`
      : `Se publicarán las ${data.summary.reviewed} preguntas revisadas.`;

  document.getElementById("pTitle").value = data.bank.name.replace(/^Diagnóstico · /, "Diagnóstico de ");

  try {
    const course = await get(`/api/v1/courses/${courseId}`);
    document.getElementById("pGroup").replaceChildren(
      el("option", { value: "", text: "Todos los grupos" }),
      ...course.groups.map((g) => el("option", { value: g.id, text: g.name }))
    );
  } catch {
    // Sin grupos cargados se publica para toda la materia: es el valor por
    // defecto correcto y no vale la pena bloquear por esto.
  }

  dialog.showModal();
});

document.getElementById("cancelPublishBtn").addEventListener("click", () => dialog.close());

document.getElementById("confirmPublishBtn").addEventListener("click", async () => {
  hideAlert(publishAlert);
  const restore = busy(document.getElementById("confirmPublishBtn"), "Publicando...");

  const group = document.getElementById("pGroup").value;

  try {
    const result = await post(`/api/v1/diagnosticos/${bankId}/publicar`, {
      title: document.getElementById("pTitle").value.trim(),
      courseGroupId: group ? Number(group) : null
    });

    dialog.close();
    window.location.href = url(`/docente/evaluaciones/${result.assessmentId}`);
  } catch (error) {
    showAlert(publishAlert, error.message, "error", error.details);
    restore();
  }
});

/* ---------------- Carga ---------------- */

async function load() {
  data = await get(`/api/v1/diagnosticos/${bankId}`);
  courseId = data.bank.courseId;

  document.getElementById("title").textContent = data.bank.name;
  document.getElementById("meta").textContent = data.bank.description || "";
  document.getElementById("backLink").href = url(`/docente/diagnostico/${courseId}`);

  renderProgress();
  renderQuestions();
}

async function init() {
  const user = await requireSession();
  renderTopbar(document.getElementById("topbar"), { user });

  try {
    await load();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

init();
