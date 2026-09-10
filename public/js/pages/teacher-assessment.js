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
  renderTopbar,
  requireSession,
  onPageRestore
} from "../ui.js";

const assessmentId = Number(window.location.pathname.split("/").pop());

const alertBox = document.getElementById("alert");
const configAlert = document.getElementById("configAlert");
const rulesBody = document.getElementById("rulesBody");

let assessment = null;
let rules = [];
let topicsByBank = new Map();
let banks = [];

const STATUS_KIND = { draft: "off", open: "ok", closed: "warn", archived: "off" };
const STATUS_LABEL = {
  draft: "Borrador",
  scheduled: "Programada",
  open: "Abierta",
  closed: "Cerrada",
  archived: "Archivada"
};

/* ---------------- Render ---------------- */

function ruleRow(rule, index) {
  const short = rule.available < rule.count;

  return el("tr", {}, [
    td(rule.bankName || banks.find((b) => b.id === rule.bankId)?.name || `Banco ${rule.bankId}`),
    td(rule.topic || "Todos"),
    td(rule.difficulty || "Cualquiera"),
    td(rule.count, "numeric"),
    el("td", { class: "numeric" }, [
      short
        ? badge(`${rule.available} — insuficiente`, "danger")
        : el("span", { text: String(rule.available ?? "—") })
    ]),
    el("td", {}, [
      el("button", {
        class: "btn small danger",
        type: "button",
        text: "Quitar",
        onClick: () => {
          rules.splice(index, 1);
          saveContent();
        }
      })
    ])
  ]);
}

function renderRules() {
  if (rules.length === 0) {
    messageRow(rulesBody, 6, "Sin reglas. Añade una para que la evaluación tenga preguntas.");
    return;
  }
  rulesBody.replaceChildren(...rules.map(ruleRow));
}

/** Trae (y cachea) los temas del banco elegido, para el selector de "Tema". */
async function loadTopicsForBank(bankId) {
  const ruleTopic = document.getElementById("ruleTopic");
  if (!bankId) {
    ruleTopic.replaceChildren(el("option", { value: "", text: "Todos los temas" }));
    return [];
  }

  if (!topicsByBank.has(bankId)) {
    const data = await get(`/api/v1/banks/${bankId}/questions`);
    topicsByBank.set(bankId, data.topics || []);
  }

  const topics = topicsByBank.get(bankId);
  ruleTopic.replaceChildren(
    el("option", { value: "", text: "Todos los temas" }),
    ...topics.map((t) => el("option", { value: t, text: t }))
  );
  return topics;
}

function renderHeader() {
  document.title = `${assessment.title} | Panel docente`;
  document.getElementById("assessmentTitle").textContent = assessment.title;

  const meta = document.getElementById("assessmentMeta");
  meta.replaceChildren(
    badge(STATUS_LABEL[assessment.status] || assessment.status, STATUS_KIND[assessment.status]),
    document.createTextNode(
      ` · ${assessment.durationMinutes || "—"} min · ${assessment.submittedCount || 0} entregada(s)`
    )
  );

  const courseLink = document.getElementById("courseLink");
  courseLink.href = url(`/docente/materias/${assessment.courseId}`);
  courseLink.textContent = "Materia";

  document.getElementById("monitorLink").href = url(`/docente/monitor/${assessment.id}`);
  document.getElementById("analyticsLink").href = url(`/docente/analitica/${assessment.id}`);

  // El enlace de sustentacion solo aparece si la evaluacion la exige: si no,
  // lleva a una pantalla que no puede hacer nada.
  const defenseLink = document.getElementById("defenseLink");
  defenseLink.hidden = !assessment.requiresDefense;
  defenseLink.href = url(`/docente/sustentacion/${assessment.id}`);

  // Calificar solo tiene sentido en manual o hibrida: en un quiz puro la nota
  // ya la calculo el servidor y no hay procedimiento que revisar.
  const gradingLink = document.getElementById("gradingLink");
  gradingLink.hidden = !["manual", "hybrid"].includes(assessment.kind);
  gradingLink.href = url(`/docente/calificar/${assessment.id}`);

  // El reporte diagnostico agrega por tema; en un quiz normal no aplica.
  const diagReportLink = document.getElementById("diagReportLink");
  diagReportLink.hidden = assessment.kind !== "diagnostic";
  diagReportLink.href = url(`/docente/diagnostico/reporte/${assessment.id}`);

  const openBtn = document.getElementById("openBtn");
  const closeBtn = document.getElementById("closeBtn");
  const publishBtn = document.getElementById("publishBtn");

  openBtn.hidden = assessment.status === "open";
  closeBtn.hidden = assessment.status !== "open";
  openBtn.textContent = assessment.status === "closed" ? "Reabrir" : "Abrir";

  // Botón "Publicar resultados": solo visible cuando está cerrada y show_feedback es after_close
  if (publishBtn) {
    const isClosed = assessment.status === "closed";
    const needsPublish = assessment.showFeedback === "after_close";
    const alreadyPublished = Boolean(assessment.results_published_at);
    publishBtn.hidden = !(isClosed && needsPublish);
    publishBtn.textContent = alreadyPublished ? "Ocultar resultados" : "Publicar resultados";
    publishBtn.className = alreadyPublished ? "btn" : "btn primary";
  }

  // Botón exportar CSV: visible cuando hay datos (open o closed, no draft)
  const exportBtn = document.getElementById("exportCsvBtn");
  if (exportBtn) {
    const hasData = assessment.status === "open" || assessment.status === "closed";
    exportBtn.hidden = !hasData;
    exportBtn.href = url(`/api/v1/assessments/${assessmentId}/export-csv`);
  }
}

function fillConfig() {
  document.getElementById("cTitle").value = assessment.title;
  document.getElementById("cInstructions").value = assessment.instructions || "";
  document.getElementById("cDuration").value = assessment.durationMinutes || 30;
  document.getElementById("cAttempts").value = assessment.maxAttempts;
  document.getElementById("cFeedback").value = assessment.showFeedback;
  document.getElementById("cViolations").value = assessment.maxViolations;
  document.getElementById("cWeight").value = assessment.weightInCourse;
  document.getElementById("cShuffleQ").checked = assessment.shuffleQuestions;
  document.getElementById("cShuffleO").checked = assessment.shuffleOptions;
  document.getElementById("cAllowBack").checked = assessment.allowBack;
  document.getElementById("cDefense").checked = assessment.requiresDefense;
  document.getElementById("cDeclaration").checked = assessment.requireDeclaration;
  document.getElementById("cWatermark").value = assessment.watermarkMode || "visible";
  document.getElementById("cCanary").value = String(assessment.canaryCount ?? 0);
  document.getElementById("cSeb").checked = assessment.requireSeb;
  document.getElementById("cKind").value = assessment.kind;
  document.getElementById("cAnswerWeight").value = Math.round(assessment.answerWeight * 100);
  document.getElementById("cMissingPolicy").value = assessment.missingProcedurePolicy;
  document.getElementById("cRubric").value = String(assessment.rubricId ?? "");
  document.getElementById("rubricLink").href = url(`/docente/rubricas/${assessment.courseId}`);
  syncKind();

  renderSebBox();
  // La identificacion de fugas solo tiene sentido con marca invisible activa.
  document.getElementById("leakCard").hidden = assessment.watermarkMode !== "both";

  const locked = assessment.status === "open";
  for (const field of document.querySelectorAll("#configForm input, #configForm select, #configForm textarea")) {
    field.disabled = locked;
  }
  document.getElementById("saveConfigBtn").disabled = locked;

  if (locked) {
    showAlert(
      configAlert,
      "La evaluación está abierta: la configuración no se puede cambiar mientras haya intentos en curso.",
      "warning"
    );
  } else {
    hideAlert(configAlert);
  }
}

/* ---------------- Carga ---------------- */

async function loadAll() {
  hideAlert(alertBox);

  try {
    assessment = await get(`/api/v1/assessments/${assessmentId}`);
    rules = assessment.rules.map((r) => ({
      bankId: r.bankId,
      bankName: r.bankName,
      difficulty: r.difficulty,
      topic: r.topic,
      count: r.count,
      available: r.available
    }));

    banks = await get(`/api/v1/courses/${assessment.courseId}/banks`);
    const rubrics = await get(`/api/v1/courses/${assessment.courseId}/rubricas`);

    document.getElementById("cRubric").replaceChildren(
      el("option", { value: "", text: "Sin rúbrica (nota directa)" }),
      ...rubrics.map((r) =>
        el("option", { value: r.id, text: `${r.name} (${r.totalPoints} pts)` })
      )
    );
    const course = await get(`/api/v1/courses/${assessment.courseId}`);

    document.getElementById("ruleBank").replaceChildren(
      ...banks.map((b) => el("option", { value: b.id, text: `${b.name} (${b.questionCount})` }))
    );
    await loadTopicsForBank(banks[0]?.id ?? null);

    document.getElementById("cGroup").replaceChildren(
      el("option", { value: "", text: "Todos los grupos" }),
      ...course.groups.map((g) =>
        el("option", {
          value: g.id,
          text: g.name,
          selected: g.id === assessment.courseGroupId
        })
      )
    );

    renderHeader();
    renderRules();
    fillConfig();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

/* ---------------- Acciones ---------------- */

/** @returns {Promise<boolean>} si el guardado tuvo éxito. */
async function saveContent() {
  try {
    await put(`/api/v1/assessments/${assessmentId}/content`, {
      questions: [],
      rules: rules.map((r) => ({
        bankId: r.bankId,
        difficulty: r.difficulty || null,
        topic: r.topic || null,
        count: r.count
      }))
    });
    await loadAll();
    return true;
  } catch (error) {
    // loadAll() empieza con hideAlert(): si se llama antes de mostrar el
    // error, se borra a si mismo. Por eso va despues, no antes.
    await loadAll();
    showAlert(alertBox, error.message, "error", error.details);
    return false;
  }
}

document.getElementById("ruleBank").addEventListener("change", (event) => {
  const bankId = Number(event.target.value) || null;
  loadTopicsForBank(bankId);
});

document.getElementById("addRuleBtn").addEventListener("click", () => {
  const bankId = Number(document.getElementById("ruleBank").value);
  if (!bankId) {
    showAlert(alertBox, "Primero crea un banco de preguntas en la materia.", "warning");
    return;
  }

  rules.push({
    bankId,
    difficulty: document.getElementById("ruleDifficulty").value || null,
    topic: document.getElementById("ruleTopic").value || null,
    count: Number(document.getElementById("ruleCount").value)
  });

  saveContent();
});

/**
 * Cuando se abre el <details> del generador, carga los temas del banco
 * seleccionado y los muestra con checkboxes.
 */
const ruleGeneratorDetails = document.getElementById("ruleGeneratorDetails");
const genTopicsSection = document.getElementById("genTopicsSection");
const genTopicsList = document.getElementById("genTopicsList");
const genTopicsLoading = document.getElementById("genTopicsLoading");
const genTopicsEmpty = document.getElementById("genTopicsEmpty");

async function refreshGenTopics() {
  const bankId = Number(document.getElementById("ruleBank").value);

  genTopicsSection.hidden = true;
  genTopicsEmpty.hidden = true;
  genTopicsLoading.hidden = !bankId;

  if (!bankId) return;

  const topics = await loadTopicsForBank(bankId);

  genTopicsLoading.hidden = true;

  if (topics.length === 0) {
    genTopicsEmpty.hidden = false;
    return;
  }

  genTopicsList.replaceChildren(
    ...topics.map((topic) => {
      const id = `genTopic_${CSS.escape(topic)}`;
      const checkbox = el("input", { type: "checkbox", id, value: topic, checked: true });
      const label = el("label", { for: id, text: topic, style: "cursor:pointer;user-select:none" });
      return el("div", { style: "display:flex;align-items:center;gap:.5rem" }, [checkbox, label]);
    })
  );

  genTopicsSection.hidden = false;
}

ruleGeneratorDetails.addEventListener("toggle", () => {
  if (ruleGeneratorDetails.open) refreshGenTopics();
});

// Actualiza la lista si el banco cambia mientras el <details> está abierto.
document.getElementById("ruleBank").addEventListener("change", () => {
  if (ruleGeneratorDetails.open) refreshGenTopics();
});

document.getElementById("genSelectAll").addEventListener("click", () => {
  for (const cb of genTopicsList.querySelectorAll("input[type=checkbox]")) cb.checked = true;
});
document.getElementById("genSelectNone").addEventListener("click", () => {
  for (const cb of genTopicsList.querySelectorAll("input[type=checkbox]")) cb.checked = false;
});

const genAllLevels = document.getElementById("genAllLevels");
const genDiffFields = document.getElementById("genDiffFields");
const genAllCountField = document.getElementById("genAllCountField");

genAllLevels.addEventListener("change", () => {
  const all = genAllLevels.checked;
  // display:contents no tiene propiedad hidden útil; usamos style.display directamente.
  genDiffFields.style.display = all ? "none" : "contents";
  genAllCountField.hidden = !all;
});

/**
 * Arma, de un tirón, una regla por cada tema seleccionado del banco y por cada
 * dificultad con cantidad > 0.
 */
document.getElementById("generateRulesBtn").addEventListener("click", async () => {
  const bankId = Number(document.getElementById("ruleBank").value);
  if (!bankId) {
    showAlert(alertBox, "Primero elige un banco.", "warning");
    return;
  }

  const allLevels = genAllLevels.checked;

  let counts;
  if (allLevels) {
    const n = Number(document.getElementById("genAllCount").value) || 0;
    if (n <= 0) {
      showAlert(alertBox, "Pon una cantidad mayor que cero.", "warning");
      return;
    }
    counts = { "": n }; // clave vacía = sin filtro de dificultad
  } else {
    counts = {
      facil: Number(document.getElementById("genFacil").value) || 0,
      medio: Number(document.getElementById("genMedio").value) || 0,
      dificil: Number(document.getElementById("genDificil").value) || 0
    };
    if (Object.values(counts).every((n) => n <= 0)) {
      showAlert(alertBox, "Pon una cantidad mayor que cero en al menos una dificultad.", "warning");
      return;
    }
  }

  // Temas seleccionados via checkboxes; si no hay lista visible, usa todos.
  const checkedBoxes = [...genTopicsList.querySelectorAll("input[type=checkbox]:checked")];
  let selectedTopics;

  if (genTopicsSection.hidden || checkedBoxes.length === 0) {
    selectedTopics = await loadTopicsForBank(bankId);
  } else {
    selectedTopics = checkedBoxes.map((cb) => cb.value);
  }

  if (selectedTopics.length === 0) {
    showAlert(alertBox, "Ese banco no tiene temas asignados a sus preguntas todavía.", "warning");
    return;
  }

  for (const topic of selectedTopics) {
    for (const [difficulty, count] of Object.entries(counts)) {
      if (count > 0) rules.push({ bankId, difficulty: difficulty || null, topic, count });
    }
  }

  const ok = await saveContent();
  if (ok) {
    showAlert(
      alertBox,
      `Se agregaron reglas para ${selectedTopics.length} tema(s).`,
      "success"
    );
  }
});

document.getElementById("configForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(configAlert);

  const groupValue = document.getElementById("cGroup").value;

  const payload = {
    title: document.getElementById("cTitle").value.trim(),
    instructions: document.getElementById("cInstructions").value.trim(),
    courseGroupId: groupValue ? Number(groupValue) : null,
    durationMinutes: Number(document.getElementById("cDuration").value),
    maxAttempts: Number(document.getElementById("cAttempts").value),
    showFeedback: document.getElementById("cFeedback").value,
    maxViolations: Number(document.getElementById("cViolations").value),
    weightInCourse: Number(document.getElementById("cWeight").value),
    shuffleQuestions: document.getElementById("cShuffleQ").checked,
    shuffleOptions: document.getElementById("cShuffleO").checked,
    allowBack: document.getElementById("cAllowBack").checked,
    oneItemAtATime: true,
    requiresDefense: document.getElementById("cDefense").checked,

    /* Entorno y disuasion (Fase 2D) */
    requireDeclaration: document.getElementById("cDeclaration").checked,
    watermarkMode: document.getElementById("cWatermark").value,
    canaryCount: Number(document.getElementById("cCanary").value),
    requireSeb: document.getElementById("cSeb").checked,

    /* Calificacion manual e hibrida (Fase 3) */
    kind: document.getElementById("cKind").value,
    rubricId: document.getElementById("cRubric").value
      ? Number(document.getElementById("cRubric").value)
      : null,
    ...answerWeights()
  };

  const restore = busy(document.getElementById("saveConfigBtn"));

  try {
    await put(`/api/v1/assessments/${assessmentId}`, payload);
    await loadAll();
    showAlert(alertBox, "Configuración guardada.", "success");
  } catch (error) {
    showAlert(configAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

/* ---------------- Entorno y disuasión (Fase 2D) ---------------- */

function renderSebBox() {
  const box = document.getElementById("sebBox");
  box.hidden = !assessment.requireSeb;
  if (assessment.requireSeb) {
    document.getElementById("sebDownloadBtn").href =
      url(`/api/v1/assessments/${assessmentId}/seb-config`);
  }
}

document.getElementById("cSeb").addEventListener("change", (event) => {
  // Se refleja al instante, pero el archivo solo existe tras guardar: sin
  // guardar no hay clave, y descargar un .seb sin clave es descargar nada.
  const box = document.getElementById("sebBox");
  box.hidden = !event.target.checked || !assessment.requireSeb;
});

document.getElementById("cWatermark").addEventListener("change", (event) => {
  document.getElementById("leakCard").hidden = event.target.value !== "both";
});

document.getElementById("sebRotateBtn").addEventListener("click", async () => {
  const restore = busy(document.getElementById("sebRotateBtn"));
  try {
    const data = await post(`/api/v1/assessments/${assessmentId}/seb-key`);
    showAlert(configAlert, data.warning, "warning");
  } catch (error) {
    showAlert(configAlert, error.message, "error");
  } finally {
    restore();
  }
});

document.getElementById("leakBtn").addEventListener("click", async () => {
  const leakAlert = document.getElementById("leakAlert");
  const result = document.getElementById("leakResult");
  hideAlert(leakAlert);
  result.replaceChildren();

  const text = document.getElementById("leakText").value;
  if (text.trim().length < 10) {
    showAlert(leakAlert, "Pega el texto que quieres identificar.", "error");
    return;
  }

  const restore = busy(document.getElementById("leakBtn"));
  try {
    const data = await post(`/api/v1/assessments/${assessmentId}/identificar-fuga`, { text });

    if (data.matches.length === 0) {
      showAlert(leakAlert, data.note || "Sin coincidencias.", "warning");
    } else {
      result.appendChild(
        el("p", {
          text:
            data.matches.length === 1
              ? `Salió de la sesión de ${data.matches[0].studentName}.`
              : `Coinciden ${data.matches.length} sesiones: ${data.matches
                  .map((m) => m.studentName)
                  .join(", ")}.`
        })
      );
      // El aviso se pinta SIEMPRE junto al resultado, no como nota al pie: es
      // lo que separa "de esta sesión salió" de "esta persona lo compartió".
      result.appendChild(el("p", { class: "hint", text: data.disclaimer }));
      if (data.note) result.appendChild(el("p", { class: "hint", text: data.note }));
    }
  } catch (error) {
    showAlert(leakAlert, error.message, "error");
  } finally {
    restore();
  }
});

/* ---------------- Tipo de evaluación (Fase 3) ---------------- */

/**
 * Los pesos se escriben en porcentaje y se envían en fracción.
 *
 * El servidor exige que sumen exactamente 1, así que el complemento se calcula
 * aquí en vez de pedir los dos: dos campos que deben sumar 100 son dos campos
 * que un día no suman 100.
 */
function answerWeights() {
  const pct = Math.min(100, Math.max(0, Number(document.getElementById("cAnswerWeight").value)));
  return {
    answerWeight: pct / 100,
    procedureWeight: (100 - pct) / 100,
    missingProcedurePolicy: document.getElementById("cMissingPolicy").value
  };
}

function syncKind() {
  const kind = document.getElementById("cKind").value;
  const manualOHibrida = kind === "manual" || kind === "hybrid";

  document.getElementById("rubricField").hidden = !manualOHibrida;
  document.getElementById("hybridFields").hidden = kind !== "hybrid";

  const pct = Number(document.getElementById("cAnswerWeight").value);
  document.getElementById("weightHint").textContent =
    `El procedimiento vale el ${100 - pct} %. ` +
    `Quien acierte sin mostrar el desarrollo obtendrá el ${pct} % de la nota.`;
}

document.getElementById("cKind").addEventListener("change", syncKind);
document.getElementById("cAnswerWeight").addEventListener("input", syncKind);

async function setStatus(status) {
  try {
    await post(`/api/v1/assessments/${assessmentId}/status`, { status });
    await loadAll();
    showAlert(
      alertBox,
      status === "open"
        ? "Evaluación abierta. Los estudiantes ya pueden presentarla."
        : "Evaluación cerrada. Los resultados quedan visibles según la retroalimentación configurada.",
      "success"
    );
  } catch (error) {
    showAlert(alertBox, error.message, "error", error.details);
  }
}

document.getElementById("openBtn").addEventListener("click", () => setStatus("open"));
document.getElementById("closeBtn").addEventListener("click", () => {
  if (window.confirm("¿Cerrar la evaluación? Los intentos en curso se enviarán automáticamente.\n\nLos resultados NO se mostrarán a los estudiantes hasta que presiones «Publicar resultados»."))
    setStatus("closed");
});

document.getElementById("publishBtn")?.addEventListener("click", async () => {
  const alreadyPublished = Boolean(assessment?.results_published_at);
  const action = alreadyPublished ? "unpublish-results" : "publish-results";
  const msg = alreadyPublished
    ? "¿Ocultar los resultados? Los estudiantes dejarán de verlos."
    : "¿Publicar los resultados? Los estudiantes podrán ver su nota y detalle.";
  if (!window.confirm(msg)) return;
  try {
    assessment = await post(`/api/v1/assessments/${assessmentId}/${action}`, {});
    renderHeader();
    showAlert(alertBox, alreadyPublished ? "Resultados ocultados." : "Resultados publicados.", "success");
  } catch (error) {
    showAlert(alertBox, error.message, "error");
  }
});

document.getElementById("deleteBtn").addEventListener("click", async () => {
  if (
    !window.confirm(
      `¿Eliminar la evaluación "${assessment?.title}"?\n\nSolo es posible si no tiene intentos registrados. Esta acción no se puede deshacer.`
    )
  )
    return;
  try {
    await del(`/api/v1/assessments/${assessmentId}`);
    window.location.href = url(`/docente/materias/${assessment.courseId}`);
  } catch (error) {
    showAlert(alertBox, error.message, "error", error.details);
  }
});

/* ---------------- Arranque ---------------- */

const user = await requireSession();
renderTopbar(document.getElementById("topbar"), { user, active: "materias" });
await loadAll();
onPageRestore(loadAll);
