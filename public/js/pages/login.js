import { post } from "../api.js";
import { showAlert, hideAlert, busy } from "../ui.js";
import { url } from "../base.js";

const form = document.getElementById("loginForm");
const alertBox = document.getElementById("alert");
const submitBtn = document.getElementById("submitBtn");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  if (!email || !password) {
    showAlert(alertBox, "Escribe tu correo y tu contraseña.");
    return;
  }

  const restore = busy(submitBtn, "Verificando...");

  try {
    const data = await post("/api/v1/auth/login", { email, password });
    // redirectTo llega del servidor con el prefijo ya puesto; el respaldo no.
    window.location.href = data.redirectTo || url("/");
  } catch (error) {
    showAlert(alertBox, error.message, "error", error.details);
    restore();
  }
});

document.getElementById("email").focus();
