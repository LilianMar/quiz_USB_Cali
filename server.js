const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
const RESULTS_FILE = path.join(DATA_DIR, "results.json");

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(RESULTS_FILE)) {
    fs.writeFileSync(RESULTS_FILE, "[]", "utf8");
  }
}

function readResults() {
  ensureDataFile();
  const content = fs.readFileSync(RESULTS_FILE, "utf8");
  return JSON.parse(content);
}

function writeResults(results) {
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2), "utf8");
}

function sanitizeText(value, maxLength = 120) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

app.post("/api/submit", (req, res) => {
  try {
    const name = sanitizeText(req.body.name, 80);
    const totalQuestions = Number(req.body.totalQuestions);
    const correctAnswers = Number(req.body.correctAnswers);
    const violations = Number(req.body.violations || 0);
    const events = Array.isArray(req.body.events) ? req.body.events : [];

    if (!name) {
      return res.status(400).json({ error: "El nombre es obligatorio." });
    }

    if (!Number.isFinite(totalQuestions) || totalQuestions <= 0) {
      return res.status(400).json({ error: "Total de preguntas invalido." });
    }

    if (!Number.isFinite(correctAnswers) || correctAnswers < 0 || correctAnswers > totalQuestions) {
      return res.status(400).json({ error: "Numero de respuestas correctas invalido." });
    }

    const grade = Number(((correctAnswers * 5) / totalQuestions).toFixed(2));

    const result = {
      id: Date.now().toString(36),
      submittedAt: new Date().toISOString(),
      name,
      totalQuestions,
      correctAnswers,
      grade,
      violations,
      events: events.map((e) => ({
        type: sanitizeText(e.type, 40),
        timestamp: sanitizeText(e.timestamp, 40),
        elapsedSeconds: Number(e.elapsedSeconds || 0)
      }))
    };

    const results = readResults();
    results.push(result);
    writeResults(results);

    res.json({ ok: true, result });
  } catch (error) {
    res.status(500).json({ error: "No se pudo guardar el resultado." });
  }
});

app.get("/api/results", (_req, res) => {
  try {
    const results = readResults();
    res.json(results);
  } catch (error) {
    res.status(500).json({ error: "No se pudieron cargar los resultados." });
  }
});

app.get("/api/results.csv", (_req, res) => {
  try {
    const results = readResults();
    const header = [
      "fecha",
      "nombre",
      "correctas",
      "total",
      "nota_sobre_5",
      "cambios_de_foco"
    ];

    const rows = results.map((r) => [
      r.submittedAt,
      `"${String(r.name).replaceAll("\"", "\"\"")}"`,
      r.correctAnswers,
      r.totalQuestions,
      r.grade,
      r.violations
    ]);

    const csv = [header.join(","), ...rows.map((row) => row.join(","))].join("\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="resultados_quiz.csv"');
    res.send(csv);
  } catch (error) {
    res.status(500).send("No se pudo generar el CSV.");
  }
});

app.get("/admin", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

ensureDataFile();
app.listen(PORT, () => {
  console.log(`Quiz ejecutandose en http://localhost:${PORT}`);
});
