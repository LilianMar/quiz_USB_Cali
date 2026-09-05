"use strict";

const {
  simplifyFraction,
  isPrime,
  finalizeDistractors,
  signedTerm,
  math
} = require("../mathHelpers");

/**
 * Generadores de matematicas fundamentales.
 *
 * Portados desde reference/diagnostico_saberes_previos.html conservando su
 * contenido: los enunciados, los distractores y las explicaciones son los
 * mismos. El unico cambio de fondo es que reciben el generador de aleatoriedad
 * como parametro en vez de usar Math.random(), para que cada item sea
 * reproducible a partir de su semilla.
 *
 * Contrato de todos ellos:
 *   (rng) => { topic, stem, correct, distractors[], explanation }
 *
 * NOTACION: toda expresion matematica (no la prosa alrededor) va envuelta en
 * \( ... \) para que el cliente la renderice con KaTeX (ver public/js/math.js).
 * Un numero entero suelto no necesita envoltura: ya se lee bien como texto.
 */

const OP_LATEX = { "+": "+", "-": "-", "×": "\\times", "÷": "\\div" };

/** "3/4" o "-3/4" -> "\frac{3}{4}" o "-\frac{3}{4}"; un entero se deja igual. */
function fractionLatex(value) {
  const str = String(value);
  const match = str.match(/^(-)?(\d+)\/(\d+)$/);
  if (!match) return str;
  const [, sign, num, den] = match;
  return `${sign ? "-" : ""}\\frac{${num}}{${den}}`;
}

function negativos(rng) {
  const a = rng.nonZero(-20, 20);
  const b = rng.nonZero(-20, 20);
  const op = rng.pick(["+", "-", "×"]);
  const opLatex = OP_LATEX[op];

  const correct = op === "+" ? a + b : op === "-" ? a - b : a * b;

  return {
    topic: "Operaciones con números negativos",
    stem: `¿Cuál es el resultado de ${math(`(${a}) ${opLatex} (${b})`)}?`,
    correct: String(correct),
    distractors: finalizeDistractors(
      correct,
      [Math.abs(a) + Math.abs(b), Math.abs(a) - Math.abs(b), -correct, correct + rng.int(2, 5)],
      3,
      rng
    ),
    explanation:
      `Al operar con números negativos se aplican las reglas de los signos: ` +
      `${math(`(${a}) ${opLatex} (${b}) = ${correct}`)}.`
  };
}

function fracciones(rng) {
  const a = rng.nonZero(-9, 9);
  const b = rng.int(2, 9);
  const c = rng.nonZero(-9, 9);
  const d = rng.int(2, 9);
  const op = rng.pick(["+", "-", "×", "÷"]);
  const opLatex = OP_LATEX[op];

  let correct;
  let raw;

  if (op === "+") {
    correct = simplifyFraction(a * d + c * b, b * d);
    raw = [
      simplifyFraction(a + c, b + d),
      simplifyFraction(a * d - c * b, b * d),
      simplifyFraction(a * c, b * d)
    ];
  } else if (op === "-") {
    correct = simplifyFraction(a * d - c * b, b * d);
    raw = [
      simplifyFraction(a - c, Math.abs(b - d) || b + d),
      simplifyFraction(a * d + c * b, b * d),
      simplifyFraction(a * c, b * d)
    ];
  } else if (op === "×") {
    correct = simplifyFraction(a * c, b * d);
    raw = [
      simplifyFraction(a * d, b * c || 1),
      simplifyFraction(a + c, b + d),
      simplifyFraction(a * c, b + d)
    ];
  } else {
    correct = simplifyFraction(a * d, b * c || 1);
    raw = [
      simplifyFraction(a * c, b * d),
      simplifyFraction(a + d, b + c || 1),
      simplifyFraction(a * d, b * d)
    ];
  }

  const distractors = finalizeDistractors(correct, raw, 3, rng);

  return {
    topic: "Operaciones con fracciones",
    stem:
      `¿Cuál es el resultado de ${math(`\\frac{${a}}{${b}} ${opLatex} \\frac{${c}}{${d}}`)}? ` +
      `(expresa el resultado como fracción simplificada)`,
    correct: math(fractionLatex(correct)),
    distractors: distractors.map((d) => math(fractionLatex(d))),
    explanation:
      `Se aplica el procedimiento de la operación ${op} y se simplifica el resultado, ` +
      `obteniendo ${math(fractionLatex(correct))}.`
  };
}

function valorAbsoluto(rng) {
  // Dos formas: el valor absoluto directo, o el de una expresión. La segunda
  // exige operar antes de aplicar el valor absoluto, que es donde se falla.
  if (rng.chance(0.45)) {
    const n = rng.nonZero(-250, 250);
    const correct = Math.abs(n);

    return {
      topic: "Valor absoluto",
      stem: `¿Cuál es el valor absoluto de ${n}?`,
      correct: String(correct),
      distractors: finalizeDistractors(
        correct,
        [-correct, n, correct + rng.int(1, 6), correct - rng.int(1, 5)],
        3,
        rng
      ),
      explanation:
        `El valor absoluto es la distancia del número al cero en la recta numérica, ` +
        `por lo que siempre es positivo o cero: ${math(`|${n}| = ${correct}`)}.`
    };
  }

  const a = rng.nonZero(-40, 40);
  const b = rng.nonZero(-40, 40);
  const inner = a - b;
  const correct = Math.abs(inner);

  return {
    topic: "Valor absoluto",
    stem: `¿Cuál es el valor de ${math(`|${a} - (${b})|`)}?`,
    correct: String(correct),
    distractors: finalizeDistractors(
      correct,
      [inner, -correct, Math.abs(a + b), Math.abs(a) - Math.abs(b), correct + rng.int(1, 5)],
      3,
      rng
    ),
    explanation:
      `Primero se resuelve el interior: ${math(`${a} - (${b}) = ${inner}`)}. ` +
      `Luego se aplica el valor absoluto: ${math(`|${inner}| = ${correct}`)}.`
  };
}

function funciones(rng) {
  const a = rng.nonZero(-6, 6);
  const b = rng.int(-10, 10);
  const x0 = rng.int(-6, 6);
  const correct = a * x0 + b;

  return {
    topic: "Evaluación de funciones",
    stem: `Si ${math(`f(x) = ${a}x ${signedTerm(b)}`)}, ¿cuál es el valor de ${math(`f(${x0})`)}?`,
    correct: String(correct),
    distractors: finalizeDistractors(
      correct,
      [a * x0, a * (x0 + b), correct + rng.int(2, 4), a + x0 + b],
      3,
      rng
    ),
    explanation: `Se sustituye x por ${x0}: ${math(`f(${x0}) = ${a}(${x0}) ${signedTerm(b)} = ${correct}`)}.`
  };
}

function potencias(rng) {
  const mode = rng.int(1, 3);

  // Potencia directa, con base negativa la mitad de las veces: el signo del
  // resultado según la paridad del exponente es el error típico.
  if (mode === 1) {
    const magnitude = rng.int(2, 12);
    const negative = rng.chance(0.35);
    const base = negative ? -magnitude : magnitude;
    const exp = rng.int(2, 5);
    const correct = base ** exp;

    return {
      topic: "Potenciación",
      stem: `¿Cuál es el resultado de ${math(`(${base})^{${exp}}`)}?`,
      correct: String(correct),
      distractors: finalizeDistractors(
        correct,
        [base * exp, base ** (exp - 1), -correct, magnitude ** exp, (magnitude + 1) ** exp],
        3,
        rng
      ),
      explanation:
        `${math(`(${base})^{${exp}}`)} es multiplicar ${base} por sí mismo ${exp} veces: ${correct}.` +
        (negative ? ` El signo es ${exp % 2 === 0 ? "positivo" : "negativo"} porque el exponente es ${exp % 2 === 0 ? "par" : "impar"}.` : "")
    };
  }

  // Raíz cuadrada exacta.
  if (mode === 2) {
    const root = rng.int(2, 30);
    const n = root * root;

    return {
      topic: "Radicación",
      stem: `¿Cuál es la raíz cuadrada de ${n}?`,
      correct: String(root),
      distractors: finalizeDistractors(
        root,
        [root + 1, Math.max(root - 1, 0), n / 2, root + rng.int(2, 5)],
        3,
        rng
      ),
      explanation: `${math(`\\sqrt{${n}} = ${root}`)}, porque ${math(`${root} \\times ${root} = ${n}`)}.`
    };
  }

  // Propiedades de las potencias: producto de potencias de igual base.
  const base = rng.int(2, 9);
  const e1 = rng.int(2, 6);
  const e2 = rng.int(2, 6);
  const sumExp = e1 + e2;
  const correct = `${base}^{${sumExp}}`;

  return {
    topic: "Propiedades de las potencias",
    stem: `¿A qué es equivalente ${math(`${base}^{${e1}} \\times ${base}^{${e2}}`)}?`,
    correct: math(correct),
    distractors: finalizeDistractors(
      correct,
      [
        `${base}^{${e1 * e2}}`,
        `${base * base}^{${sumExp}}`,
        `${base}^{${Math.abs(e1 - e2)}}`,
        `${base * 2}^{${sumExp}}`
      ],
      3,
      rng
    ).map(math),
    explanation:
      `Al multiplicar potencias de la misma base se suman los exponentes: ` +
      `${math(`${base}^{${e1}} \\times ${base}^{${e2}} = ${base}^{(${e1}+${e2})} = ${base}^{${sumExp}}`)}.`
  };
}

function porcentajes(rng) {
  const base = rng.int(2, 50) * 10;
  const percent = rng.pick([5, 10, 15, 20, 25, 30, 40, 50, 75]);
  const correct = (base * percent) / 100;

  return {
    topic: "Porcentajes",
    stem: `¿Cuánto es el ${percent}% de ${base}?`,
    correct: String(correct),
    distractors: finalizeDistractors(
      correct,
      [base * percent, correct * 2, base - correct, correct + rng.int(2, 9)],
      3,
      rng
    ),
    explanation: `El ${percent}% de ${base} es ${math(`\\frac{${base} \\times ${percent}}{100} = ${correct}`)}.`
  };
}

function ecuaciones(rng) {
  const a = rng.nonZero(-9, 9);
  const x = rng.int(-10, 10);
  const b = rng.int(-15, 15);
  const c = a * x + b;

  return {
    topic: "Ecuaciones lineales",
    stem: `Resuelve para x: ${math(`${a}x ${signedTerm(b)} = ${c}`)}`,
    correct: String(x),
    distractors: finalizeDistractors(
      x,
      [c - b, (c + b) / a, x + rng.int(1, 4), -x],
      3,
      rng
    ).map((d) => String(Number.isFinite(Number(d)) ? Math.round(Number(d) * 100) / 100 : d)),
    explanation:
      `Se despeja x: ${math(`${a}x = ${c} ${signedTerm(-b)}`)} → ${math(`${a}x = ${c - b}`)} → ${math(`x = ${x}`)}.`
  };
}

function jerarquia(rng) {
  const a = rng.int(2, 12);
  const b = rng.int(2, 9);
  const c = rng.int(2, 9);
  const d = rng.int(2, 6);
  const correct = a + b * c - d;

  return {
    topic: "Jerarquía de operaciones",
    stem: `¿Cuál es el resultado de ${math(`${a} + ${b} \\times ${c} - ${d}`)}?`,
    correct: String(correct),
    distractors: finalizeDistractors(
      correct,
      [(a + b) * c - d, a + b * (c - d), (a + b) * (c - d)],
      3,
      rng
    ),
    explanation:
      `Primero la multiplicación y luego sumas y restas de izquierda a derecha: ` +
      `${math(`${a} + ${b * c} - ${d} = ${correct}`)}.`
  };
}

function proporciones(rng) {
  const a = rng.int(2, 12);
  const b = rng.int(2, 12);
  const factor = rng.int(2, 8);
  const c = a * factor;
  const correct = b * factor;

  return {
    topic: "Proporcionalidad",
    stem: `Si ${a} es a ${b} como ${c} es a x, ¿cuál es el valor de x?`,
    correct: String(correct),
    distractors: finalizeDistractors(
      correct,
      [c - a + b, (b * c) / (a + 1), correct + rng.int(2, 6), a + b + c],
      3,
      rng
    ).map((d) => String(Number.isFinite(Number(d)) ? Math.round(Number(d) * 100) / 100 : d)),
    explanation:
      `Se plantea la proporción ${math(`\\frac{${a}}{${b}} = \\frac{${c}}{x}`)} y se resuelve: ` +
      `${math(`x = \\frac{${b} \\times ${c}}{${a}} = ${correct}`)}.`
  };
}

/** Primos y compuestos hasta 300, precalculados una sola vez. */
const PRIMES = [];
const COMPOSITES = [];
for (let n = 4; n <= 300; n += 1) (isPrime(n) ? PRIMES : COMPOSITES).push(n);

function primos(rng) {
  // Se elige un primo y tres compuestos del mismo orden de magnitud, para que
  // la respuesta no se adivine por tamaño.
  const correct = rng.pick(PRIMES);
  const lower = Math.max(4, correct - 60);
  const upper = correct + 60;

  const nearby = COMPOSITES.filter((n) => n >= lower && n <= upper);
  const others = rng.shuffle(nearby).slice(0, 6);

  return {
    topic: "Números primos",
    stem: "¿Cuál de los siguientes números es primo?",
    correct: String(correct),
    distractors: finalizeDistractors(correct, others, 3, rng),
    explanation:
      `${correct} es primo porque solo es divisible entre 1 y él mismo. ` +
      `Los demás tienen más divisores.`
  };
}

function conjuntos(rng) {
  const size = rng.int(3, 5);
  const a = [];
  while (a.length < size) {
    const n = rng.int(1, 12);
    if (!a.includes(n)) a.push(n);
  }

  const b = [];
  while (b.length < size) {
    const n = rng.int(1, 12);
    if (!b.includes(n)) b.push(n);
  }

  const interseccion = a.filter((n) => b.includes(n)).sort((x, y) => x - y);
  const correct = interseccion.length ? `\\{${interseccion.join(", ")}\\}` : "\\emptyset";

  const union = [...new Set([...a, ...b])].sort((x, y) => x - y);
  const diferencia = a.filter((n) => !b.includes(n)).sort((x, y) => x - y);

  return {
    topic: "Teoría de conjuntos",
    stem: `Si ${math(`A = \\{${a.join(", ")}\\}`)} y ${math(`B = \\{${b.join(", ")}\\}`)}, ¿cuál es ${math("A \\cap B")}?`,
    correct: math(correct),
    distractors: finalizeDistractors(
      correct,
      [
        `\\{${union.join(", ")}\\}`,
        diferencia.length ? `\\{${diferencia.join(", ")}\\}` : "\\emptyset",
        `\\{${a.join(", ")}\\}`
      ],
      3,
      rng
    ).map(math),
    explanation:
      `La intersección contiene los elementos que están en ambos conjuntos a la vez: ${math(correct)}.`
  };
}

function notacionCientifica(rng) {
  const mantissa = rng.int(11, 99) / 10;
  const exponent = rng.int(2, 8);
  const value = mantissa * 10 ** exponent;
  const correct = `${mantissa} \\times 10^{${exponent}}`;

  return {
    topic: "Notación científica",
    stem: `¿Cómo se escribe ${value.toLocaleString("es-CO", { maximumFractionDigits: 0 })} en notación científica?`,
    correct: math(correct),
    distractors: finalizeDistractors(
      correct,
      [
        `${mantissa} \\times 10^{${exponent + 1}}`,
        `${mantissa * 10} \\times 10^{${exponent - 1}}`,
        `${mantissa} \\times 10^{${-exponent}}`
      ],
      3,
      rng
    ).map(math),
    explanation: `En notación científica la mantisa va entre 1 y 10: ${math(correct)}.`
  };
}

module.exports = {
  "fund.negativos": { fn: negativos, label: "Operaciones con negativos" },
  "fund.fracciones": { fn: fracciones, label: "Operaciones con fracciones" },
  "fund.valorAbsoluto": { fn: valorAbsoluto, label: "Valor absoluto" },
  "fund.funciones": { fn: funciones, label: "Evaluación de funciones" },
  "fund.potencias": { fn: potencias, label: "Potenciación y radicación" },
  "fund.porcentajes": { fn: porcentajes, label: "Porcentajes" },
  "fund.ecuaciones": { fn: ecuaciones, label: "Ecuaciones lineales" },
  "fund.jerarquia": { fn: jerarquia, label: "Jerarquía de operaciones" },
  "fund.proporciones": { fn: proporciones, label: "Proporcionalidad" },
  "fund.primos": { fn: primos, label: "Números primos" },
  "fund.conjuntos": { fn: conjuntos, label: "Teoría de conjuntos" },
  "fund.notacionCientifica": { fn: notacionCientifica, label: "Notación científica" }
};
