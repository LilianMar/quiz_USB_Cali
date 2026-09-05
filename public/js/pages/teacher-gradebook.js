import { get } from "../api.js";
import { el, td, showAlert, hideAlert, renderTopbar, requireSession } from "../ui.js";
import { url } from "../base.js";

/**
 * Libro de calificaciones (Fase 5, Módulo 4).
 *
 * Responde «¿cómo va este estudiante?» y «¿cómo va el grupo?» sin abrir una hoja
 * de cálculo.
 *
 * LA DISTINCIÓN QUE LA PANTALLA INSISTE EN MANTENER: «actual» y «proyectada» no
 * son lo mismo. A mitad de semestre, un estudiante con 5,0 en todo lo entregado
 * tiene una proyectada de 2,5 —porque le faltan pesos por cursar— y eso no es
 * «va mal», es «todavía no ha terminado». Mostrar solo la proyectada alarma sin
 * motivo; mostrar solo la actual tranquiliza de más. Van las dos, con nombres
 * distintos y la cobertura al lado.
 */

const courseId = Number(window.location.pathname.split("/").pop());
const alertBox = document.getElementById("alert");

let data = null;
let groupId = null;

/* ---------------- Estadísticas ---------------- */

function renderStats() {
  const s = data.stats;

  document.getElementById("stats").replaceChildren(
    ...[
      ["Estudiantes", data.rows.length],
      ["Promedio", s.average ?? "—"],
      ["Mediana", s.median ?? "—"],
      ["Aprueban", s.passing === null ? "—" : `${s.passing}%`],
      ["Pesos", `${data.weights.total}%`]
    ].map(([label, value]) =>
      el("div", { class: "stat" }, [
        el("div", { class: "value", text: String(value) }),
        el("div", { class: "label", text: label })
      ])
    )
  );

  const warning = document.getElementById("weightWarning");
  if (!data.weights.ok) {
    warning.className = "alert warning show";
    warning.textContent = data.weights.warning;
  } else if (s.note) {
    // Cuando promedio y mediana se separan, esa distancia ES la información.
    warning.className = "alert warning show";
    warning.textContent = s.note;
  } else {
    hideAlert(warning);
  }
}

/* ---------------- Matriz ---------------- */

function renderMatrix() {
  const head = document.getElementById("matrixHead");
  const body = document.getElementById("matrixBody");

  if (data.rows.length === 0) {
    head.replaceChildren();
    body.replaceChildren(
      el("tr", {}, [el("td", { class: "empty", text: "No hay estudiantes matriculados." })])
    );
    return;
  }

  head.replaceChildren(
    el("th", { scope: "col", text: "Estudiante" }),
    ...data.assessments.map((a) =>
      el("th", { scope: "col", class: "gb-assessment" }, [
        el("span", { text: a.title }),
        el("span", { class: "gb-weight", text: `${a.weight}%` })
      ])
    ),
    el("th", { scope: "col", class: "gb-cell", text: "Actual" }),
    el("th", { scope: "col", class: "gb-cell", text: "Proyectada" }),
    el("th", { scope: "col", class: "gb-cell", text: "Cursado" })
  );

  body.replaceChildren(
    ...data.rows.map((row) =>
      el("tr", {}, [
        td(row.studentName),
        ...row.cells.map((cell) =>
          el("td", {
            class: `gb-cell ${cell.status === "graded" ? "" : cell.status}`,
            // Un guión y un punto no son lo mismo: «no presentó» frente a
            // «está calificada pero sin publicar».
            title:
              cell.status === "missing"
                ? "Sin entrega"
                : cell.status === "unpublished"
                  ? "Calificada, sin publicar"
                  : "",
            text:
              cell.status === "graded"
                ? String(cell.grade ?? "—")
                : cell.status === "unpublished"
                  ? "·"
                  : "—"
          })
        ),
        el("td", {
          class: `gb-final ${row.passing === false ? "fails" : ""}`,
          text: row.current === null ? "—" : String(row.current)
        }),
        el("td", { class: "gb-projected", text: row.projected === null ? "—" : String(row.projected) }),
        el("td", { class: "gb-projected", text: `${row.coverage}%` })
      ])
    )
  );
}

/* ---------------- Distribución ---------------- */

function renderDistribution() {
  const box = document.getElementById("distribution");
  const dist = data.stats.distribution;
  const max = Math.max(1, ...dist.map((d) => d.count));

  box.replaceChildren(
    ...dist.map((band) => {
      const bar = el("div", { class: `dist-bar ${band.passing ? "" : "fails"}` });
      bar.appendChild(el("span", { style: `width:${(band.count / max) * 100}%` }));

      return el("div", { class: "dist-row" }, [
        el("div", { class: "hint", text: band.label }),
        bar,
        el("div", { class: "dist-count", text: String(band.count) })
      ]);
    })
  );
}

/* ---------------- Filtro por grupo ---------------- */

document.getElementById("groupFilter").addEventListener("change", (event) => {
  groupId = event.target.value ? Number(event.target.value) : null;
  load();
});

function syncExport() {
  document.getElementById("exportBtn").href = url(
    `/api/v1/courses/${courseId}/libro.csv${groupId ? `?grupo=${groupId}` : ""}`
  );
}

/* ---------------- Carga ---------------- */

async function load() {
  hideAlert(alertBox);

  try {
    data = await get(`/api/v1/courses/${courseId}/libro${groupId ? `?grupo=${groupId}` : ""}`);

    document.title = `${data.course.name} | Libro de calificaciones`;
    document.getElementById("title").textContent = `Libro · ${data.course.name}`;
    document.getElementById("note").textContent = data.note;
    document.getElementById("courseLink").href = url(`/docente/materias/${courseId}`);

    const filter = document.getElementById("groupFilter");
    if (filter.children.length === 0) {
      filter.replaceChildren(
        el("option", { value: "", text: "Todos los grupos" }),
        ...data.groups.map((g) => el("option", { value: g.id, text: g.name }))
      );
    }

    syncExport();
    renderStats();
    renderMatrix();
    renderDistribution();
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

async function init() {
  const user = await requireSession();
  renderTopbar(document.getElementById("topbar"), { user });
  await load();
}

init();
