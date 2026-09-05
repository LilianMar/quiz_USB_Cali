import { get, post } from "../api.js";
import { el, showAlert, hideAlert, busy, renderHud, requireSession } from "../ui.js";
import { url } from "../base.js";
import { renderMath } from "../math.js";
import { getTheme, toggleTheme } from "../theme.js";

const alertBox = document.getElementById("alert");
const questsBox = document.getElementById("quests");
const coursesBox = document.getElementById("courses");

const joinDialog = document.getElementById("joinDialog");
const joinForm = document.getElementById("joinForm");
const joinAlert = document.getElementById("joinAlert");

const ICONS = ["△", "∫", "★", "◇", "✦", "◈"];
const ICON_COLORS = [
  "linear-gradient(135deg,#7B5CFF,#9B7FFF)",
  "linear-gradient(135deg,#FF8A00,#FFB347)",
  "linear-gradient(135deg,#00D9FF,#00A3C4)",
  "linear-gradient(135deg,#22C55E,#16A34A)",
  "linear-gradient(135deg,#EC4899,#DB2777)",
];

let currentUser = null;

/* ---------------- Evaluaciones ---------------- */

function statusBadge(assessment) {
  const inProgress = Boolean(assessment.openAttemptId);
  const attemptsLeft = assessment.maxAttempts - assessment.attemptCount;
  const done = assessment.attemptCount > 0 && !inProgress;

  if (inProgress) return el("span", { class: "status-badge status-badge--progress", text: "En curso" });
  if (done && assessment.status === "closed") return el("span", { class: "status-badge status-badge--done", text: "Completado" });
  if (attemptsLeft <= 0) return el("span", { class: "status-badge status-badge--closed", text: "Agotado" });
  return el("span", { class: "status-badge status-badge--new", text: "No iniciado" });
}

function questCard(assessment, index) {
  const attemptsLeft = assessment.maxAttempts - assessment.attemptCount;
  const inProgress = Boolean(assessment.openAttemptId);
  const playable = inProgress || (assessment.available && attemptsLeft > 0);

  const canViewResults =
    assessment.status === "closed" &&
    assessment.lastAttemptId &&
    !assessment.openAttemptId;

  const pct = assessment.gradeScaleMax && assessment.lastGrade !== null && assessment.lastGrade !== undefined
    ? Math.round((assessment.lastGrade / assessment.gradeScaleMax) * 100)
    : 0;
  const passed = assessment.lastGrade !== null && assessment.gradeScaleMax &&
    assessment.lastGrade >= assessment.gradeScaleMax * 0.6;

  const icon = el("div", {
    class: "db-quest-icon",
    text: ICONS[index % ICONS.length],
    style: `background:${ICON_COLORS[index % ICON_COLORS.length]};color:#fff`
  });

  const barFill = el("div", { class: "db-quest-bar-fill", style: `width:${pct}%;background:${passed ? "var(--success)" : "var(--primary)"}` });
  const progressRow = el("div", { class: "db-quest-progress" }, [
    el("div", { class: "db-quest-bar" }, [barFill]),
    el("span", { class: "db-quest-pct", text: `${assessment.durationMinutes ?? "—"} min` })
  ]);

  const body = el("div", { class: "db-quest-body" }, [
    el("div", { class: "db-quest-header" }, [
      el("span", { class: "db-quest-course", text: assessment.courseName }),
      statusBadge(assessment)
    ]),
    el("div", { class: "db-quest-title", text: assessment.title }),
    progressRow
  ]);

  let arrow;
  if (playable) {
    arrow = el("img", {
      class: "db-quest-play-icon",
      src: url("/img/icono-play.png"),
      alt: "Presentar"
    });
  } else {
    arrow = el("span", {
      class: "db-quest-arrow",
      text: canViewResults ? "›" : "✓"
    });
  }

  if (!playable && !canViewResults) {
    return el("div", { class: "db-quest db-quest--disabled" }, [icon, body, arrow]);
  }

  if (canViewResults) {
    const card = el("div", { class: "db-quest", style: "cursor:pointer" }, [icon, body, arrow]);
    card.addEventListener("click", () => openResults(assessment));
    return card;
  }

  return el("a", { class: "db-quest", href: url(`/evaluacion?evaluacion=${assessment.id}`) }, [icon, body, arrow]);
}

async function loadQuests() {
  try {
    const assessments = await get("/api/v1/my/assessments");

    // Populate in-progress card
    const inProgressAssessment = assessments.find(a => Boolean(a.openAttemptId));
    const currentSection = document.getElementById("currentQuestSection");
    if (currentSection) {
      if (inProgressAssessment) {
        document.getElementById("currentQuestTitle").textContent = inProgressAssessment.title;
        document.getElementById("currentQuestCourse").textContent = inProgressAssessment.courseName;
        document.getElementById("currentQuestLink").href = url(`/evaluacion?evaluacion=${inProgressAssessment.id}`);
        currentSection.hidden = false;
      } else {
        currentSection.hidden = true;
      }
    }

    const done = assessments.filter((a) => a.attemptCount > 0 && !a.openAttemptId).length;
    document.getElementById("statQuests").textContent = `${done}/${assessments.length}`;

    // Solo mostrar evaluaciones abiertas (disponibles o con intento en curso)
    const visible = assessments.filter(
      (a) => a.available || Boolean(a.openAttemptId)
    );

    document.getElementById("questCount").textContent =
      `${visible.length} abierta${visible.length === 1 ? "" : "s"}`;

    if (visible.length === 0) {
      questsBox.replaceChildren(
        el("div", { class: "panel", style: "text-align:center" }, [
          el("p", { class: "muted", style: "margin:0", text: "No hay evaluaciones abiertas en este momento." })
        ])
      );
      return;
    }

    questsBox.replaceChildren(...visible.map(questCard));
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

/* ---------------- Materias ---------------- */

function courseCard(course) {
  return el("div", { class: "panel", style: "margin-bottom:.8rem" }, [
    el("p", {
      class: "label",
      style: "margin:0 0 .3rem",
      text: `${course.courseCode} · ${course.termCode}`
    }),
    el("strong", { style: "font-size:1.05rem", text: course.courseName }),
    el("p", {
      class: "muted",
      style: "margin:.35rem 0 0;font-size:.9rem",
      text: `${course.groupName} · ${course.teacherName}`
    })
  ]);
}

async function loadCourses() {
  hideAlert(alertBox);

  try {
    const courses = await get("/api/v1/my/courses");

    if (courses.length === 0) {
      coursesBox.replaceChildren(
        el("div", { class: "panel", style: "text-align:center" }, [
          el("strong", { text: "Todavía no estás en ninguna materia" }),
          el("p", {
            class: "muted",
            style: "margin:.4rem 0 0;font-size:.92rem",
            text: "Usa el código de matrícula que te dio tu docente."
          })
        ])
      );
      return;
    }

    coursesBox.replaceChildren(...courses.map(courseCard));
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

/* ---------------- Acciones ---------------- */

joinDialog.querySelector("[data-close]").addEventListener("click", () => joinDialog.close());

document.getElementById("joinBtn").addEventListener("click", () => {
  hideAlert(joinAlert);
  joinForm.reset();
  joinDialog.showModal();
});

const joinCode = document.getElementById("joinCode");
joinCode.addEventListener("input", () => {
  joinCode.value = joinCode.value.toUpperCase().replace(/\s+/g, "");
});

joinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(joinAlert);

  const restore = busy(document.getElementById("joinSaveBtn"), "Matriculando...");

  try {
    const data = await post("/api/v1/my/enrollments", { enrollCode: joinCode.value.trim() });
    joinDialog.close();
    await loadCourses();
    await loadQuests();
    showAlert(alertBox, `Te matriculaste en ${data.course.name}.`, "success");
  } catch (error) {
    showAlert(joinAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  try {
    await post("/api/v1/auth/logout", {});
  } catch {
    // Si falla el endpoint igual redirigimos: la sesión se invalida del lado cliente.
  }
  window.location.href = url("/login");
});

/* ---------------- Modal de resultados ---------------- */

const resultsDialog = document.getElementById("resultsDialog");
const resultsLoading = document.getElementById("resultsLoading");
const resultsContent = document.getElementById("resultsContent");
const resultsError = document.getElementById("resultsError");

resultsDialog.querySelector("[data-close]").addEventListener("click", () => resultsDialog.close());

async function openResults(assessment) {
  document.getElementById("resultsTitle").textContent = assessment.title;
  resultsLoading.hidden = false;
  resultsContent.hidden = true;
  resultsError.hidden = true;
  resultsDialog.showModal();

  try {
    const result = await get(`/api/v1/attempts/${assessment.lastAttemptId}/result`);

    resultsLoading.hidden = true;

    const scoreBox = document.getElementById("resultsScore");
    const detailBox = document.getElementById("resultsDetail");

    if (!result.gradeAvailable) {
      scoreBox.replaceChildren(
        el("p", { class: "muted", style: "margin:.5rem 0", text: result.message || "Resultado pendiente." })
      );
      detailBox.replaceChildren();
    } else {
      const passed = result.grade >= result.scaleMax * 0.6;
      scoreBox.replaceChildren(
        el("div", {
          class: `result-score ${passed ? "result-score--pass" : "result-score--fail"}`,
          text: String(result.grade ?? "—")
        }),
        el("p", {
          class: "muted",
          style: "font-size:.9rem;margin:.4rem 0 0",
          text: `Nota sobre ${result.scaleMax} · ${result.rawScore} de ${result.maxScore} puntos`
        })
      );

      if (Array.isArray(result.detail) && result.detail.length > 0) {
        detailBox.replaceChildren(
          el("p", { class: "label", style: "margin:.8rem 0 .5rem", text: "Detalle por pregunta" }),
          ...result.detail.map((entry) =>
            el("div", {
              class: `feedback ${entry.isCorrect ? "feedback--correct" : "feedback--wrong"}`,
              style: "margin-bottom:.6rem"
            }, [
              el("span", { class: "label", text: `${entry.position + 1}. ${entry.isCorrect ? "Correcto" : "Incorrecto"}` }),
              el("div", { class: "detail-stem", style: "font-weight:600;margin:.25rem 0", text: entry.stem }),
              el("div", { style: "font-size:.9rem", text: `Tu respuesta: ${entry.yourAnswer ?? "(sin responder)"}` }),
              !entry.isCorrect
                ? el("div", { style: "font-size:.9rem", text: `Correcta: ${entry.correctAnswer}` })
                : null,
              entry.explanation
                ? el("div", { class: "muted detail-explanation", style: "font-size:.87rem;margin-top:.4rem", text: entry.explanation })
                : null
            ])
          )
        );

        for (const node of detailBox.querySelectorAll(".detail-stem, .detail-explanation")) {
          await renderMath(node);
        }
      } else {
        detailBox.replaceChildren();
      }
    }

    resultsContent.hidden = false;
  } catch (error) {
    resultsLoading.hidden = true;
    resultsError.textContent = error.message || "No se pudieron cargar los resultados.";
    resultsError.hidden = false;
  }
}

/* ---------------- Notas publicadas (Fase 3) ---------------- */

/**
 * Notas de evaluaciones calificadas a mano.
 *
 * Se muestra el DESGLOSE completo —cuánto puso la respuesta, cuánto el
 * procedimiento, y qué puntos dio cada criterio— y no solo el número. Con una
 * fórmula 20/80, ver «3,0» sin saber de dónde sale es lo que genera la mitad de
 * las reclamaciones.
 */
async function loadGrades() {
  let grades;
  try {
    grades = await get("/api/v1/my/calificaciones");
  } catch {
    // Es una sección secundaria: si falla, el resto del panel sigue sirviendo.
    return;
  }

  if (grades.length === 0) return;

  document.getElementById("gradesSection").hidden = false;

  document.getElementById("grades").replaceChildren(
    ...grades.map((g) => {
      const card = el("div", { class: "panel", style: "margin-bottom:.8rem" });

      card.appendChild(
        el("div", { style: "display:flex;justify-content:space-between;gap:1rem;align-items:baseline" }, [
          el("strong", { text: g.assessmentTitle }),
          el("span", {
            class: "display",
            style: "font-size:1.4rem",
            text: `${g.finalGrade ?? "—"}/${g.scaleMax}`
          })
        ])
      );

      card.appendChild(
        el("p", { class: "muted", style: "margin:.2rem 0 0;font-size:.85rem", text: g.courseName })
      );

      if (g.breakdown) {
        card.appendChild(
          el("p", { class: "muted", style: "margin:.5rem 0 0;font-size:.88rem", text: g.breakdown })
        );
      }

      if (g.criteria.length > 0) {
        card.appendChild(
          el(
            "ul",
            { style: "margin:.6rem 0 0;padding-left:1.1rem;font-size:.88rem" },
            g.criteria.map((c) =>
              el("li", {
                text: `${c.name}: ${c.points ?? "—"}/${c.maxPoints}${c.comment ? ` — ${c.comment}` : ""}`
              })
            )
          )
        );
      }

      if (g.feedback) {
        card.appendChild(
          el("p", { style: "margin:.6rem 0 0;font-size:.9rem", text: g.feedback })
        );
      }

      // El procedimiento se puede volver a mirar: es la evidencia sobre la que
      // se calificó, y poder verla es lo que hace discutible una nota.
      if (g.attachments.length > 0) {
        card.appendChild(
          el(
            "p",
            { style: "margin:.6rem 0 0;font-size:.88rem" },
            g.attachments.map((a) =>
              el("a", {
                href: url(`/api/v1/adjuntos/${a.id}`),
                target: "_blank",
                rel: "noopener",
                style: "margin-right:.7rem",
                text: `Ver mi procedimiento (pág. ${a.pageNumber})`
              })
            )
          )
        );
      }

      return card;
    })
  );
}

/* ---------------- Arranque ---------------- */

currentUser = await requireSession();

// Botón de tema en el hero del dashboard
const _dashThemeBtn = document.getElementById("dashThemeBtn");
if (_dashThemeBtn) {
  _dashThemeBtn.textContent = getTheme() === "light" ? "🌙" : "☀️";
  _dashThemeBtn.addEventListener("click", function () {
    const next = toggleTheme();
    this.textContent = next === "light" ? "🌙" : "☀️";
  });
}

const _stats = await get("/api/v1/my/stats").catch(() => ({}));
renderHud(document.getElementById("hud"), {
  user: currentUser,
  stats: _stats
});

// Actualizar hero del dashboard con stats reales
{
  const { xp = 0, level = 1, levelProgress = 0, streak = 0 } = _stats;
  const getEl = (id) => document.getElementById(id);
  if (getEl("lvCurrent"))   getEl("lvCurrent").textContent   = level;
  if (getEl("lvNext"))      getEl("lvNext").textContent      = level + 1;
  if (getEl("lvFill"))      getEl("lvFill").style.width      = `${levelProgress}%`;
  if (getEl("xpLabel"))     getEl("xpLabel").textContent     = `${levelProgress} / 100 XP`;
  if (getEl("statXp"))      getEl("statXp").textContent      = xp;
  if (getEl("statStreak"))  getEl("statStreak").textContent  = `${streak} días`;
}

const firstName = currentUser.fullName.split(" ")[0].toUpperCase();
document.getElementById("readyTag").textContent = `▶ ${firstName} · READY`;

await loadCourses();
await loadQuests();
await loadGrades();
