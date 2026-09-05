#!/usr/bin/env node
"use strict";

/**
 * Copia los archivos de KaTeX que el cliente necesita desde node_modules
 * hacia public/vendor/katex/, para servirlos desde el propio origen sin
 * depender de un CDN (la CSP no permite dominios externos y el entorno de
 * examen puede bloquear la red).
 *
 * Correr tras instalar o actualizar la version de katex:
 *   npm run vendor:katex
 */

const fs = require("fs");
const path = require("path");

const rootDir = path.join(__dirname, "..");
const katexDist = path.join(rootDir, "node_modules", "katex", "dist");
const targetDir = path.join(rootDir, "public", "vendor", "katex");

function copyFile(relSrc, relDest) {
  const src = path.join(katexDist, relSrc);
  const dest = path.join(targetDir, relDest || relSrc);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function copyDir(relSrc) {
  const src = path.join(katexDist, relSrc);
  for (const entry of fs.readdirSync(src)) {
    copyFile(path.join(relSrc, entry));
  }
}

if (!fs.existsSync(katexDist)) {
  console.error("No se encontro node_modules/katex/dist. Corre 'npm install' primero.");
  process.exit(1);
}

fs.rmSync(targetDir, { recursive: true, force: true });

copyFile("katex.mjs");
copyFile("katex.min.css");
copyFile(path.join("contrib", "auto-render.mjs"));
copyDir("fonts");

console.log(`KaTeX vendorizado en ${path.relative(rootDir, targetDir)}`);
