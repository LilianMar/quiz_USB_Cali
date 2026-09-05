import { url } from "../base.js";
import { get, post, put, del, fetchCsrfToken } from "../api.js";
import {
  el,
  td,
  badge,
  showAlert,
  hideAlert,
  busy,
  messageRow,
  renderTopbar,
  requireSession
} from "../ui.js";
import { renderMath } from "../math.js";

const bankId = Number(window.location.pathname.split("/").pop());

const alertBox = document.getElementById("alert");
const questionsBody = document.getElementById("questionsBody");

const questionDialog = document.getElementById("questionDialog");
const questionForm = document.getElementById("questionForm");
const questionAlert = document.getElementById("questionAlert");
const optionsList = document.getElementById("optionsList");

const importDialog = document.getElementById("importDialog");
const importForm = document.getElementById("importForm");
const importAlert = document.getElementById("importAlert");

let editingId = null;

const TYPE_LABEL = {
  multiple_choice: "Selección múltiple",
  true_false: "V / F",
  numeric: "Numérica",
  parametric: "Paramétrica"
};

const DIFFICULTY_KIND = { facil: "ok", medio: "off", dificil: "warn" };

/* ---------------- Render ---------------- */

function questionRow(question, index) {
  const actions = el("td", {}, [
    el("div", { class: "btn-row" }, [
      el("button", {
        class: "btn small",
        type: "button",
        text: "Editar",
        onClick: () => openDialog(question)
      }),
      el("button", {
        class: "btn small danger",
        type: "button",
        text: "Eliminar",
        onClick: () => removeQuestion(question)
      })
    ])
  ]);

  // Si el enunciado tiene LaTeX se muestra completo para que KaTeX pueda
  // renderizarlo; si no, se trunca a 90 caracteres.
  const hasLatex = question.stem && /\\\(|\\\[/.test(question.stem);
  const summary = question.stem
    ? hasLatex
      ? question.stem
      : question.stem.length > 90
        ? `${question.stem.slice(0, 90)}…`
        : question.stem
    : `⚙ Generador: ${question.generatorKey || "(sin definir)"}`;

  const stemCell = el("td", { text: summary });

  return el("tr", {}, [
    td(index + 1, "numeric"),
    stemCell,
    td(TYPE_LABEL[question.type] || question.type),
    el("td", {}, badge(question.difficulty, DIFFICULTY_KIND[question.difficulty] || "off")),
    td(question.topic || "—"),
    actions
  ]);
}

async function loadBank() {
  hideAlert(alertBox);

  try {
    const data = await get(`/api/v1/banks/${bankId}/questions`);

    document.title = `${data.bank.name} | Panel docente`;
    document.getElementById("bankName").textContent = data.bank.name;
    document.getElementById("bankMeta").textContent =
      `${data.questions.length} pregunta(s) activa(s)`;

    const courseLink = document.getElementById("courseLink");
    courseLink.href = url(`/docente/materias/${data.bank.courseId}`);
    courseLink.textContent = "Materia";

    if (data.questions.length === 0) {
      messageRow(questionsBody, 6, "El banco está vacío. Crea o importa preguntas.");
      return;
    }

    questionsBody.replaceChildren(...data.questions.map(questionRow));

    // Renderiza las expresiones LaTeX en todas las celdas de enunciado de golpe.
    for (const cell of questionsBody.querySelectorAll("td:nth-child(2)")) {
      renderMath(cell);
    }
  } catch (error) {
    showAlert(alertBox, error.message);
    messageRow(questionsBody, 6, "No se pudo cargar el banco.");
  }
}

/* ---------------- Opciones del formulario ---------------- */

function optionRow(option = { label: "", isCorrect: false }) {
  const radio = el("input", {
    type: "radio",
    name: "correctOption",
    checked: option.isCorrect
  });

  const input = el("input", {
    type: "text",
    maxlength: "500",
    placeholder: "Texto de la opción",
    value: option.label
  });

  const row = el("div", { class: "btn-row", style: "margin-bottom:.5rem;align-items:center" }, [
    radio,
    input,
    el("button", {
      class: "btn small danger",
      type: "button",
      text: "×",
      onClick: () => {
        if (optionsList.children.length > 2) row.remove();
      }
    })
  ]);

  input.style.flex = "1";
  return row;
}

function readOptions() {
  return [...optionsList.children].map((row) => ({
    label: row.querySelector('input[type="text"]').value.trim(),
    isCorrect: row.querySelector('input[type="radio"]').checked
  }));
}

function setOptions(options) {
  optionsList.replaceChildren(
    ...(options.length ? options : [{ label: "", isCorrect: true }, { label: "", isCorrect: false }])
      .map(optionRow)
  );
}

document.getElementById("addOptionBtn").addEventListener("click", () => {
  if (optionsList.children.length < 10) optionsList.appendChild(optionRow());
});

function syncTypeSections() {
  const type = document.getElementById("qType").value;
  const isParametric = type === "parametric";

  document.getElementById("parametricSection").hidden = !isParametric;
  document.getElementById("stemSection").hidden = isParametric;
  document.getElementById("optionsSection").hidden = isParametric || type === "numeric";
  document.getElementById("numericSection").hidden = isParametric || type !== "numeric";

  if (type === "true_false" && optionsList.children.length !== 2) {
    setOptions([
      { label: "Verdadero", isCorrect: true },
      { label: "Falso", isCorrect: false }
    ]);
  }
}

document.getElementById("qType").addEventListener("change", syncTypeSections);

/* ---------------- Generadores paramétricos ---------------- */

const generatorSelect = document.getElementById("qGenerator");
const previewBox = document.getElementById("previewBox");

async function loadGenerators() {
  try {
    const families = await get("/api/v1/generators");

    generatorSelect.replaceChildren(
      ...families.map((family) =>
        el(
          "optgroup",
          { label: family.label },
          family.generators.map((g) => el("option", { value: g.key, text: g.label }))
        )
      )
    );
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

/**
 * Muestra tres ejemplos del generador elegido.
 *
 * Con ítems paramétricos no existe «la» pregunta que revisar antes de publicar:
 * existe una familia. Esta vista es el equivalente a revisar el enunciado.
 */
async function previewGenerator() {
  const key = generatorSelect.value;
  if (!key) return;

  previewBox.replaceChildren(document.createTextNode("Generando…"));

  try {
    const { samples } = await get(`/api/v1/generators/${encodeURIComponent(key)}/preview`);

    previewBox.replaceChildren(
      ...samples.map((sample, index) =>
        el("div", { style: "margin-bottom:1rem;padding-bottom:1rem;border-bottom:1px solid var(--border)" }, [
          el("div", { class: "course-code", text: `Ejemplo ${index + 1} · ${sample.topic}` }),
          el("div", { class: "preview-stem", style: "font-weight:600;margin:.3rem 0", text: sample.stem }),
          sample.isNumeric
            ? el("div", { text: `Respuesta: ${sample.correct}` })
            : el(
                "ul",
                { style: "margin:.3rem 0;padding-left:1.2rem" },
                sample.options.map((option) =>
                  el("li", {
                    class: "preview-option",
                    text: option === sample.correct ? `${option}  ✓` : String(option),
                    style: option === sample.correct ? "font-weight:600;color:var(--success)" : ""
                  })
                )
              ),
          el("div", { class: "muted preview-explanation", style: "font-size:.86rem;margin-top:.4rem", text: sample.explanation })
        ])
      )
    );
    for (const node of previewBox.querySelectorAll(".preview-stem, .preview-option, .preview-explanation")) {
      renderMath(node);
    }
  } catch (error) {
    previewBox.replaceChildren(document.createTextNode(error.message));
  }
}

document.getElementById("previewBtn").addEventListener("click", previewGenerator);
generatorSelect.addEventListener("change", previewGenerator);

/* ---------------- Diálogo ---------------- */

function openDialog(question = null) {
  editingId = question ? question.id : null;
  hideAlert(questionAlert);

  document.getElementById("questionDialogTitle").textContent = question
    ? "Editar pregunta"
    : "Nueva pregunta";

  document.getElementById("qStem").value = question ? question.stem : "";
  document.getElementById("qType").value = question ? question.type : "multiple_choice";
  document.getElementById("qDifficulty").value = question ? question.difficulty : "medio";
  document.getElementById("qPoints").value = question ? question.points : 1;
  document.getElementById("qTopic").value = question?.topic || "";
  document.getElementById("qGoal").value = question?.learningGoal || "";
  document.getElementById("qExplanation").value = question?.explanation || "";
  document.getElementById("qGenerator").value = question?.generatorKey || "";
  document.getElementById("qNumeric").value = question?.correctNumeric ?? "";
  document.getElementById("qTolerance").value = question?.numericTolerance ?? 0;

  setOptions(question ? question.options : []);
  syncTypeSections();

  questionDialog.showModal();
}

questionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(questionAlert);

  const type = document.getElementById("qType").value;

  const payload = {
    type,
    stem: document.getElementById("qStem").value.trim(),
    difficulty: document.getElementById("qDifficulty").value,
    points: Number(document.getElementById("qPoints").value),
    topic: document.getElementById("qTopic").value.trim(),
    learningGoal: document.getElementById("qGoal").value.trim(),
    explanation: document.getElementById("qExplanation").value.trim(),
    options: type === "numeric" || type === "parametric" ? [] : readOptions().filter((o) => o.label !== "")
  };

  if (type === "parametric") {
    payload.generatorKey = document.getElementById("qGenerator").value;
    payload.stem = "";
  }

  if (type === "numeric") {
    payload.correctNumeric = Number(document.getElementById("qNumeric").value);
    payload.numericTolerance = Number(document.getElementById("qTolerance").value) || 0;
  }

  const restore = busy(document.getElementById("questionSaveBtn"));

  try {
    if (editingId) await put(`/api/v1/questions/${editingId}`, payload);
    else await post(`/api/v1/banks/${bankId}/questions`, payload);

    questionDialog.close();
    await loadGenerators();
await loadBank();
  } catch (error) {
    showAlert(questionAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

async function removeQuestion(question) {
  const confirmed = window.confirm(
    "¿Eliminar esta pregunta?\n\n" +
      "Se desactiva, no se borra: los intentos ya presentados la siguen referenciando."
  );
  if (!confirmed) return;

  try {
    await del(`/api/v1/questions/${question.id}`);
    await loadBank();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

/* ---------------- Importación ---------------- */

document.getElementById("importFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (file) document.getElementById("importText").value = await file.text();
});

/**
 * Extrae el arreglo de preguntas tolerando los formatos que se usan en seeds/:
 * un arreglo suelto, o un objeto que lo envuelve en `questions`.
 */
function parseQuestions(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.questions)) return parsed.questions;
  } catch {
    // Cae al recorte por corchetes: tolera que peguen el archivo con basura
    // alrededor (un `const preguntas =` delante, por ejemplo).
  }

  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start < 0 || end < 0) throw new Error("No se encontró un arreglo JSON.");
  return JSON.parse(raw.slice(start, end + 1));
}

/** base64 de una cadena UTF-8 (btoa solo acepta latin-1). */
function toBase64Utf8(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const CHUNK = 0x8000; // no pasar de los argumentos que aguanta fromCharCode
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/**
 * Agrupa preguntas en lotes acotados a la vez por peso y por cantidad.
 *
 * El peso se mide sobre el JSON real de cada pregunta en vez de contar ítems:
 * un banco con explicaciones largas y LaTeX pesa mucho más por pregunta que uno
 * de verdadero/falso, y lo que puede reventar el body-parser es el peso.
 *
 * El tope de cantidad es igual de necesario porque importQuestionsSchema
 * rechaza los lotes de más de 500 preguntas: sin él, un corpus de ítems cortos
 * cabría de sobra en el presupuesto de bytes y aun así lo tumbaría el esquema.
 */
function buildBatches(questions, maxBytes, maxCount) {
  const batches = [];
  let current = [];
  let size = 0;

  for (const question of questions) {
    const weight = new TextEncoder().encode(JSON.stringify(question)).length + 1;
    const full = size + weight > maxBytes || current.length >= maxCount;

    if (current.length > 0 && full) {
      batches.push(current);
      current = [];
      size = 0;
    }

    current.push(question);
    size += weight;
  }

  if (current.length > 0) batches.push(current);
  return batches;
}

/**
 * Envía un lote, partiéndolo por la mitad si el servidor o la red lo rechazan.
 *
 * Si un lote falla se reintenta en mitades hasta llegar a la pregunta suelta;
 * así un solo ítem problemático se reporta como error puntual en vez de tumbar
 * la importación completa del corpus.
 */
async function importBatch(batch, report, onProgress) {
  try {
    const { report: batchReport } = await post(`/api/v1/banks/${bankId}/questions/import`, {
      questionsB64: toBase64Utf8(JSON.stringify(batch))
    });

    report.imported += batchReport.imported;
    report.errors.push(...batchReport.errors);
    if (batchReport.warnings) report.warnings.push(...batchReport.warnings);
    onProgress(batch.length);
  } catch (error) {
    if (batch.length === 1) {
      const stem = String(batch[0]?.question ?? "(sin enunciado)").slice(0, 60);
      report.errors.push(`"${stem}…": ${error.message}`);
      onProgress(1);
      return;
    }

    const middle = Math.ceil(batch.length / 2);
    await importBatch(batch.slice(0, middle), report, onProgress);
    await importBatch(batch.slice(middle), report, onProgress);
  }
}

importForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(importAlert);

  const raw = document.getElementById("importText").value.trim();

  let questions;
  try {
    questions = parseQuestions(raw);
  } catch (error) {
    showAlert(importAlert, `No se pudo leer el JSON: ${error.message}`);
    return;
  }

  if (questions.length === 0) {
    showAlert(importAlert, "El archivo no contiene preguntas.");
    return;
  }

  const saveBtn = document.getElementById("importSaveBtn");
  const restore = busy(saveBtn, "Importando...");

  // El cuerpo va en base64 (ver decodeImportPayload en banks.routes.js), así
  // que el límite ya no es el WAF sino el body-parser (2 MB) y el tope de 500
  // preguntas del esquema. Se deja el lote en 300 KB —unos 400 KB codificado— y
  // 200 preguntas: muy por debajo de ambos, y la barra de progreso avanza de
  // forma visible en corpus grandes.
  const batches = buildBatches(questions, 300 * 1024, 200);
  const report = { imported: 0, errors: [], warnings: [] };

  let done = 0;
  const onProgress = (n) => {
    done += n;
    saveBtn.textContent = `Importando… ${Math.round((done / questions.length) * 100)}%`;
  };

  try {
    for (const batch of batches) {
      await importBatch(batch, report, onProgress);
    }

    importDialog.close();
    await loadBank();

    const hasErrors = report.errors.length > 0;
    const hasWarnings = report.warnings.length > 0;

    const details = [
      ...(hasErrors ? [`Errores (${report.errors.length}):`, ...report.errors] : []),
      ...(hasWarnings
        ? [
            `Advertencias de LaTeX (${report.warnings.length}): las expresiones matemáticas sin \\(…\\) se verán como texto plano en el quiz.`,
            ...report.warnings
          ]
        : [])
    ];

    showAlert(
      alertBox,
      `${report.imported} pregunta(s) importada(s).${hasErrors || hasWarnings ? " Revisa los detalles." : ""}`,
      hasErrors ? "warning" : hasWarnings ? "warning" : "success",
      details.length ? details : null
    );
  } catch (error) {
    showAlert(importAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

for (const dialog of [questionDialog, importDialog]) {
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
}

/* ---------------- Eliminar banco ---------------- */

document.getElementById("deleteBankBtn").addEventListener("click", async () => {
  const data = await get(`/api/v1/banks/${bankId}/questions`).catch(() => null);
  const name = data?.bank?.name ?? "este banco";
  const count = data?.questions?.length ?? 0;

  const msg =
    count > 0
      ? `¿Eliminar el banco "${name}" y sus ${count} pregunta(s)?\n\n` +
        "Solo es posible si ninguna pregunta ha sido usada en intentos registrados. Esta acción no se puede deshacer."
      : `¿Eliminar el banco "${name}"?\n\nEsta acción no se puede deshacer.`;

  if (!window.confirm(msg)) return;

  try {
    await del(`/api/v1/banks/${bankId}`);
    const courseId = data?.bank?.courseId;
    window.location.href = url(courseId ? `/docente/materias/${courseId}` : "/docente");
  } catch (error) {
    showAlert(alertBox, error.message, "error");
  }
});

document.getElementById("newQuestionBtn").addEventListener("click", () => openDialog());
document.getElementById("importBtn").addEventListener("click", () => {
  hideAlert(importAlert);
  importForm.reset();
  // Renueva el token CSRF al abrir el dialogo para evitar rechazos por token obsoleto.
  fetchCsrfToken();
  importDialog.showModal();
});

/* ---------------- Arranque ---------------- */

const user = await requireSession();
renderTopbar(document.getElementById("topbar"), { user, active: "materias" });
await loadBank();
