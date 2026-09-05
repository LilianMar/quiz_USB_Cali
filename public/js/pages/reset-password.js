import { post } from "../api.js";
import { showAlert, hideAlert, busy } from "../ui.js";
import { url } from "../base.js";

const form = document.getElementById("resetForm");
const alertBox = document.getElementById("alert");
const submitBtn = document.getElementById("submitBtn");
const tokenInput = document.getElementById("token");

const tokenFromUrl = new URLSearchParams(window.location.search).get("codigo");
if (tokenFromUrl) tokenInput.value = tokenFromUrl;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert(alertBox);

  const token = tokenInput.value.trim();
  const newPassword = document.getElementById("newPassword").value;

  if (!token || !newPassword) {
    showAlert(alertBox, "Completa el código y la contraseña nueva.");
    return;
  }

  const restore = busy(submitBtn, "Restableciendo...");

  try {
    await post("/api/v1/auth/reset-password", { token, newPassword });
    showAlert(alertBox, "Contraseña restablecida. Ya puedes iniciar sesión.", "success");
    form.reset();
    setTimeout(() => {
      window.location.href = url("/login");
    }, 1500);
  } catch (error) {
    showAlert(alertBox, error.message, "error", error.details);
    restore();
  }
});

tokenInput.focus();
