import { post } from "../api.js";
import { showAlert, hideAlert, busy } from "../ui.js";
import { url } from "../base.js";

const form = document.getElementById("registerForm");
const alertBox = document.getElementById("alert");
const submitBtn = document.getElementById("submitBtn");
const codeInput = document.getElementById("enrollCode");

// El código se comparte en clase y se transcribe a mano: normalizarlo evita
// fallos por minúsculas o espacios pegados al copiar.
codeInput.addEventListener("input", () => {
  const start = codeInput.selectionStart;
  codeInput.value = codeInput.value.toUpperCase().replace(/\s+/g, "");
  codeInput.setSelectionRange(start, start);
});

// El código puede venir en el enlace que comparta la docente: /registro?codigo=XXXX
const codeFromUrl = new URLSearchParams(window.location.search).get("codigo");
if (codeFromUrl) codeInput.value = codeFromUrl.toUpperCase().replace(/\s+/g, "");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const payload = {
    enrollCode: codeInput.value.trim(),
    fullName: document.getElementById("fullName").value.trim(),
    email: document.getElementById("email").value.trim(),
    documentId: document.getElementById("documentId").value.trim(),
    password: document.getElementById("password").value
  };

  if (!payload.enrollCode || !payload.fullName || !payload.email || !payload.password) {
    showAlert(alertBox, "Completa todos los campos obligatorios.");
    return;
  }

  const restore = busy(submitBtn, "Creando cuenta...");

  try {
    const data = await post("/api/v1/auth/register", payload);
    showAlert(
      alertBox,
      `Cuenta creada. Quedaste matriculado en ${data.course.name} (${data.course.group}).`,
      "success"
    );
    setTimeout(() => {
      // redirectTo llega del servidor con el prefijo ya puesto; el respaldo no.
      window.location.href = data.redirectTo || url("/estudiante");
    }, 1200);
  } catch (error) {
    showAlert(alertBox, error.message, "error", error.details);
    restore();
  }
});

codeInput.focus();
