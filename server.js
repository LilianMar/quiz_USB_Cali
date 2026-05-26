const express = require("express");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const session = require("express-session");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
const RESULTS_FILE = path.join(DATA_DIR, "results.json");
const APPROVALS_FILE = path.join(DATA_DIR, "approvals.json");
const CONFIG_FILE = path.join(DATA_DIR, "admin-config.json");

const ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH || "$2b$10$hbwyRIkWVCf5C1WR7ReF/ucBOXdHWSOWCDvr4cGATYLBK66.fJvx2"; // Hash de "admin123"
const SESSION_SECRET = process.env.SESSION_SECRET || "your-secret-key-change-in-production";

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
      maxAge: 6 * 60 * 60 * 1000
    }
  })
);
app.use(express.static(path.join(__dirname, "public")));

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(RESULTS_FILE)) {
    fs.writeFileSync(RESULTS_FILE, "[]", "utf8");
  }
  if (!fs.existsSync(APPROVALS_FILE)) {
    fs.writeFileSync(APPROVALS_FILE, "[]", "utf8");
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

function readApprovals() {
  ensureDataFile();
  const content = fs.readFileSync(APPROVALS_FILE, "utf8");
  return JSON.parse(content);
}

function writeApprovals(approvals) {
  fs.writeFileSync(APPROVALS_FILE, JSON.stringify(approvals, null, 2), "utf8");
}

function sanitizeText(value, maxLength = 120) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

/* ========== MIDDLEWARE DE AUTENTICACIÓN ========== */

function requireAdminAuth(req, res, next) {
  if (req.session && req.session.adminAuthenticated) {
    next();
  } else {
    res.status(401).json({ error: "No autorizado. Inicia sesión en el panel admin." });
  }
}

function requireAdminAuthPage(req, res, next) {
  if (req.session && req.session.adminAuthenticated) {
    next();
  } else {
    res.redirect("/admin/login");
  }
}

/* ========== ENDPOINTS DE AUTENTICACIÓN ========== */

app.get("/admin/login", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin-login.html"));
});

app.post("/api/admin-login", (req, res) => {
  try {
    const password = req.body.password || "";

    bcrypt.compare(password, ADMIN_PASSWORD_HASH, (err, match) => {
      if (err || !match) {
        return res.status(401).json({ error: "Contraseña incorrecta." });
      }

      req.session.adminAuthenticated = true;
      res.json({ ok: true, message: "Autenticación exitosa." });
    });
  } catch (error) {
    res.status(500).json({ error: "Error en la autenticación." });
  }
});

app.post("/api/admin-logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: "Error al cerrar sesión." });
    }
    res.json({ ok: true, message: "Sesión cerrada." });
  });
});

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

app.get("/api/results", requireAdminAuth, (_req, res) => {
  try {
    const results = readResults();
    res.json(results);
  } catch (error) {
    res.status(500).json({ error: "No se pudieron cargar los resultados." });
  }
});

app.get("/api/results.csv", requireAdminAuth, (_req, res) => {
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

app.get("/admin", requireAdminAuthPage, (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

/* ========== ENDPOINTS DE APROBACIÓN ========== */

app.post("/api/register-arrival", (req, res) => {
  try {
    const name = sanitizeText(req.body.name, 80);
    if (!name) {
      return res.status(400).json({ error: "El nombre es obligatorio." });
    }

    const approvals = readApprovals();
    const existing = approvals.find((a) => a.name.toLowerCase() === name.toLowerCase());

    if (existing) {
      return res.status(400).json({ error: "Este nombre ya está registrado en la lista de llegada." });
    }

    const approval = {
      id: Date.now().toString(36),
      name,
      registeredAt: new Date().toISOString(),
      status: "pending",
      approvedAt: null,
      declinedAt: null
    };

    approvals.push(approval);
    writeApprovals(approvals);

    res.json({ ok: true, approval });
  } catch (error) {
    res.status(500).json({ error: "No se pudo registrar la llegada." });
  }
});

app.get("/api/pending-students", requireAdminAuth, (_req, res) => {
  try {
    const approvals = readApprovals();
    res.json(approvals);
  } catch (error) {
    res.status(500).json({ error: "No se pudieron cargar los estudiantes." });
  }
});

app.post("/api/approve-student", requireAdminAuth, (req, res) => {
  try {
    const studentId = sanitizeText(req.body.id, 50);
    if (!studentId) {
      return res.status(400).json({ error: "ID del estudiante requerido." });
    }

    const approvals = readApprovals();
    const student = approvals.find((a) => a.id === studentId);

    if (!student) {
      return res.status(404).json({ error: "Estudiante no encontrado." });
    }

    student.status = "approved";
    student.approvedAt = new Date().toISOString();
    writeApprovals(approvals);

    res.json({ ok: true, student });
  } catch (error) {
    res.status(500).json({ error: "No se pudo aprobar al estudiante." });
  }
});

app.post("/api/decline-student", requireAdminAuth, (req, res) => {
  try {
    const studentId = sanitizeText(req.body.id, 50);
    if (!studentId) {
      return res.status(400).json({ error: "ID del estudiante requerido." });
    }

    const approvals = readApprovals();
    const student = approvals.find((a) => a.id === studentId);

    if (!student) {
      return res.status(404).json({ error: "Estudiante no encontrado." });
    }

    student.status = "declined";
    student.declinedAt = new Date().toISOString();
    writeApprovals(approvals);

    res.json({ ok: true, student });
  } catch (error) {
    res.status(500).json({ error: "No se pudo declinar al estudiante." });
  }
});

app.post("/api/check-approval", (req, res) => {
  try {
    const name = sanitizeText(req.body.name, 80);
    if (!name) {
      return res.status(400).json({ error: "El nombre es obligatorio." });
    }

    const approvals = readApprovals();
    const student = approvals.find((a) => a.name.toLowerCase() === name.toLowerCase());

    if (!student) {
      return res.json({ status: "not_registered" });
    }

    res.json({ status: student.status });
  } catch (error) {
    res.status(500).json({ error: "No se pudo verificar la aprobación." });
  }
});

ensureDataFile();
app.listen(PORT, () => {
  console.log(`Quiz ejecutandose en http://localhost:${PORT}`);
});
