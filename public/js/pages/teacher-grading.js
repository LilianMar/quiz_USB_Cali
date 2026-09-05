import { get, post, del } from "../api.js";
import { el, showAlert, hideAlert, busy, renderTopbar, requireSession } from "../ui.js";
import { url } from "../base.js";
import { renderMath } from "../math.js";

/**
 * Pantalla de calificación manual e híbrida (Fase 3).
 *
 * ESTÁ DISEÑADA PARA NO PERDER RITMO. Calificar treinta procedimientos es una
 * tarea repetitiva de una hora larga, y cada clic de más se paga treinta veces.
 * De ahí las decisiones que parecen menores y no lo son:
 *
 *  - «Guardar y siguiente» avanza solo. No hay que volver a la lista.
 *  - ↑ y ↓ mueven entre estudiantes sin soltar el teclado.
 *  - La nota final se recalcula EN VIVO al escribir cada criterio, así que se
 *    ve el efecto antes de guardar.
 *  - La lista marca con un punto de color quién va calificado, quién publicado
 *    y a quién le falta el procedimiento.
 *
 * La nota final la calcula el SERVIDOR. Lo que se ve aquí mientras se escribe
 * es una previsualización; si difiriera del resultado guardado, manda el
 * servidor. Ver grading.routes.js.
 */

const assessmentId = Number(window.location.pathname.split("/").pop());

const alertBox = document.getElementById("alert");
const dAlert = document.getElementById("dAlert");
const detailCard = document.getElementById("detailCard");

let data = null;
let current = null;
let scores = new Map();
let pages = [];
let activePage = 0;

/* ---------------- Resumen ---------------- */

function renderSummary() {
  const s = data.summary;
  document.getElementById("summary").replaceChildren(
    ...[
      ["Estudiantes", s.total],
      ["Calificados", s.graded],
      ["Publicados", s.published],
      ["Sin procedimiento", s.without_procedure]
    ].map(([label, value]) =>
      el("div", { class: "stat" }, [
        el("div", { class: "value", text: String(value ?? 0) }),
        el("div", { class: "label", text: label })
      ])
    )
  );
}

/* ---------------- Lista de trabajo ---------------- */

function dotClass(g) {
  if (g.publishedAt) return "published";
  if (g.status === "graded") return "graded";
  if (data.assessment.kind === "hybrid" && !g.attachmentCount) return "missing";
  return "";
}

function renderList() {
  const list = document.getElementById("studentList");

  if (data.assessment.kind === "quiz") {
    list.replaceChildren(
      el("p", {
        class: "empty",
        text: "Esta evaluación es un quiz en línea: el servidor la califica automáticamente. Las respuestas y notas de cada estudiante están en el monitor, no aquí."
      }),
      el("a", {
        class: "btn",
        href: url(`/docente/monitor/${assessmentId}`),
        text: "Ir al monitor →"
      })
    );
    document.getElementById("generateBtn").hidden = true;
    document.getElementById("publishAllBtn").hidden = true;
    return;
  }

  if (data.gradings.length === 0) {
    list.replaceChildren(
      el("p", {
        class: "empty",
        text: "Sin lista todavía. Pulsa «Generar lista» para crear una ficha por estudiante."
      })
    );
    return;
  }

  list.replaceChildren(
    ...data.gradings.map((g) => {
      const row = el("div", {
        class: "grading-student",
        role: "button",
        tabindex: "0",
        "aria-current": current && current.id === g.id ? "true" : "false"
      });

      row.appendChild(el("span", { class: `grading-dot ${dotClass(g)}` }));
      row.appendChild(el("span", { class: "name", text: g.studentName }));
      row.appendChild(
        el("span", {
          class: "hint",
          text: g.finalGrade === null || g.finalGrade === undefined ? "—" : String(g.finalGrade)
        })
      );

      row.addEventListener("click", () => open(g.id));
      return row;
    })
  );
}

/* ---------------- Previsualización de la nota ---------------- */

function preview() {
  const a = data.assessment;
  const criteria = data.criteria;

  let procedureGrade = null;

  if (criteria.length > 0) {
    let raw = 0;
    let max = 0;
    let calificados = 0;

    for (const c of criteria) {
      max += c.maxPoints;
      const value = scores.get(c.id);
      if (value !== undefined && value !== "" && Number.isFinite(Number(value))) {
        raw += Math.min(Math.max(Number(value), 0), c.maxPoints);
        calificados += 1;
      }
    }

    if (calificados > 0 && max > 0) procedureGrade = (raw / max) * a.scaleMax;
  }

  const round2 = (n) => Math.round(n * 100) / 100;

  if (a.kind === "manual") {
    return procedureGrade === null ? null : round2(procedureGrade);
  }

  const answer = current.answerGrade;

  if (procedureGrade === null) {
    if (a.missingProcedurePolicy === "hold") return null;
    if (a.missingProcedurePolicy === "void_attempt") return 0;
    return answer === null ? 0 : round2(answer * a.answerWeight);
  }

  if (answer === null) return round2(procedureGrade);
  return round2(answer * a.answerWeight + procedureGrade * a.procedureWeight);
}

function renderGrade() {
  const value = preview();
  document.getElementById("dGrade").textContent =
    value === null ? "—" : `${value} / ${data.assessment.scaleMax}`;
}

/* ---------------- Procedimiento ---------------- */

function renderPages() {
  const bar = document.getElementById("dPages");
  const viewer = document.getElementById("dViewer");

  bar.replaceChildren(
    ...pages.map((page, i) =>
      el("button", {
        class: `btn small ${i === activePage ? "primary" : ""}`,
        type: "button",
        text: `Pág. ${page.pageNumber}`,
        onClick: () => {
          activePage = i;
          renderPages();
        }
      })
    ),
    ...(pages.length > 0
      ? [
          el("button", {
            class: "btn small danger",
            type: "button",
            text: "Quitar",
            onClick: () => removePage(pages[activePage])
          })
        ]
      : [])
  );

  if (pages.length === 0) {
    viewer.replaceChildren(el("p", { class: "empty", text: "Sin procedimiento cargado." }));
    return;
  }

  const page = pages[activePage];
  // El navegador pide este adjunto directamente, sin pasar por api.js: la
  // direccion tiene que llevar ya el prefijo de montaje.
  const attachmentUrl = url(`/api/v1/adjuntos/${page.id}`);

  if (page.mimeType === "application/pdf") {
    viewer.replaceChildren(
      el("embed", { src: attachmentUrl, type: "application/pdf", style: "width:100%; height:70vh" })
    );
  } else {
    const img = el("img", { src: attachmentUrl, alt: `Procedimiento, página ${page.pageNumber}` });
    // Clic para acercar: son fotos de letra a mano y la diferencia entre un 3
    // y un 8 decide una nota.
    img.addEventListener("click", () => img.classList.toggle("zoom"));
    viewer.replaceChildren(img);
  }
}

async function removePage(page) {
  if (!page) return;
  try {
    await del(`/api/v1/adjuntos/${page.id}`);
    await open(current.id);
    await refreshList();
  } catch (error) {
    showAlert(dAlert, error.message);
  }
}

document.getElementById("dFile").addEventListener("change", async (event) => {
  const files = [...event.target.files];
  event.target.value = "";
  if (files.length === 0 || !current) return;

  hideAlert(dAlert);

  for (const file of files) {
    try {
      const content = await toBase64(file);
      const result = await post(`/api/v1/calificaciones/${current.id}/adjuntos`, {
        fileName: file.name,
        content
      });

      // Dos estudiantes con la misma foto: puede ser un error al asignar las
      // páginas. Se informa; no se bloquea ni se acusa.
      if (result.duplicateOf && result.duplicateOf.length > 0) {
        showAlert(
          dAlert,
          `Esta misma foto ya está cargada para: ${result.duplicateOf.join(", ")}. ` +
            `Revisa si te equivocaste de estudiante.`,
          "warning"
        );
      }
    } catch (error) {
      showAlert(dAlert, `${file.name}: ${error.message}`, "error");
    }
  }

  await open(current.id);
  await refreshList();
});

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("No se pudo leer el archivo."));
    reader.readAsDataURL(file);
  });
}

/* ---------------- Respuestas en línea ---------------- */

function renderOnline(detail) {
  const box = document.getElementById("dOnline");

  if (!detail.onlineAnswers || detail.onlineAnswers.length === 0) {
    box.replaceChildren(
      el("p", { class: "label", text: "◆ Respuestas en línea" }),
      el("p", {
        class: "hint",
        text:
          data.assessment.kind === "hybrid"
            ? "No presentó el quiz en línea. La nota saldrá solo del procedimiento."
            : "Evaluación 100 % manual: no hay componente en línea."
      })
    );
    return;
  }

  const aciertos = detail.onlineAnswers.filter((a) => a.isCorrect).length;

  box.replaceChildren(
    el("p", {
      class: "label",
      text: `◆ Respuestas en línea — ${aciertos}/${detail.onlineAnswers.length}`
    }),
    ...detail.onlineAnswers.map((a) =>
      el("div", { class: `grading-answer ${a.isCorrect ? "correct" : "wrong"}` }, [
        el("span", { class: "mark", text: a.isCorrect ? "✓" : "✗" }),
        el("span", {}, [
          el("div", { class: "answer-stem", text: a.stem }),
          el("div", {
            class: "hint",
            text: a.isCorrect
              ? `Respondió: ${a.studentAnswer ?? "—"}`
              : `Respondió: ${a.studentAnswer ?? "—"} · correcta: ${a.correctAnswer ?? "—"}`
          })
        ])
      ])
    )
  );
  for (const node of box.querySelectorAll(".answer-stem")) renderMath(node);
}

/* ---------------- Rúbrica ---------------- */

function renderRubric(detail) {
  const box = document.getElementById("dRubric");

  if (data.criteria.length === 0) {
    // Sin rúbrica: nota directa. Es el modo rápido para transcribir lo que ya
    // se calificó en papel.
    const input = el("input", {
      id: "dDirect",
      type: "number",
      min: "0",
      max: String(data.assessment.scaleMax),
      step: "0.1",
      value: detail.procedureRaw ?? ""
    });
    input.addEventListener("input", () => {
      scores.set("direct", input.value);
      renderDirectGrade(input.value);
    });

    box.replaceChildren(
      el("div", { class: "field" }, [
        el("label", { for: "dDirect", text: `Nota del procedimiento (0–${data.assessment.scaleMax})` }),
        input,
        el("p", {
          class: "hint",
          text: "Sin rúbrica configurada. Para desglosar por criterios, asigna una a la evaluación."
        })
      ])
    );
    return;
  }

  box.replaceChildren(
    ...data.criteria.map((c) => {
      const input = el("input", {
        type: "number",
        min: "0",
        max: String(c.maxPoints),
        step: "0.5",
        value: scores.has(c.id) ? String(scores.get(c.id)) : ""
      });

      input.addEventListener("input", () => {
        scores.set(c.id, input.value);
        renderGrade();
      });

      return el("div", { class: "grading-criterion" }, [
        el("label", { text: `${c.name} (máx. ${c.maxPoints})` }),
        input,
        ...(c.description ? [el("p", { class: "criterion-desc", text: c.description })] : [])
      ]);
    })
  );
}

function renderDirectGrade(value) {
  const n = Number(value);
  document.getElementById("dGrade").textContent =
    value === "" || !Number.isFinite(n) ? "—" : `${n} / ${data.assessment.scaleMax}`;
}

/* ---------------- Abrir una ficha ---------------- */

async function open(gradingId) {
  hideAlert(dAlert);

  try {
    const detail = await get(`/api/v1/calificaciones/${gradingId}`);
    current = detail;

    scores = new Map(detail.scores.map((s) => [s.criterionId, s.points]));
    pages = detail.attachments;
    activePage = 0;

    document.getElementById("dName").textContent = detail.studentName;

    const partes = [];
    if (detail.answerGrade !== null && detail.answerGrade !== undefined) {
      partes.push(`Respuesta en línea: ${detail.answerGrade}`);
    }
    if (data.assessment.kind === "hybrid") {
      partes.push(
        `${Math.round(data.assessment.answerWeight * 100)} % respuesta / ` +
          `${Math.round(data.assessment.procedureWeight * 100)} % procedimiento`
      );
    }
    if (detail.publishedAt) partes.push("Publicada");
    document.getElementById("dMeta").textContent = partes.join(" · ");

    document.getElementById("dFeedback").value = detail.feedback || "";
    document.getElementById("publishOneBtn").textContent = detail.publishedAt
      ? "Retirar publicación"
      : "Publicar";

    renderOnline(detail);
    renderRubric(detail);
    renderPages();

    if (data.criteria.length === 0) {
      renderDirectGrade(detail.procedureRaw ?? "");
    } else {
      renderGrade();
    }

    detailCard.hidden = false;
    renderList();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

/* ---------------- Guardar ---------------- */

async function saveGrade({ advance = false } = {}) {
  if (!current) return;
  hideAlert(dAlert);

  const payload = {
    feedback: document.getElementById("dFeedback").value.trim(),
    criterionScores: [],
    directGrade: null
  };

  if (data.criteria.length > 0) {
    payload.criterionScores = data.criteria
      .filter((c) => {
        const v = scores.get(c.id);
        return v !== undefined && v !== "" && Number.isFinite(Number(v));
      })
      .map((c) => ({ criterionId: c.id, points: Number(scores.get(c.id)) }));
  } else {
    const direct = scores.get("direct");
    payload.directGrade = direct === undefined || direct === "" ? null : Number(direct);
  }

  const restore = busy(document.getElementById("saveGradeBtn"));

  try {
    const result = await post(`/api/v1/calificaciones/${current.id}`, payload);
    await refreshList();

    if (advance) {
      const index = data.gradings.findIndex((g) => g.id === current.id);
      const next = data.gradings[index + 1];
      if (next) {
        await open(next.id);
        showAlert(alertBox, result.explanation, "success");
        return;
      }
      showAlert(alertBox, "Último estudiante de la lista. " + result.explanation, "success");
    }

    await open(current.id);
  } catch (error) {
    showAlert(dAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
}

document.getElementById("saveGradeBtn").addEventListener("click", () => saveGrade({ advance: true }));

document.getElementById("publishOneBtn").addEventListener("click", async () => {
  if (!current) return;
  const restore = busy(document.getElementById("publishOneBtn"));

  try {
    if (current.publishedAt) {
      await del(`/api/v1/calificaciones/${current.id}/publicar`);
    } else {
      await post(`/api/v1/calificaciones/${current.id}/publicar`);
    }
    await refreshList();
    await open(current.id);
  } catch (error) {
    showAlert(dAlert, error.message);
  } finally {
    restore();
  }
});

document.getElementById("generateBtn").addEventListener("click", async () => {
  const restore = busy(document.getElementById("generateBtn"), "Generando...");
  try {
    const result = await post(`/api/v1/assessments/${assessmentId}/calificaciones/generar`);
    await refreshList();
    showAlert(alertBox, `Lista lista: ${result.students} estudiante(s).`, "success");
  } catch (error) {
    showAlert(alertBox, error.message);
  } finally {
    restore();
  }
});

document.getElementById("publishAllBtn").addEventListener("click", async () => {
  const restore = busy(document.getElementById("publishAllBtn"), "Publicando...");
  try {
    const result = await post(`/api/v1/assessments/${assessmentId}/calificaciones/publicar`);
    await refreshList();
    showAlert(
      alertBox,
      result.published === 0
        ? "No había notas calificadas sin publicar."
        : `${result.published} nota(s) publicadas.`,
      result.published === 0 ? "warning" : "success"
    );
  } catch (error) {
    showAlert(alertBox, error.message);
  } finally {
    restore();
  }
});

/* ---------------- Teclado ---------------- */

document.addEventListener("keydown", (event) => {
  // Solo cuando no se está escribiendo: si no, ↑ y ↓ dentro de un campo
  // numérico saltarían de estudiante en vez de cambiar el valor.
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (!current || data.gradings.length === 0) return;

  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;

  event.preventDefault();
  const index = data.gradings.findIndex((g) => g.id === current.id);
  const next = data.gradings[index + (event.key === "ArrowDown" ? 1 : -1)];
  if (next) open(next.id);
});

/* ---------------- Carga ---------------- */

async function refreshList() {
  data = await get(`/api/v1/assessments/${assessmentId}/calificaciones`);
  renderSummary();
  renderList();
}

async function init() {
  const user = await requireSession();
  renderTopbar(document.getElementById("topbar"), { user });
  document.getElementById("backLink").href = url(`/docente/evaluaciones/${assessmentId}`);

  try {
    await refreshList();

    document.getElementById("title").textContent = `Calificar · ${data.assessment.title}`;
    document.getElementById("meta").textContent =
      data.assessment.kind === "hybrid"
        ? `Híbrida · ${Math.round(data.assessment.answerWeight * 100)} % respuesta / ` +
          `${Math.round(data.assessment.procedureWeight * 100)} % procedimiento`
        : "Evaluación 100 % manual";

    if (data.gradings.length > 0) await open(data.gradings[0].id);
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

init();
