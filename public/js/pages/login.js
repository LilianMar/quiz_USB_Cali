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

/* ---------------- Recuperar contraseña ---------------- */

const forgotDialog = document.getElementById("forgotDialog");
const forgotForm = document.getElementById("forgotForm");
const forgotAlert = document.getElementById("forgotAlert");
const forgotEmail = document.getElementById("forgotEmail");

document.getElementById("forgotLink").addEventListener("click", (event) => {
  event.preventDefault();
  hideAlert(forgotAlert);
  // Si ya escribió el correo arriba, no se lo hacemos escribir dos veces.
  forgotEmail.value = document.getElementById("email").value.trim();
  forgotDialog.showModal();
  forgotEmail.focus();
});

forgotDialog.querySelector("[data-close]").addEventListener("click", () => forgotDialog.close());

forgotForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(forgotAlert);

  const email = forgotEmail.value.trim();
  if (!email) {
    showAlert(forgotAlert, "Escribe tu correo.");
    return;
  }

  const restore = busy(document.getElementById("forgotSendBtn"), "Enviando...");

  try {
    const data = await post("/api/v1/auth/forgot-password", { email });
    // El servidor responde lo mismo exista o no la cuenta, a propósito: decir
    // "ese correo no está registrado" permitiría averiguar quién estudia aquí.
    showAlert(forgotAlert, data.message, "success");
    forgotForm.reset();
  } catch (error) {
    showAlert(forgotAlert, error.message, "error", error.details);
  } finally {
    restore();
  }
});
