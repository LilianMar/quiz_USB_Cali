"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/**
 * Almacenamiento de procedimientos (Fase 3).
 *
 * Guarda las fotos de los examenes hechos a mano. Son datos personales de
 * menores de edad en algunos casos, con la letra y el nombre del estudiante
 * visibles, asi que el archivo importa tanto como la nota.
 *
 * CINCO REGLAS, cada una cerrando un fallo conocido de las subidas de archivos:
 *
 *  1. FUERA DEL WEBROOT. Viven en storage/uploads/, que express.static no sirve.
 *     Un archivo servido como estatico es un archivo publico para cualquiera que
 *     adivine la URL.
 *
 *  2. EL NOMBRE EN DISCO LO PONE EL SERVIDOR. Un UUID, nunca el nombre que
 *     mando el navegador. `../../etc/passwd` y `foto.jpg.php` dejan de ser un
 *     problema si el nombre original solo se guarda como texto en la base.
 *
 *  3. EL TIPO SE DEDUCE DEL CONTENIDO, no de lo que diga el cliente. La cabecera
 *     `Content-Type` la elige quien sube; los primeros bytes del archivo, no.
 *
 *  4. TAMANO MAXIMO, comprobado mientras se escribe y no despues. Comprobarlo al
 *     final significa haber escrito ya el archivo de 2 GB en el disco.
 *
 *  5. SHA-256 DE CADA ARCHIVO. Permite detectar duplicados —dos estudiantes que
 *     entregan la misma foto— y demuestra que el archivo no se altero desde que
 *     se subio, que es lo que sostiene una nota ante una reclamacion.
 */

/**
 * Firmas de archivo permitidas.
 *
 * Solo imagenes y PDF: es lo que sale de la camara de un telefono o de un
 * escaner. No hay ningun motivo para aceptar mas, y cada formato de mas es
 * superficie de ataque.
 */
const SIGNATURES = [
  { mime: "image/jpeg", ext: ".jpg", bytes: [0xff, 0xd8, 0xff] },
  { mime: "image/png", ext: ".png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: "application/pdf", ext: ".pdf", bytes: [0x25, 0x50, 0x44, 0x46] },
  { mime: "image/webp", ext: ".webp", bytes: [0x52, 0x49, 0x46, 0x46], offset: 0, riff: "WEBP" },
  { mime: "image/heic", ext: ".heic", bytes: [0x66, 0x74, 0x79, 0x70], offset: 4 }
];

/**
 * Identifica el tipo real por los primeros bytes.
 *
 * Devuelve null si no reconoce el contenido. Es deliberadamente una lista
 * blanca: lo que no se reconoce, no entra.
 */
function sniffType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  for (const sig of SIGNATURES) {
    const offset = sig.offset || 0;
    const matches = sig.bytes.every((byte, i) => buffer[offset + i] === byte);
    if (!matches) continue;

    // WEBP es un contenedor RIFF: hay que mirar tambien el subtipo, o cualquier
    // .wav entraria como imagen.
    if (sig.riff && buffer.slice(8, 12).toString("ascii") !== sig.riff) continue;

    return { mime: sig.mime, ext: sig.ext };
  }

  return null;
}

/**
 * Nombre de archivo seguro para descarga.
 *
 * El nombre original se conserva para que la docente reconozca el archivo, pero
 * se limpia antes de devolverlo en una cabecera `Content-Disposition`: un
 * nombre con comillas o saltos de linea permite inyectar cabeceras.
 */
function safeFileName(original, fallback = "procedimiento") {
  // Los caracteres de control van como ESCAPES y no literales: escritos
  // en crudo convierten este archivo en binario para grep, los diffs y
  // cualquier linter, que dejan de poder leerlo. Ver PLAN.md, H-051.
  const base = path
    .basename(String(original || ""))
    .replace(/[\u0000-\u001f\u007f"\\/:*?<>|]/g, "")
    .trim()
    .slice(0, 120);

  return base || fallback;
}

/**
 * Ruta en disco de una clave de almacenamiento.
 *
 * Se reparte en subcarpetas por los dos primeros caracteres del UUID. Con
 * cuarenta estudiantes por grupo y varios grupos por semestre, un solo
 * directorio con miles de archivos se vuelve lento de listar en cualquier
 * sistema de archivos.
 *
 * Ademas comprueba que la ruta resultante caiga DENTRO del directorio de
 * subidas: es la defensa contra una clave manipulada que intente salir con
 * `..`. Las claves las genera el servidor, pero esta comprobacion es lo que
 * hace que siga siendo cierto si alguien cambia eso mañana.
 */
function resolveStoragePath(uploadDir, storageKey) {
  if (!/^[a-f0-9]{8}-[a-f0-9-]{27}\.[a-z0-9]{3,4}$/i.test(String(storageKey))) {
    throw new Error("Clave de almacenamiento no valida.");
  }

  const shard = storageKey.slice(0, 2);
  const full = path.resolve(uploadDir, shard, storageKey);

  if (!full.startsWith(path.resolve(uploadDir) + path.sep)) {
    throw new Error("La ruta del adjunto sale del directorio de subidas.");
  }

  return full;
}

function createStorage({ uploadDir, maxBytes }) {
  /**
   * Guarda un archivo ya leido en memoria.
   *
   * Recibe un Buffer y no un flujo porque el limite de tamano de Express ya
   * acota lo que puede llegar: aceptar un flujo aqui obligaria a duplicar ese
   * control y a limpiar archivos a medio escribir.
   */
  function save(buffer, { originalName, uploadedBy }) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new Error("El archivo esta vacio.");
    }

    if (buffer.length > maxBytes) {
      throw new Error(
        `El archivo supera el maximo de ${Math.round(maxBytes / (1024 * 1024))} MB.`
      );
    }

    const type = sniffType(buffer);
    if (!type) {
      throw new Error(
        "Formato no reconocido. Se aceptan fotos (JPG, PNG, HEIC, WebP) y PDF."
      );
    }

    const storageKey = `${crypto.randomUUID()}${type.ext}`;
    const destination = resolveStoragePath(uploadDir, storageKey);

    fs.mkdirSync(path.dirname(destination), { recursive: true });
    // 0o600: solo el usuario del proceso. Estos archivos llevan el nombre y la
    // letra de un estudiante; no tienen por que ser legibles para otros
    // usuarios de la maquina.
    fs.writeFileSync(destination, buffer, { mode: 0o600 });

    return {
      storageKey,
      originalName: safeFileName(originalName),
      mimeType: type.mime,
      sizeBytes: buffer.length,
      sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
      uploadedBy
    };
  }

  function read(storageKey) {
    return fs.readFileSync(resolveStoragePath(uploadDir, storageKey));
  }

  function exists(storageKey) {
    try {
      return fs.existsSync(resolveStoragePath(uploadDir, storageKey));
    } catch {
      return false;
    }
  }

  /**
   * Borra el archivo del disco.
   *
   * No falla si ya no esta: borrar dos veces no es un error, y hacer que lo sea
   * impediria limpiar una fila cuyo archivo se perdio.
   */
  function remove(storageKey) {
    try {
      fs.unlinkSync(resolveStoragePath(uploadDir, storageKey));
      return true;
    } catch (error) {
      if (error.code === "ENOENT") return false;
      throw error;
    }
  }

  /** Comprueba que el archivo en disco sigue siendo el que se subio. */
  function verify(storageKey, expectedSha256) {
    if (!exists(storageKey)) return false;
    const actual = crypto.createHash("sha256").update(read(storageKey)).digest("hex");
    return actual === expectedSha256;
  }

  return { save, read, exists, remove, verify, uploadDir, maxBytes };
}

module.exports = { createStorage, sniffType, safeFileName, resolveStoragePath, SIGNATURES };
