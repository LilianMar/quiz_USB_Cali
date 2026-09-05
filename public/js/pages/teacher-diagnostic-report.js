import { get } from "../api.js";
import { el, td, showAlert, hideAlert, renderTopbar, requireSession } from "../ui.js";
import { url } from "../base.js";
import { renderMath } from "../math.js";

/**
 * Reporte diagnóstico (Fase 4).
 *
 * El valor de un diagnóstico está en el AGREGADO, no en la nota individual.
 * Saber que Ana sacó 3,2 no sirve para planear nada; saber que el 70 % del grupo
 * falla «fracciones» decide cómo empieza la primera semana.
 *
 * De ahí el orden de la página: primero qué reforzar, luego qué preguntas se
 * fallan, y solo al final quién necesita acompañamiento — y ese último bloque
 * dice explícitamente que no es para calificar.
 */

const assessmentId = Number(window.location.pathname.split("/").pop());
const alertBox = document.getElementById("alert");

/** Umbrales de color. Bajo acierto no es «mal»: es dónde hay que enseñar. */
function level(pct) {
  if (pct === null || pct === undefined) return null;
  if (pct < 50) return 0;
  if (pct < 75) return 1;
  return 2;
}

function renderParticipation(p) {
  document.getElementById("participation").replaceChildren(
    ...[
      ["Presentaron", p.submitted],
      ["Matriculados", p.enrolled],
      ["Cobertura", p.coverage === null ? "—" : `${p.coverage}%`]
    ].map(([label, value]) =>
      el("div", { class: "stat" }, [
        el("div", { class: "value", text: String(value) }),
        el("div", { class: "label", text: label })
      ])
    )
  );

  // Un 80 % de acierto sobre 6 de 30 estudiantes se lee como si el grupo
  // estuviera bien, y no dice nada del grupo. El aviso es lo que evita
  // planear la primera semana sobre una muestra que no representa a nadie.
  const warning = document.getElementById("coverageWarning");
  if (p.coverage !== null && p.coverage < 70 && p.enrolled > 0) {
    warning.className = "alert warning show";
    warning.textContent =
      `Solo presentaron ${p.submitted} de ${p.enrolled} estudiantes. ` +
      `Con esa cobertura, los porcentajes describen a quienes respondieron, no al grupo.`;
  } else {
    hideAlert(warning);
  }
}

function renderTopics(topics) {
  const box = document.getElementById("byTopic");

  if (topics.length === 0) {
    box.replaceChildren(
      el("p", { class: "empty", text: "Todavía no hay entregas que analizar." })
    );
    return;
  }

  box.replaceChildren(
    ...topics.map((t) => {
      const lvl = level(t.accuracy);
      const bar = el("div", {
        class: `topic-bar ${lvl === 0 ? "low" : lvl === 1 ? "mid" : ""}`
      });
      bar.appendChild(el("span", { style: `width:${t.accuracy ?? 0}%` }));

      return el("div", { class: "topic-row" }, [
        el("div", { class: "topic-name", title: t.topic, text: t.topic }),
        bar,
        el("div", { class: "topic-pct", text: t.accuracy === null ? "—" : `${t.accuracy}%` })
      ]);
    })
  );
}

function renderHardest(items) {
  const box = document.getElementById("hardest");

  if (items.length === 0) {
    box.replaceChildren(el("p", { class: "empty", text: "Sin datos." }));
    return;
  }

  box.replaceChildren(
    ...items.map((q) =>
      el("div", { style: "padding:0.5rem 0; border-bottom:1px solid var(--border)" }, [
        el("div", { style: "display:flex; gap:0.7rem; align-items:baseline" }, [
          el("b", {
            style: "min-width:3.2rem; font-variant-numeric:tabular-nums",
            text: q.accuracy === null ? "—" : `${q.accuracy}%`
          }),
          el("span", { class: "item-stem", text: q.stem })
        ]),
        el("p", { class: "hint", style: "margin:0.15rem 0 0 3.9rem", text: q.topic })
      ])
    )
  );

  // Los enunciados llegan del banco con LaTeX; sin renderizar se leerian como
  // codigo y el reporte perderia justo lo que hace comparable a los items.
  for (const stem of box.querySelectorAll(".item-stem")) renderMath(stem);
}

function renderHeatmap(heatmap) {
  const head = document.getElementById("heatHead");
  const body = document.getElementById("heatBody");

  if (heatmap.students.length === 0) {
    head.replaceChildren();
    body.replaceChildren(
      el("tr", {}, [el("td", { class: "empty", text: "Todavía no hay entregas." })])
    );
    return;
  }

  head.replaceChildren(
    el("th", { scope: "col", text: "Estudiante" }),
    ...heatmap.topics.map((t) => el("th", { scope: "col", class: "topic-col", text: t }))
  );

  body.replaceChildren(
    ...heatmap.students.map((student) =>
      el("tr", {}, [
        td(student.studentName),
        ...heatmap.topics.map((topic) => {
          const value = student.topics[topic];
          const lvl = level(value);
          return el("td", {
            class: `heat-cell ${lvl === null ? "empty" : `l${lvl}`}`,
            text: value === undefined || value === null ? "—" : `${value}%`
          });
        })
      ])
    )
  );
}

async function init() {
  const user = await requireSession();
  renderTopbar(document.getElementById("topbar"), { user });
  document.getElementById("backLink").href = url(`/docente/evaluaciones/${assessmentId}`);

  try {
    const report = await get(`/api/v1/assessments/${assessmentId}/diagnostico`);

    document.title = `${report.assessment.title} | Reporte diagnóstico`;
    document.getElementById("title").textContent = report.assessment.title;
    document.getElementById("note").textContent = report.note;

    renderParticipation(report.participation);
    renderTopics(report.byTopic);
    renderHardest(report.hardest);
    renderHeatmap(report.heatmap);
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

init();
