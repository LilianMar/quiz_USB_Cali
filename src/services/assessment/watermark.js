"use strict";

const { sha256 } = require("../../lib/crypto");

/**
 * Marca de agua invisible en el enunciado.
 *
 * QUE RESUELVE Y QUE NO. No impide que un estudiante fotografie la pantalla y
 * la mande por WhatsApp —eso es imposible de impedir desde el navegador, la
 * captura la hace el sistema operativo—. Lo que hace es volver esa fuga
 * ATRIBUIBLE: si el texto reaparece, la marca dice de que intento salio.
 *
 * Disuade mas de lo que parece, precisamente porque el estudiante no puede
 * saber si la copia que comparte lo delata.
 *
 * COMO FUNCIONA. Se intercalan caracteres de ancho cero entre las palabras del
 * enunciado. Dos caracteres = un bit:
 *
 *   U+200B  ZERO WIDTH SPACE        -> bit 0
 *   U+200C  ZERO WIDTH NON-JOINER   -> bit 1
 *
 * Los bits codifican un identificador corto derivado del intento. No se
 * codifica el numero de intento en claro: se deriva por hash con la semilla,
 * de modo que ver una marca no permite construir la de otro estudiante.
 *
 * LIMITES HONESTOS, porque de esto depende que no se use como prueba:
 *
 *  - Una FOTO de la pantalla no conserva la marca. Solo sobrevive al
 *    copiar-y-pegar el texto. Cubre el caso de quien pasa el enunciado por
 *    chat, no el de quien manda una foto.
 *  - Copiar solo una parte del enunciado puede truncar la marca. Por eso el
 *    patron se repite tres veces a lo largo del texto: basta con un tercio del
 *    enunciado para recuperar una marca entera. Con menos, NO se concluye.
 *  - Un estudiante que sepa que existe puede limpiarla con una expresion
 *    regular. Sigue siendo util: hay que saber que esta.
 *
 * Ver EVALUACION_ANTITRAMPAS.md §7.7.
 */

const ZERO = "​"; // bit 0
const ONE = "‌"; // bit 1
const MARK_PATTERN = /[​‌]/g;

/** Cuantos bits lleva la marca. 16 bits = 65 536 combinaciones. */
const MARK_BITS = 16;

/**
 * Deriva la marca de un intento.
 *
 * El hash toma la semilla ADEMAS del identificador para que la marca no sea
 * predecible: conocer el intento 42 no basta para fabricar su marca sin
 * conocer tambien `watermark_seed`, que nunca sale del servidor.
 */
function markFor(attemptId, seed) {
  const digest = sha256(`${seed}:${attemptId}`);
  const value = parseInt(digest.slice(0, 8), 16) % 2 ** MARK_BITS;
  return value.toString(2).padStart(MARK_BITS, "0");
}

/**
 * Cuantas veces se repite la marca. Con tres copias, un tercio del texto
 * copiado basta para recuperar una entera. Medido, no supuesto.
 */
const REPEATS = 3;

/**
 * Inserta la marca en un texto.
 *
 * La primera version ponia UN bit por espacio. Con un enunciado de trece
 * palabras solo caben doce de los dieciseis bits, asi que la marca quedaba
 * incompleta —y una marca incompleta puede coincidir con la de otro
 * estudiante—. En un modulo cuyo resultado es "esto salio del examen de
 * Fulano", eso es una acusacion falsa. Ver PLAN.md §15, H-031.
 *
 * Ahora se reparte la secuencia entera entre los espacios disponibles: si hay
 * pocos, cada espacio lleva varios caracteres. La marca completa siempre entra.
 */
function embed(text, attemptId, seed) {
  if (!text) return text;

  const sequence = markFor(attemptId, seed).repeat(REPEATS);
  const encode = (bits) =>
    bits
      .split("")
      .map((b) => (b === "1" ? ONE : ZERO))
      .join("");

  const parts = String(text).split(" ");
  const slots = parts.length - 1;

  // Sin espacios donde repartir, la marca va al final. Menos discreto, pero
  // una marca visible al inspeccionar es mejor que una marca truncada.
  if (slots < 1) return text + encode(sequence);

  const perSlot = Math.ceil(sequence.length / slots);

  let out = "";
  for (let i = 0; i < parts.length; i += 1) {
    out += parts[i];
    if (i === parts.length - 1) break;
    out += encode(sequence.slice(i * perSlot, (i + 1) * perSlot)) + " ";
  }
  return out;
}

/**
 * Lee la marca de un texto sospechoso.
 *
 * Devuelve la cadena de bits recuperada, o null si no hay marca. Puede venir
 * desfasada —el texto se recorto por la mitad de una repeticion—, por eso
 * `identify` la trata como circular en vez de exigir que empiece en el bit 0.
 */
function extract(text) {
  if (!text) return null;
  const found = String(text).match(MARK_PATTERN);
  if (!found || found.length === 0) return null;
  return found.map((c) => (c === ONE ? "1" : "0")).join("");
}

/** Quita la marca. Se usa al mostrar el enunciado a la docente. */
function strip(text) {
  return text ? String(text).replace(MARK_PATTERN, "") : text;
}

/**
 * Identifica de que intento salio un texto filtrado.
 *
 * Recorre los intentos candidatos y busca la marca de cada uno dentro de los
 * bits recuperados, probando el texto como una secuencia circular. Devuelve
 * TODAS las coincidencias, no solo la primera: si dos intentos coinciden, eso
 * es informacion —significa que la marca recuperada es demasiado corta para
 * concluir— y ocultarlo produciria una acusacion falsa.
 */
function identify(leakedText, attempts) {
  const bits = extract(leakedText);

  // Se exige la marca COMPLETA. Con una lectura parcial la probabilidad de
  // senalar a quien no fue deja de ser despreciable, y este resultado se lee
  // como "de aqui salio": no puede apoyarse en una coincidencia de 9 bits.
  if (!bits || bits.length < MARK_BITS) {
    return {
      bits,
      matches: [],
      note:
        "El fragmento no conserva una marca completa. Hace falta mas texto " +
        "copiado tal cual, sin reescribir."
    };
  }

  // Secuencia circular: el recorte pudo empezar por la mitad del patron.
  const circular = bits + bits;
  const matches = [];

  for (const attempt of attempts) {
    const mark = markFor(attempt.id, attempt.watermarkSeed);
    if (circular.includes(mark)) {
      matches.push({ attemptId: attempt.id, studentName: attempt.studentName });
    }
  }

  let note = null;
  if (matches.length === 0) note = "Ningun intento coincide con esta marca.";
  else if (matches.length > 1) {
    note =
      "Coinciden varios intentos: la marca recuperada es demasiado corta para " +
      "atribuirla a una sola persona.";
  }

  return { bits, matches, note };
}

module.exports = {
  ZERO,
  ONE,
  MARK_BITS,
  markFor,
  embed,
  extract,
  strip,
  identify
};
