import { get } from "../api.js";
import { el, showAlert, requireSession } from "../ui.js";
import { url } from "../base.js";
import { renderMath } from "../math.js";
import { getTheme, toggleTheme } from "../theme.js";

const alertBox    = document.getElementById("alert");
const attemptsList = document.getElementById("attemptsList");
const resModal    = document.getElementById("resModal");

const ICONS  = ["△", "∫", "★", "◇", "✦", "◈"];
const COLORS = [
  "linear-gradient(135deg,#6C3FFF,#9B5CFF)",
  "linear-gradient(135deg,#FF8A00,#FFB347)",
  "linear-gradient(135deg,#00D9FF,#00A3C4)",
  "linear-gradient(135deg,#22C55E,#16A34A)",
  "linear-gradient(135deg,#EC4899,#DB2777)",
];

/* ---- Gauge SVG ---- */
function buildGauge(pct, color, svgId = "resGaugeSvg") {
  const ns = "http://www.w3.org/2000/svg";
  const r = 46, cx = 60, cy = 60;
  const circ = 2 * Math.PI * r;
  const svg  = document.getElementById(svgId);
  svg.innerHTML = "";

  const track = document.createElementNS(ns, "circle");
  track.setAttribute("cx", cx); track.setAttribute("cy", cy); track.setAttribute("r", r);
  track.setAttribute("fill", "none");
  track.setAttribute("stroke", "oklch(0.28 0.05 283)");
  track.setAttribute("stroke-width", "9");

  const arc = document.createElementNS(ns, "circle");
  arc.setAttribute("cx", cx); arc.setAttribute("cy", cy); arc.setAttribute("r", r);
  arc.setAttribute("fill", "none");
  arc.setAttribute("stroke", color);
  arc.setAttribute("stroke-width", "9");
  arc.setAttribute("stroke-linecap", "round");
  arc.setAttribute("stroke-dasharray", `${circ * pct / 100} ${circ}`);

  svg.appendChild(track);
  svg.appendChild(arc);
}

/* ---- Tarjeta de evaluación en la lista ---- */
function attemptCard(assessment, index) {
  const pct = assessment.gradeScaleMax && assessment.lastGrade !== null
    ? Math.round((assessment.lastGrade / assessment.gradeScaleMax) * 100) : 0;
  const passed = assessment.lastGrade !== null && assessment.gradeScaleMax &&
    assessment.lastGrade >= assessment.gradeScaleMax * 0.6;

  const icon    = el("div", { class: "db-quest-icon", text: ICONS[index % ICONS.length],
    style: `background:${COLORS[index % COLORS.length]};color:#fff` });
  const barFill = el("div", { class: "db-quest-bar-fill",
    style: `width:${pct}%;background:${passed ? "var(--success)" : "var(--accent)"}` });
  const body    = el("div", { class: "db-quest-body" }, [
    el("div", { class: "db-quest-header" }, [
      el("span", { class: "db-quest-course", text: assessment.courseName }),
      el("span", { class: `status-badge status-badge--done`,
        text: `${assessment.lastGrade ?? "—"} / ${assessment.gradeScaleMax}` })
    ]),
    el("div", { class: "db-quest-title", text: assessment.title }),
    el("div", { class: "db-quest-progress" }, [
      el("div", { class: "db-quest-bar" }, [barFill]),
      el("span", { class: "db-quest-pct", text: `${pct}%` })
    ])
  ]);

  const card = el("div", { class: "db-quest", style: "cursor:pointer" });
  card.appendChild(icon);
  card.appendChild(body);
  card.appendChild(el("span", { class: "db-quest-arrow", text: "›" }));
  card.addEventListener("click", () => openResults(assessment));
  return card;
}

/* ---- Modal de resultados ---- */
let activeAssessment = null;
let detailData = [];
let activeDot  = null;

function openResults(assessment) {
  activeAssessment  = assessment;
  detailData        = [];
  activeDot         = null;

  document.getElementById("resLoading").hidden  = false;
  document.getElementById("resContent").hidden  = true;
  document.getElementById("resError").hidden    = true;
  resModal.showModal();
  fetchResults(assessment);
}

async function fetchResults(assessment) {
  try {
    const result = await get(`/api/v1/attempts/${assessment.lastAttemptId}/result`);
    document.getElementById("resLoading").hidden = true;

    // Cálculos de rendimiento
    const detail  = Array.isArray(result.detail) ? result.detail : [];
    const total   = detail.length || result.maxScore || 0;
    const correct = detail.length
      ? detail.filter(d => d.isCorrect).length
      : (result.rawScore ?? 0);
    const wrong   = total - correct;
    const pct     = total > 0 ? Math.round((correct / total) * 100) : 0;

    // Nota final: usar grade si está disponible, si no el porcentaje
    const gradeAvail = result.gradeAvailable && result.grade !== null && result.grade !== undefined;
    const passed = gradeAvail
      ? result.grade >= result.scaleMax * 0.6
      : pct >= 60;

    // Gauge
    const gaugeColor = passed ? "var(--success)" : "var(--destructive)";
    buildGauge(pct, gaugeColor);

    // Centro del gauge: nota sobre escala (o porcentaje si no hay nota)
    const pctEl = document.getElementById("resPct");
    if (gradeAvail) {
      pctEl.textContent = Number(result.grade).toFixed(1);
    } else {
      pctEl.textContent = `${pct}%`;
    }

    // Titular
    document.getElementById("resHeadline").textContent =
      passed ? "¡Buen trabajo!" : "Sigue intentándolo";
    document.getElementById("resSubline").textContent = assessment.title;

    // Métricas
    document.getElementById("resCorrect").textContent = correct;
    document.getElementById("resWrong").textContent   = wrong;
    const elapsed = result.elapsedSeconds;
    if (elapsed !== null && elapsed !== undefined) {
      const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
      const ss = String(elapsed % 60).padStart(2, "0");
      document.getElementById("resTime").textContent = `${mm}:${ss}`;
    } else {
      document.getElementById("resTime").textContent = "--:--";
    }
    document.getElementById("resXp").textContent      =
      result.rawScore !== undefined ? `+${result.rawScore}` : "—";

    // Temas y detalle
    detailData = detail;
    buildTopics(detailData);

    // Dots
    buildDots(detailData);

    document.getElementById("resContent").hidden = false;
  } catch (err) {
    document.getElementById("resLoading").hidden = true;
    const errEl = document.getElementById("resError");
    errEl.textContent = err.message || "No se pudieron cargar los resultados.";
    errEl.hidden = false;
  }
}

function buildTopics(detail) {
  const topicSection = document.getElementById("resTopicsSection");
  const topicsList   = document.getElementById("resTopicsList");

  const byTopic = {};
  for (const d of detail) {
    const t = d.topic || "Sin tema";
    if (!byTopic[t]) byTopic[t] = { correct: 0, total: 0 };
    byTopic[t].total++;
    if (d.isCorrect) byTopic[t].correct++;
  }

  const topics = Object.entries(byTopic);
  if (topics.length === 0) { topicSection.hidden = true; return; }

  topicsList.replaceChildren(
    ...topics.map(([name, { correct, total }]) => {
      const pct  = Math.round((correct / total) * 100);
      const cls  = pct >= 70 ? "high" : pct >= 50 ? "mid" : "low";
      return el("div", { class: "res-topic-row" }, [
        el("span", { class: "res-topic-name", text: name }),
        el("div", { class: "res-topic-bar" }, [
          el("div", { class: `res-topic-fill res-topic-fill--${cls}`,
            style: `width:${pct}%` })
        ]),
        el("span", { class: "res-topic-pct", text: `${pct}%  ${correct}/${total}` })
      ]);
    })
  );
  topicSection.hidden = false;
}

function buildDots(detail) {
  const dotsSection = document.getElementById("resDotsSection");
  const grid = document.getElementById("resDotsGrid");
  const panel = document.getElementById("resDetailPanel");

  if (detail.length === 0) { dotsSection.hidden = true; return; }

  grid.replaceChildren(
    ...detail.map((d, i) => {
      const dot = el("button", {
        class: `res-dot ${d.isCorrect ? "res-dot--ok" : "res-dot--fail"}`,
        type: "button",
        text: String(i + 1)
      });
      dot.addEventListener("click", () => toggleDetail(dot, d, panel, grid));
      return dot;
    })
  );
  panel.hidden = true;
  dotsSection.hidden = false;
  document.getElementById("resDotsHint").hidden = false;
}

async function toggleDetail(dot, entry, panel, grid) {
  if (activeDot === dot) {
    dot.classList.remove("res-dot--active");
    activeDot = null;
    panel.hidden = true;
    return;
  }

  grid.querySelectorAll(".res-dot--active").forEach(d => d.classList.remove("res-dot--active"));
  dot.classList.add("res-dot--active");
  activeDot = dot;

  // Construir nodos con textContent plano, luego renderizar LaTeX en cada uno
  const stemEl = el("p", { class: "res-detail-q" });
  stemEl.textContent = entry.stem ?? "(sin enunciado)";

  const yourEl = el("p", { class: "res-detail-answer",
    style: `color:${entry.isCorrect ? "var(--success)" : "var(--destructive)"}` });
  yourEl.textContent = `Tu respuesta: ${entry.yourAnswer ?? "(sin responder)"}`;

  const nodes = [stemEl, yourEl];

  if (!entry.isCorrect && entry.correctAnswer) {
    const corrEl = el("p", { class: "res-detail-answer", style: "color:var(--success)" });
    corrEl.textContent = `Correcta: ${entry.correctAnswer}`;
    nodes.push(corrEl);
  }

  if (entry.explanation) {
    const expEl = el("p", { class: "res-detail-explanation" });
    expEl.textContent = entry.explanation;
    nodes.push(expEl);
  }

  panel.hidden = false;
  panel.replaceChildren(...nodes);

  for (const node of nodes) {
    await renderMath(node);
  }
}

/* ---- Notas calificadas por la docente ---- */

const mgModal = document.getElementById("mgModal");

/**
 * Tarjeta de una nota manual.
 *
 * Usa la misma `db-quest` que las evaluaciones de arriba: para el estudiante son
 * dos cosas equivalentes —una nota de una actividad— y darles formas distintas
 * sugeriria una diferencia que no existe.
 */
function manualCard(g, index) {
  const escala = g.scaleMax || 5;
  const pct = g.finalGrade !== null && g.finalGrade !== undefined
    ? Math.round((g.finalGrade / escala) * 100) : 0;
  const aprobo = g.finalGrade !== null && g.finalGrade >= escala * 0.6;

  const icon = el("div", { class: "db-quest-icon", text: "✎",
    style: `background:${COLORS[index % COLORS.length]};color:#fff` });
  const barFill = el("div", { class: "db-quest-bar-fill",
    style: `width:${pct}%;background:${aprobo ? "var(--success)" : "var(--accent)"}` });

  const body = el("div", { class: "db-quest-body" }, [
    el("div", { class: "db-quest-header" }, [
      el("span", { class: "db-quest-course", text: g.courseName || "" }),
      el("span", { class: "status-badge status-badge--done",
        text: `${g.finalGrade ?? "—"} / ${escala}` })
    ]),
    el("div", { class: "db-quest-title", text: g.assessmentTitle }),
    el("div", { class: "db-quest-progress" }, [
      el("div", { class: "db-quest-bar" }, [barFill]),
      el("span", { class: "db-quest-pct", text: `${pct}%` })
    ])
  ]);

  const card = el("div", { class: "db-quest", style: "cursor:pointer" }, [
    icon, body, el("span", { class: "db-quest-arrow", text: "›" })
  ]);
  card.addEventListener("click", () => openManual(g));
  return card;
}

async function openManual(g) {
  const escala = g.scaleMax || 5;
  const nota = g.finalGrade;
  const pct = nota !== null && nota !== undefined ? Math.round((nota / escala) * 100) : 0;
  const aprobo = nota !== null && nota >= escala * 0.6;

  document.getElementById("mgTitle").textContent = g.assessmentTitle;
  document.getElementById("mgCourse").textContent = g.courseName || "";
  document.getElementById("mgGrade").textContent = nota !== null && nota !== undefined
    ? Number(nota).toFixed(1) : "—";
  document.getElementById("mgScale").textContent = `NOTA SOBRE ${escala}`;

  buildGauge(pct, aprobo ? "var(--success)" : "var(--destructive)", "mgGaugeSvg");

  const bdWrap = document.getElementById("mgBreakdownWrap");
  if (g.breakdown) {
    document.getElementById("mgBreakdown").textContent = g.breakdown;
    bdWrap.hidden = false;
  } else {
    bdWrap.hidden = true;
  }

  const fbWrap = document.getElementById("mgFeedbackWrap");
  const fbBox = document.getElementById("mgFeedback");
  if (g.feedback) {
    // textContent y no innerHTML: la retroalimentación es texto del servidor y
    // no debe interpretarse como HTML. Las fórmulas las compone KaTeX después,
    // que lee \(...\) del nodo ya insertado.
    fbBox.textContent = g.feedback;
    fbWrap.hidden = false;
    await renderMath(fbBox);
  } else {
    fbWrap.hidden = true;
  }

  mgModal.showModal();
}

document.getElementById("mgClose").addEventListener("click", () => mgModal.close());
mgModal.addEventListener("click", (e) => { if (e.target === mgModal) mgModal.close(); });

async function loadManualGrades() {
  let grades;
  try {
    grades = await get("/api/v1/my/calificaciones");
  } catch {
    return; // Sección secundaria: si falla, el resto de la pantalla sigue sirviendo.
  }
  if (!grades.length) return;

  document.getElementById("manualList").replaceChildren(...grades.map(manualCard));
  document.getElementById("manualSection").hidden = false;
}

/* ---- Botones del modal ---- */
document.getElementById("resClose").addEventListener("click", () => resModal.close());

resModal.addEventListener("click", (e) => {
  if (e.target === resModal) resModal.close();
});

/* ---- Init ---- */
await requireSession();

// Botón de tema en el hero
const _pThemeBtn = document.getElementById("dashThemeBtn");
if (_pThemeBtn) {
  _pThemeBtn.textContent = getTheme() === "light" ? "🌙" : "☀️";
  _pThemeBtn.addEventListener("click", function () {
    const next = toggleTheme();
    this.textContent = next === "light" ? "🌙" : "☀️";
  });
}

try {
  const assessments = await get("/api/v1/my/assessments");

  const done  = assessments.filter(a => a.attemptCount > 0 && !a.openAttemptId);
  document.getElementById("pStatDone").textContent = `${done.length}/${assessments.length}`;

  get("/api/v1/my/stats").then(({ xp = 0, streak = 0 } = {}) => {
    const el = (id) => document.getElementById(id);
    if (el("pStatXp"))     el("pStatXp").textContent     = xp;
    if (el("pStatStreak")) el("pStatStreak").textContent = `${streak} días`;
  }).catch(() => {});

  const withResults = assessments.filter(
    a => a.status === "closed" && a.lastAttemptId && !a.openAttemptId
  );

  if (withResults.length === 0) {
    attemptsList.replaceChildren(
      el("div", { class: "panel", style: "text-align:center" }, [
        el("p", { class: "muted", style: "margin:0", text: "Aún no hay resultados disponibles." })
      ])
    );
  } else {
    attemptsList.replaceChildren(...withResults.map((a, i) => attemptCard(a, i)));
  }

  await loadManualGrades();
} catch (err) {
  showAlert(alertBox, err.message);
  attemptsList.replaceChildren();
}
