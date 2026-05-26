#!/usr/bin/env node
/**
 * Script para generar hash de contraseña para el panel admin
 * Uso: node generate-password-hash.js [contraseña]
 * Ejemplo: node generate-password-hash.js "mi_contraseña_segura"
 */

const bcrypt = require("bcryptjs");

const password = process.argv[2] || "admin123";

bcrypt.hash(password, 10, (err, hash) => {
  if (err) {
    console.error("Error al generar hash:", err);
    process.exit(1);
  }

  console.log("Contraseña:", password);
  console.log("Hash generado:");
  console.log(hash);
  console.log("\nAñade esto a variable ADMIN_PASSWORD_HASH en server.js o como variable de entorno:");
  console.log(`export ADMIN_PASSWORD_HASH="${hash}"`);
});
