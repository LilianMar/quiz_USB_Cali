"use strict";

const { finalizeDistractors, round, math } = require("../mathHelpers");
const { PYTHAGOREAN, EISENSTEIN, radianLabel, STEP_ANGLES } = require("./triples");

/**
 * Generadores de trigonometria.
 *
 * Escritos para el banco de Matematicas Fundamentales de la USB. Cubren los
 * mismos temas que las 60 preguntas fijas del banco original, pero cada
 * estudiante recibe valores distintos.
 *
 * CRITERIO DE DISENO: los valores salen de familias con respuesta EXACTA
 * (ternas pitagoricas, ternas de Eisenstein, angulos multiplos de 15°). Una
 * pregunta cuya correcta es "0.87" y su distractor "0.866" evalua redondeo, no
 * trigonometria.
 *
 * SOBRE LA VARIEDAD: varios de estos generadores estan limitados por su propio
 * dominio matematico, no por el codigo. Los valores de las funciones en angulos
 * notables son ~24 combinaciones porque ESAS son las que existen. Donde la
 * matematica lo permite (triangulos) se llega a miles de variantes; donde no,
 * la variedad la aporta tener varias preguntas distintas en el examen.
 *
 * NOTACION: las funciones se mantienen en español (sen, no sin) para no
 * cambiarle el idioma al contenido; como KaTeX no trae "sen" como operador,
 * se declara con \operatorname{}. El resto sigue la misma regla que
 * fundamentals.js: solo la expresion matematica va envuelta en \( ... \),
 * nunca la prosa alrededor.
 */

/** "sen"/"cos"/"tan" -> el comando LaTeX correspondiente, sin traducir el nombre. */
function fnLatex(fn) {
  return fn === "sen" ? "\\operatorname{sen}" : fn === "cos" ? "\\cos" : "\\tan";
}

/** "7π/12" | "π" | "2π" | "0" -> el cuerpo LaTeX equivalente, sin envolver. */
function radianBody(label) {
  if (label === "0") return "0";
  const [num, den] = label.split("/");
  const top = num.replace("π", "\\pi");
  return den ? `\\frac{${top}}{${den}}` : top;
}

function radianMath(label) {
  return label === "0" ? "0" : math(radianBody(label));
}

/**
 * Valor exacto de una funcion en un angulo notable ("1/2", "−√3/2",
 * "indefinida"...) -> LaTeX. "indefinida" es una palabra, no una formula, y se
 * deja como texto plano.
 */
function notableBody(value) {
  const negative = value.startsWith("−");
  let body = negative ? value.slice(1) : value;
  body = body.replace(/√(\d+)/g, "\\sqrt{$1}");

  const fracMatch = body.match(/^(.+)\/(\d+)$/);
  if (fracMatch) body = `\\frac{${fracMatch[1]}}{${fracMatch[2]}}`;

  return `${negative ? "-" : ""}${body}`;
}

function notableMath(value) {
  return value === "indefinida" ? value : math(notableBody(value));
}

/** "a/b" (razon en un triangulo) -> LaTeX con fraccion real. */
function ratioMath(value) {
  const [num, den] = value.split("/");
  return math(`\\frac{${num}}{${den}}`);
}

/** Angulos notables con sus valores exactos en texto. */
const NOTABLES = [
  { deg: 0, sin: "0", cos: "1", tan: "0" },
  { deg: 30, sin: "1/2", cos: "√3/2", tan: "√3/3" },
  { deg: 45, sin: "√2/2", cos: "√2/2", tan: "1" },
  { deg: 60, sin: "√3/2", cos: "1/2", tan: "√3" },
  { deg: 90, sin: "1", cos: "0", tan: "indefinida" },
  { deg: 120, sin: "√3/2", cos: "−1/2", tan: "−√3" },
  { deg: 135, sin: "√2/2", cos: "−√2/2", tan: "−1" },
  { deg: 150, sin: "1/2", cos: "−√3/2", tan: "−√3/3" },
  { deg: 180, sin: "0", cos: "−1", tan: "0" },
  { deg: 210, sin: "−1/2", cos: "−√3/2", tan: "√3/3" },
  { deg: 225, sin: "−√2/2", cos: "−√2/2", tan: "1" },
  { deg: 240, sin: "−√3/2", cos: "−1/2", tan: "√3" },
  { deg: 270, sin: "−1", cos: "0", tan: "indefinida" },
  { deg: 300, sin: "−√3/2", cos: "1/2", tan: "−√3" },
  { deg: 315, sin: "−√2/2", cos: "√2/2", tan: "−1" },
  { deg: 330, sin: "−1/2", cos: "√3/2", tan: "−√3/3" },
  { deg: 360, sin: "0", cos: "1", tan: "0" }
];

const ALL_VALUES = [
  "0", "1", "−1", "1/2", "−1/2", "√2/2", "−√2/2", "√3/2", "−√3/2",
  "√3/3", "−√3/3", "√3", "−√3", "2", "indefinida"
];

/* ---------------- Conversión de ángulos ---------------- */

function gradosARadianes(rng) {
  const deg = rng.pick(STEP_ANGLES);
  const correct = radianLabel(deg);

  const others = STEP_ANGLES.map(radianLabel).filter((label) => label !== correct);
  const distractors = finalizeDistractors(correct, rng.shuffle(others), 3, rng);

  return {
    topic: "Conversión de ángulos",
    stem: `¿Cuál es la medida en radianes de un ángulo de ${deg}°?`,
    correct: radianMath(correct),
    distractors: distractors.map(radianMath),
    explanation:
      `Se multiplica por ${math("\\pi/180")}: ` +
      `${math(`${deg}^\\circ \\times \\frac{\\pi}{180} = ${radianBody(correct)}`)} radianes.`
  };
}

function radianesAGrados(rng) {
  const deg = rng.pick(STEP_ANGLES);
  const label = radianLabel(deg);

  const others = STEP_ANGLES.filter((d) => d !== deg).map((d) => `${d}°`);

  return {
    topic: "Conversión de ángulos",
    stem: `¿A cuántos grados equivale un ángulo de ${radianMath(label)} radianes?`,
    correct: `${deg}°`,
    distractors: finalizeDistractors(`${deg}°`, rng.shuffle(others), 3, rng),
    explanation: `Se multiplica por ${math("180/\\pi")}: ${math(`${radianBody(label)} \\times \\frac{180}{\\pi} = ${deg}^\\circ`)}.`
  };
}

function conversionNumerica(rng) {
  // Cualquier ángulo entero: es un ítem de respuesta abierta con calculadora.
  const deg = rng.int(10, 350);
  const rad = round((deg * Math.PI) / 180, 4);

  return {
    topic: "Conversión de ángulos",
    stem: `Convierte ${deg}° a radianes. Escribe el resultado con 4 decimales.`,
    numeric: rad,
    tolerance: 0.0005,
    explanation: `${math(`${deg}^\\circ \\times \\frac{\\pi}{180} = ${rad}`)} radianes.`
  };
}

/* ---------------- Valores de las funciones ---------------- */

function valorNotable(rng) {
  const fn = rng.pick(["sen", "cos", "tan"]);
  const key = fn === "sen" ? "sin" : fn === "cos" ? "cos" : "tan";
  const angle = rng.pick(NOTABLES.filter((a) => a[key] !== "indefinida"));
  const correct = angle[key];

  return {
    topic: "Valores en ángulos notables",
    stem: `¿Cuál es el valor de ${math(`${fnLatex(fn)}(${angle.deg}^\\circ)`)}?`,
    correct: notableMath(correct),
    distractors: finalizeDistractors(
      correct,
      rng.shuffle(ALL_VALUES.filter((v) => v !== correct)),
      3,
      rng
    ).map(notableMath),
    explanation: `En la circunferencia unitaria, ${math(`${fnLatex(fn)}(${angle.deg}^\\circ) = ${notableBody(correct)}`)}.`
  };
}

/* ---------------- Triángulo rectángulo ---------------- */

/** Toma una terna pitagórica escalada al azar. */
function scaledTriple(rng) {
  const [a, b, c] = rng.pick(PYTHAGOREAN);
  const scale = rng.int(1, 6);
  return [a * scale, b * scale, c * scale];
}

function razonEnTriangulo(rng) {
  const [legA, legB, hip] = scaledTriple(rng);

  // Se elige cuál de los dos ángulos agudos es θ: duplica las variantes y
  // obliga a leer el enunciado en vez de aplicar una plantilla.
  const swapped = rng.chance();
  const [op, ady] = swapped ? [legB, legA] : [legA, legB];

  const fn = rng.pick(["sen", "cos", "tan"]);
  const correct = fn === "sen" ? `${op}/${hip}` : fn === "cos" ? `${ady}/${hip}` : `${op}/${ady}`;

  const rule =
    fn === "sen"
      ? "cateto opuesto sobre hipotenusa (SOH)"
      : fn === "cos"
        ? "cateto adyacente sobre hipotenusa (CAH)"
        : "cateto opuesto sobre cateto adyacente (TOA)";

  return {
    topic: "Razones trigonométricas",
    stem:
      `En un triángulo rectángulo, el cateto opuesto al ángulo θ mide ${op}, ` +
      `el cateto adyacente mide ${ady} y la hipotenusa mide ${hip}. ` +
      `¿Cuál es el valor de ${math(`${fnLatex(fn)}(\\theta)`)}?`,
    correct: ratioMath(correct),
    distractors: finalizeDistractors(
      correct,
      [`${ady}/${hip}`, `${op}/${hip}`, `${op}/${ady}`, `${ady}/${op}`, `${hip}/${op}`, `${hip}/${ady}`],
      3,
      rng
    ).map(ratioMath),
    explanation: `Por definición, ${fn} es ${rule}: ${ratioMath(correct)}.`
  };
}

function hipotenusa(rng) {
  const [legA, legB, hip] = scaledTriple(rng);

  // Dos modos: hallar la hipotenusa o hallar un cateto. El segundo es el que
  // suele fallar, porque exige despejar en vez de sumar.
  if (rng.chance(0.6)) {
    return {
      topic: "Teorema de Pitágoras",
      stem:
        `Los catetos de un triángulo rectángulo miden ${legA} y ${legB}. ` +
        `¿Cuánto mide la hipotenusa?`,
      correct: String(hip),
      distractors: finalizeDistractors(
        hip,
        [legA + legB, Math.abs(legB - legA), hip + rng.int(1, 5), legA * legB, hip - rng.int(1, 4)],
        3,
        rng
      ),
      explanation:
        `Por el teorema de Pitágoras: ` +
        `${math(`\\sqrt{${legA}^2 + ${legB}^2} = \\sqrt{${legA ** 2 + legB ** 2}} = ${hip}`)}.`
    };
  }

  const known = rng.chance() ? legA : legB;
  const missing = known === legA ? legB : legA;

  return {
    topic: "Teorema de Pitágoras",
    stem:
      `En un triángulo rectángulo la hipotenusa mide ${hip} y uno de los catetos ` +
      `mide ${known}. ¿Cuánto mide el otro cateto?`,
    correct: String(missing),
    distractors: finalizeDistractors(
      missing,
      [hip - known, hip + known, missing + rng.int(1, 5), Math.abs(missing - rng.int(2, 6))],
      3,
      rng
    ),
    explanation:
      `Se despeja: ${math(`\\sqrt{${hip}^2 - ${known}^2} = \\sqrt{${hip ** 2 - known ** 2}} = ${missing}`)}.`
  };
}

/* ---------------- Cuadrantes y signos ---------------- */

function cuadrante(rng) {
  const quadrant = rng.int(1, 4);
  const angle = rng.int((quadrant - 1) * 90 + 3, quadrant * 90 - 3);
  const fn = rng.pick(["seno", "coseno", "tangente"]);

  const positives = {
    1: ["seno", "coseno", "tangente"],
    2: ["seno"],
    3: ["tangente"],
    4: ["coseno"]
  };

  const isPositive = positives[quadrant].includes(fn);
  const correct = isPositive ? "Positivo" : "Negativo";

  return {
    topic: "Signos por cuadrante",
    stem: `Un ángulo de ${angle}° está en el ${quadrant}.º cuadrante. ¿Qué signo tiene su ${fn}?`,
    correct,
    distractors: [correct === "Positivo" ? "Negativo" : "Positivo", "Cero", "Indefinido"],
    explanation:
      `En el ${quadrant}.º cuadrante son positivas: ${positives[quadrant].join(", ")}. ` +
      `Por lo tanto el ${fn} de ${angle}° es ${correct.toLowerCase()}.`
  };
}

function coterminal(rng) {
  const base = rng.int(5, 355);
  const turns = rng.int(1, 3);
  const negative = rng.chance(0.3);

  const shown = negative ? base - 360 * turns : base + 360 * turns;

  return {
    topic: "Ángulos coterminales",
    stem: `¿Cuál es el ángulo coterminal de ${shown}° comprendido entre 0° y 360°?`,
    correct: `${base}°`,
    distractors: finalizeDistractors(
      `${base}°`,
      [`${360 - base}°`, `${(base + 180) % 360}°`, `${base + 360}°`, `${Math.abs(shown) % 360}°`],
      3,
      rng
    ),
    explanation: negative
      ? `Se suman vueltas completas hasta caer en el rango: ${math(`${shown}^\\circ + ${360 * turns}^\\circ = ${base}^\\circ`)}.`
      : `Se restan vueltas completas: ${math(`${shown}^\\circ - ${360 * turns}^\\circ = ${base}^\\circ`)}.`
  };
}

/* ---------------- Identidades ---------------- */

function identidadPitagorica(rng) {
  const [legA, legB, hip] = rng.pick(PYTHAGOREAN);

  const known = rng.pick(["sen", "cos"]);
  // Cuadrantes I y II: en ambos el seno es positivo; cambia el signo del coseno.
  const quadrant = rng.pick([1, 2]);
  const cosSign = quadrant === 1 ? "" : "−";

  const sinValue = `${legA}/${hip}`;
  const cosValue = `${cosSign}${legB}/${hip}`;

  const value = known === "sen" ? sinValue : cosValue;
  const correct = known === "sen" ? cosValue : sinValue;
  const other = known === "sen" ? "cos" : "sen";

  const ordinal = quadrant === 1 ? "1.er" : "2.º";

  /** "−5/13" | "5/13" -> LaTeX, sin envolver. */
  const signedRatioBody = (text) => {
    const negative = text.startsWith("−");
    const [num, den] = (negative ? text.slice(1) : text).split("/");
    return `${negative ? "-" : ""}\\frac{${num}}{${den}}`;
  };

  return {
    topic: "Identidad pitagórica",
    stem:
      `Si ${math(`${fnLatex(known)}(\\theta) = ${signedRatioBody(value)}`)} y θ está en el ${ordinal} cuadrante, ` +
      `¿cuál es el valor de ${math(`${fnLatex(other)}(\\theta)`)}?`,
    correct: math(signedRatioBody(correct)),
    distractors: finalizeDistractors(
      correct,
      [
        correct.startsWith("−") ? correct.slice(1) : `−${correct}`,
        `${hip}/${legA}`,
        `${hip}/${legB}`,
        `${legA}/${legB}`
      ],
      3,
      rng
    ).map((d) => math(signedRatioBody(d))),
    explanation:
      `De ${math("\\operatorname{sen}^2\\theta + \\cos^2\\theta = 1")} se despeja ${other}(θ). Con la terna ` +
      `(${legA}, ${legB}, ${hip}) el valor es ${math(signedRatioBody(correct))}; el signo lo fija el ` +
      `${ordinal} cuadrante.`
  };
}

/* ---------------- Ley de cosenos ---------------- */

function leyDeCosenos(rng) {
  // Se alterna entre 60° y 120°, ambos con familias de lados enteros.
  const useSixty = rng.chance(0.6);
  const family = useSixty ? EISENSTEIN.at60 : EISENSTEIN.at120;
  const [a, b, c] = rng.pick(family);
  const angle = useSixty ? 60 : 120;
  const cosLabel = useSixty ? "\\frac{1}{2}" : "-\\frac{1}{2}";
  const sign = useSixty ? "-" : "+";

  return {
    topic: "Ley de cosenos",
    stem:
      `En un triángulo, dos lados miden ${a} y ${b}, y el ángulo comprendido ` +
      `entre ellos es de ${angle}°. ¿Cuánto mide el tercer lado?`,
    correct: String(c),
    distractors: finalizeDistractors(
      c,
      [a + b, Math.abs(b - a), Math.round(Math.sqrt(a * a + b * b)), c + rng.int(1, 4), c - rng.int(1, 3)],
      3,
      rng
    ),
    explanation:
      `Por la ley de cosenos: ${math(`c^2 = ${a}^2 + ${b}^2 - 2(${a})(${b})\\cos(${angle}^\\circ)`)}. ` +
      `Como ${math(`\\cos(${angle}^\\circ) = ${cosLabel}`)}, queda ` +
      `${math(`c^2 = ${a * a} + ${b * b} ${sign} ${a * b} = ${c * c}`)}, de donde ${math(`c = ${c}`)}.`
  };
}

/* ---------------- Aplicación numérica ---------------- */

function alturaPorTangente(rng) {
  const angle = rng.pick([15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75]);
  const distance = rng.int(8, 95);
  const height = round(distance * Math.tan((angle * Math.PI) / 180), 2);

  return {
    topic: "Aplicaciones del triángulo rectángulo",
    stem:
      `Desde un punto situado a ${distance} m de la base de una torre, ` +
      `el ángulo de elevación hasta su punta es de ${angle}°. ` +
      `¿Cuál es la altura de la torre en metros? Redondea a 2 decimales.`,
    numeric: height,
    tolerance: 0.05,
    explanation:
      `${math(`\\tan(${angle}^\\circ) = \\dfrac{\\text{altura}}{${distance}}`)}, por lo tanto ` +
      `${math(`\\text{altura} = ${distance} \\times \\tan(${angle}^\\circ) = ${height}`)} m.`
  };
}

module.exports = {
  "trig.gradosARadianes": { fn: gradosARadianes, label: "Grados → radianes" },
  "trig.radianesAGrados": { fn: radianesAGrados, label: "Radianes → grados" },
  "trig.valorNotable": { fn: valorNotable, label: "Valores en ángulos notables" },
  "trig.razonEnTriangulo": { fn: razonEnTriangulo, label: "Razones en triángulo rectángulo" },
  "trig.hipotenusa": { fn: hipotenusa, label: "Teorema de Pitágoras" },
  "trig.cuadrante": { fn: cuadrante, label: "Signos por cuadrante" },
  "trig.coterminal": { fn: coterminal, label: "Ángulos coterminales" },
  "trig.identidadPitagorica": { fn: identidadPitagorica, label: "Identidad pitagórica" },
  "trig.leyDeCosenos": { fn: leyDeCosenos, label: "Ley de cosenos" },
  "trig.conversionNumerica": { fn: conversionNumerica, label: "Conversión (respuesta numérica)" },
  "trig.alturaPorTangente": { fn: alturaPorTangente, label: "Altura por tangente (numérica)" }
};
