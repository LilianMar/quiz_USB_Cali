import { get } from "../api.js";
import { el, showAlert, renderHud, requireSession } from "../ui.js";

/**
 * Mis notas (Fase 5, Módulo 4).
 *
 * Muestra el DESGLOSE, no solo el número. En una evaluación 20/80, ver «3,0» sin
 * saber que 0,6 vino de la respuesta y 2,4 del procedimiento es lo que genera la
 * mitad de las reclamaciones.
 *
 * Y distingue «actual» de «definitiva» explícitamente: lo que aparece es el
 * promedio con lo cursado hasta hoy, no la nota final del curso. Confundirlas a
 * mitad de semestre asusta sin motivo.
 */

const alertBox = document.getElementById("alert");

function courseCard(course) {
  const card = el("div", { class: "panel", style: "margin-bottom:1rem" });

  card.appendChild(
    el("div", { style: "display:flex; justify-content:space-between; gap:1rem; align-items:baseline" }, [
      el("strong", { text: course.courseName }),
      el("span", {
        class: "display",
        style: "font-size:1.5rem",
        text: `${course.current ?? "—"}/${course.scaleMax}`
      })
    ])
  );

  card.appendChild(
    el("p", {
      class: "muted",
      style: "margin:.2rem 0 .8rem; font-size:.85rem",
      text: `Promedio con el ${course.coverage} % del curso ya calificado`
    })
  );

  for (const entry of course.entries) {
    const row = el("div", {
      style: "display:flex; justify-content:space-between; gap:1rem; padding:.4rem 0; border-top:1px solid rgba(255,255,255,.08)"
    });

    row.appendChild(
      el("span", {}, [
        el("div", { text: entry.title }),
        el("div", {
          class: "muted",
          style: "font-size:.82rem",
          text: `Vale el ${entry.weight} % del curso${entry.breakdown ? ` · ${entry.breakdown}` : ""}`
        })
      ])
    );

    row.appendChild(
      el("span", { style: "font-variant-numeric:tabular-nums; font-weight:700", text: String(entry.grade ?? "—") })
    );

    card.appendChild(row);

    if (entry.feedback) {
      card.appendChild(
        el("p", { style: "margin:.3rem 0 .5rem; font-size:.88rem", text: entry.feedback })
      );
    }
  }

  return card;
}

async function init() {
  const user = await requireSession();
  renderHud(document.getElementById("hud"), { user, stats: {} });

  try {
    const data = await get("/api/v1/my/libro");
    document.getElementById("note").textContent = data.note;

    const box = document.getElementById("courses");
    if (data.courses.length === 0) {
      box.replaceChildren(
        el("div", { class: "panel", style: "text-align:center" }, [
          el("strong", { text: "Todavía no hay notas publicadas" }),
          el("p", {
            class: "muted",
            style: "margin:.4rem 0 0; font-size:.92rem",
            text: "Aparecerán aquí cuando tu docente las publique."
          })
        ])
      );
      return;
    }

    box.replaceChildren(...data.courses.map(courseCard));
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

init();
