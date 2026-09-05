import { url } from "../base.js";
import { get } from "../api.js";
import {
  el,
  td,
  badge,
  showAlert,
  hideAlert,
  messageRow,
  renderTopbar,
  requireSession
} from "../ui.js";

/**
 * Panel de analítica.
 *
 * Decisión de redacción: en ninguna parte de esta pantalla se usa la palabra
 * «trampa», «fraude» o «copió». Se habla de señales y de a quién conviene
 * sustentar. La interfaz forma la interpretación de quien la lee, y presentar
 * una correlación estadística como una acusación es exactamente lo que no debe
 * pasar aquí.
 */

const assessmentId = Number(window.location.pathname.split("/").pop());

const alertBox = document.getElementById("alert");
const attemptsBody = document.getElementById("attemptsBody");
const pairsBody = document.getElementById("pairsBody");
const topicsBody = document.getElementById("topicsBody");
const detailDialog = document.getElementById("detailDialog");

const LEVEL = {
  alta: ["Alta", "danger"],
  media: ["Media", "warn"],
  baja: ["Baja", "off"],
  ninguna: ["—", "off"]
};

let currentData = null;

/* ---------------- Revisión por estudiante ---------------- */

function attemptRow(row) {
  const [label, kind] = LEVEL[row.level] || ["—", "off"];

  const reasons = el(
    "td",
    {},
    row.reasons.length
      ? el(
          "ul",
          { style: "margin:0;padding-left:1.1rem;font-size:.88rem" },
          row.reasons.map((r) => el("li", { text: r }))
        )
      : el("span", { class: "muted", text: "Sin señales" })
  );

  const nameCell = el("td", {}, [
    el("div", { text: row.studentName }),
    row.score > 0
      ? el("button", {
          class: "btn small",
          type: "button",
          text: "Ver detalle",
          style: "margin-top:.35rem",
          onClick: () => showDetail(row)
        })
      : null
  ]);

  return el("tr", {}, [
    nameCell,
    el("td", {}, badge(label, kind)),
    reasons,
    td(row.violations, "numeric"),
    td(row.grade ?? "—", "numeric")
  ]);
}

function showDetail(row) {
  document.getElementById("detailTitle").textContent = row.studentName;
  document.getElementById("detailSubtitle").textContent =
    `Prioridad ${row.level} · ${row.reasons.length} señal(es). Revisa antes de concluir nada.`;

  const body = document.getElementById("detailBody");
  const blocks = [];

  const section = (title, rows, render) => {
    if (!rows || rows.length === 0) return;
    blocks.push(el("h3", { style: "font-size:.95rem;margin:1rem 0 .4rem", text: title }));
    blocks.push(
      el(
        "ul",
        { style: "margin:0;padding-left:1.1rem;font-size:.9rem" },
        rows.map((r) => el("li", { text: render(r) }))
      )
    );
  };

  section(
    "Respondió más rápido de lo que se puede leer",
    row.signals.tooFast,
    (r) =>
      `Pregunta ${r.position + 1}: respondió en ${(r.latencyMs / 1000).toFixed(1)} s; ` +
      `leer el enunciado toma al menos ${(r.expectedReadingMs / 1000).toFixed(1)} s.`
  );

  section(
    "Acertó tras una pausa larga, en preguntas que el grupo falla",
    row.signals.slowAndCorrect,
    (r) =>
      `Pregunta ${r.position + 1}: ${(r.latencyMs / 1000).toFixed(0)} s ` +
      `(${r.z} desviaciones sobre la mediana). El grupo acierta el ${r.groupAccuracy} %.`
  );

  section(
    "Acertó justo después de salir de la evaluación",
    row.signals.absenceThenCorrect,
    (r) =>
      `Pregunta ${r.position + 1}: volvió tras ${r.absenceSeconds} s fuera. ` +
      `El grupo acierta el ${r.groupAccuracy} %.`
  );

  if (row.signals.uniformPace) {
    blocks.push(el("h3", { style: "font-size:.95rem;margin:1rem 0 .4rem", text: "Ritmo uniforme" }));
    blocks.push(
      el("p", {
        style: "margin:0;font-size:.9rem",
        text:
          `Tardó casi lo mismo en las ${row.signals.uniformPace.items} preguntas ` +
          `(mediana ${(row.signals.uniformPace.medianMs / 1000).toFixed(0)} s). ` +
          "Resolver suele dar tiempos desiguales: rápido en lo fácil, lento en lo difícil."
      })
    );
  }

  blocks.push(
    el("p", {
      class: "muted",
      style: "margin-top:1.2rem;font-size:.86rem",
      text:
        "Ninguno de estos indicadores prueba nada por sí solo. Si el conjunto te " +
        "parece suficiente, pídele que resuelva en el tablero una de sus propias " +
        "preguntas: eso sí resuelve la duda."
    })
  );

  body.replaceChildren(...blocks);
  detailDialog.showModal();
}

/* ---------------- Pares ---------------- */

function pairRow(pair) {
  const context = [];
  if (pair.sameDevice) context.push(badge("Mismo dispositivo", "danger"));
  if (pair.sameIp) context.push(badge("Misma red", "off"));

  return el("tr", {}, [
    td(`${pair.a.studentName ?? pair.a.attemptId} ↔ ${pair.b.studentName ?? pair.b.attemptId}`),
    td(pair.bothWrong, "numeric"),
    td(pair.identicalErrors, "numeric"),
    td(pair.expected, "numeric"),
    el("td", {}, context.length ? context : el("span", { class: "muted", text: "—" }))
  ]);
}

/* ---------------- Carga ---------------- */

async function load() {
  hideAlert(alertBox);

  try {
    const data = await get(`/api/v1/assessments/${assessmentId}/analytics`);
    currentData = data;

    document.title = `Analítica · ${data.assessment.title}`;
    document.getElementById("title").textContent = data.assessment.title;
    document.getElementById("meta").textContent = "Revisión posterior a la evaluación";
    document.getElementById("backLink").href = url(`/docente/evaluaciones/${assessmentId}`);

    document.getElementById("statAttempts").textContent = data.summary.attempts;
    document.getElementById("statSignals").textContent = data.summary.withSignals;
    document.getElementById("statHigh").textContent = data.summary.high;
    document.getElementById("statLatency").textContent = data.summary.latency.median
      ? `${(data.summary.latency.median / 1000).toFixed(1)} s`
      : "—";

    if (data.attempts.length === 0) {
      messageRow(attemptsBody, 5, "Todavía no hay entregas que analizar.");
    } else {
      attemptsBody.replaceChildren(...data.attempts.map(attemptRow));
    }

    if (data.pairs.length === 0) {
      messageRow(
        pairsBody,
        5,
        "Ningún par comparte errores por encima del azar. Con ítems paramétricos es lo esperado."
      );
    } else {
      pairsBody.replaceChildren(...data.pairs.map(pairRow));
    }

    await loadTopics();
    await loadComparableAssessments(data);
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

async function loadTopics() {
  try {
    const { byTopic } = await get(`/api/v1/assessments/${assessmentId}/item-stats`);

    if (byTopic.length === 0) {
      messageRow(topicsBody, 3, "Sin datos por tema.");
      return;
    }

    topicsBody.replaceChildren(
      ...byTopic.map((t) =>
        el("tr", {}, [
          td(t.topic),
          td(t.answered, "numeric"),
          el("td", { class: "numeric" }, [
            t.accuracy === null
              ? el("span", { class: "muted", text: "—" })
              : badge(`${t.accuracy} %`, t.accuracy < 50 ? "danger" : t.accuracy < 75 ? "warn" : "ok")
          ])
        ])
      )
    );
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

/* ---------------- Contraste ---------------- */

async function loadComparableAssessments(data) {
  try {
    const assessment = await get(`/api/v1/assessments/${assessmentId}`);
    const all = await get(`/api/v1/courses/${assessment.courseId}/assessments`);

    const options = all.filter((a) => a.id !== assessmentId && a.submittedCount > 0);
    const select = document.getElementById("otherAssessment");

    if (options.length === 0) {
      select.replaceChildren(el("option", { value: "", text: "No hay otra evaluación con entregas" }));
      document.getElementById("compareBtn").disabled = true;
      return;
    }

    select.replaceChildren(...options.map((a) => el("option", { value: a.id, text: a.title })));
  } catch {
    // El contraste es opcional: si falla no debe tumbar el resto del panel.
  }
}

document.getElementById("compareBtn").addEventListener("click", async () => {
  const otherId = document.getElementById("otherAssessment").value;
  if (!otherId) return;

  const box = document.getElementById("contrastResult");
  box.replaceChildren(el("p", { class: "muted", text: "Comparando…" }));

  try {
    const result = await get(`/api/v1/assessments/${assessmentId}/contrast/${otherId}`);

    if (result.note) {
      box.replaceChildren(el("p", { class: "muted", text: result.note }));
      return;
    }

    const header = el("p", {
      class: "muted",
      style: "margin:.5rem 0 1rem;font-size:.9rem",
      text:
        `Brecha típica del grupo: ${result.groupGap.median.toFixed(2)} puntos. ` +
        `Se señalan quienes se apartan mucho de ese patrón.`
    });

    const rows = result.gaps.map((g) =>
      el("tr", {}, [
        td(g.studentName ?? g.studentId),
        td(g.gradeA?.toFixed(2) ?? "—", "numeric"),
        td(g.gradeB?.toFixed(2) ?? "—", "numeric"),
        td(g.gap.toFixed(2), "numeric"),
        el("td", {}, [
          result.flagged.some((f) => f.studentId === g.studentId)
            ? badge("Revisar", "danger")
            : el("span", { class: "muted", text: "—" })
        ])
      ])
    );

    box.replaceChildren(
      header,
      el("div", { class: "table-wrap" }, [
        el("table", {}, [
          el("thead", {}, [
            el("tr", {}, [
              el("th", { text: "Estudiante" }),
              el("th", { class: "numeric", text: result.a.title }),
              el("th", { class: "numeric", text: result.b.title }),
              el("th", { class: "numeric", text: "Brecha" }),
              el("th", { text: "" })
            ])
          ]),
          el("tbody", {}, rows)
        ])
      ])
    );
  } catch (error) {
    box.replaceChildren(el("p", { class: "muted", text: error.message }));
  }
});

detailDialog.querySelector("[data-close]").addEventListener("click", () => detailDialog.close());

/* ---------------- Arranque ---------------- */

const user = await requireSession();
renderTopbar(document.getElementById("topbar"), { user, active: "materias" });
await load();
