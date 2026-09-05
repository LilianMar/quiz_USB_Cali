"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { GENERATORS, generateItem, listGenerators } = require("../../src/services/items/registry");
const { createRng } = require("../../src/services/items/rng");

const KEYS = Object.keys(GENERATORS);

describe("generador de aleatoriedad determinista", () => {
  test("la misma semilla produce la misma secuencia", () => {
    const a = createRng("semilla-1");
    const b = createRng("semilla-1");
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    assert.deepEqual(seqA, seqB);
  });

  test("semillas distintas producen secuencias distintas", () => {
    const a = Array.from({ length: 20 }, ((r) => () => r.next())(createRng("uno")));
    const b = Array.from({ length: 20 }, ((r) => () => r.next())(createRng("dos")));
    assert.notDeepEqual(a, b);
  });

  test("int respeta los límites", () => {
    const rng = createRng("limites");
    for (let i = 0; i < 500; i += 1) {
      const value = rng.int(3, 7);
      assert.ok(value >= 3 && value <= 7, `fuera de rango: ${value}`);
      assert.ok(Number.isInteger(value));
    }
  });

  test("nonZero nunca devuelve cero", () => {
    const rng = createRng("nocero");
    for (let i = 0; i < 500; i += 1) {
      assert.notEqual(rng.nonZero(-3, 3), 0);
    }
  });

  test("shuffle no pierde ni duplica elementos", () => {
    const rng = createRng("barajar");
    const original = [1, 2, 3, 4, 5, 6, 7, 8];
    const shuffled = rng.shuffle(original);
    assert.deepEqual([...shuffled].sort((a, b) => a - b), original);
    assert.deepEqual(original, [1, 2, 3, 4, 5, 6, 7, 8], "no debe mutar el original");
  });
});

describe("catálogo de generadores", () => {
  test("hay generadores de ambas familias", () => {
    assert.ok(KEYS.some((k) => k.startsWith("fund.")), "faltan los de fundamentales");
    assert.ok(KEYS.some((k) => k.startsWith("trig.")), "faltan los de trigonometría");
  });

  test("los 12 del diagnóstico están portados", () => {
    const fundamentals = KEYS.filter((k) => k.startsWith("fund."));
    assert.equal(fundamentals.length, 12);
  });

  test("todos tienen etiqueta legible para la docente", () => {
    for (const [key, entry] of Object.entries(GENERATORS)) {
      assert.ok(entry.label && entry.label.length > 3, `sin etiqueta: ${key}`);
    }
  });

  test("listGenerators agrupa por familia", () => {
    const families = listGenerators();
    assert.equal(families.length, 2);
    for (const family of families) {
      assert.ok(family.generators.length > 0, `familia vacía: ${family.label}`);
    }
  });
});

/**
 * Barrido sobre TODOS los generadores.
 *
 * Este bloque es el que evita el error que en producción se leería como
 * "a todos les fue mal en esa pregunta": un generador con la respuesta correcta
 * repetida entre los distractores, o con un enunciado roto, falla aquí y no
 * frente al grupo.
 */
describe("contrato de todos los generadores", () => {
  for (const key of KEYS) {
    describe(key, () => {
      test("produce items válidos con 50 semillas distintas", () => {
        for (let i = 0; i < 50; i += 1) {
          const item = generateItem(key, `prueba-${key}-${i}`);

          assert.ok(item.stem.length > 10, `enunciado demasiado corto: "${item.stem}"`);
          assert.ok(item.topic, "sin tema");
          assert.ok(item.explanation, "sin explicación");

          if (item.isNumeric) {
            assert.ok(Number.isFinite(item.numeric), "respuesta numérica inválida");
            assert.ok(item.tolerance >= 0, "tolerancia inválida");
          } else {
            assert.ok(item.correct !== undefined && item.correct !== "", "sin respuesta correcta");
            assert.equal(item.distractors.length, 3, "deben ser 3 distractores");

            const all = [String(item.correct), ...item.distractors.map(String)];
            assert.equal(new Set(all).size, 4, `opciones repetidas: ${JSON.stringify(all)}`);

            for (const option of all) {
              assert.ok(option.trim() !== "", "opción vacía");
              assert.ok(!option.includes("undefined"), `opción con undefined: ${option}`);
              assert.ok(!option.includes("NaN"), `opción con NaN: ${option}`);
            }
          }

          assert.ok(!item.stem.includes("undefined"), `enunciado con undefined: ${item.stem}`);
          assert.ok(!item.stem.includes("NaN"), `enunciado con NaN: ${item.stem}`);
        }
      });

      test("es reproducible: misma semilla, item idéntico", () => {
        const a = generateItem(key, "semilla-fija-2026");
        const b = generateItem(key, "semilla-fija-2026");
        assert.deepEqual(a, b);
      });

      test("varía entre estudiantes: semillas distintas dan items distintos", () => {
        // Se compara el item COMPLETO, no solo el enunciado: hay generadores
        // cuya pregunta es fija y la variación está en las opciones
        // («¿cuál de estos números es primo?»). Lo que importa para el
        // antiplagio es que el conjunto pregunta+opciones cambie.
        const signatures = new Set(
          Array.from({ length: 25 }, (_, i) => {
            const item = generateItem(key, `estudiante-${i}`);
            return item.isNumeric
              ? `${item.stem}|${item.numeric}`
              : `${item.stem}|${item.correct}|${item.distractors.join(",")}`;
          })
        );

        assert.ok(signatures.size > 1, `el generador ${key} produce siempre lo mismo`);
      });
    });
  }
});

describe("corrección matemática", () => {
  test("valor absoluto siempre da un resultado no negativo", () => {
    for (let i = 0; i < 100; i += 1) {
      const item = generateItem("fund.valorAbsoluto", `abs-${i}`);
      assert.ok(Number(item.correct) >= 0, `|x| negativo: ${item.correct}`);
    }
  });

  test("los números primos generados son realmente primos", () => {
    const isPrime = (n) => {
      if (n < 2) return false;
      for (let d = 2; d * d <= n; d += 1) if (n % d === 0) return false;
      return true;
    };

    for (let i = 0; i < 100; i += 1) {
      const item = generateItem("fund.primos", `primo-${i}`);
      assert.ok(isPrime(Number(item.correct)), `${item.correct} no es primo`);
      for (const d of item.distractors) {
        assert.ok(!isPrime(Number(d)), `el distractor ${d} SÍ es primo`);
      }
    }
  });

  test("la ecuación lineal se cumple con la solución dada", () => {
    for (let i = 0; i < 100; i += 1) {
      const item = generateItem("fund.ecuaciones", `ec-${i}`);
      // "Resuelve para x: 3x + 5 = 20"
      const match = item.stem.match(/(-?\d+)x ([+−-]) (\d+) = (-?\d+)/);
      assert.ok(match, `enunciado inesperado: ${item.stem}`);

      const [, a, sign, b, c] = match;
      const bValue = sign === "+" ? Number(b) : -Number(b);
      assert.equal(
        Number(a) * Number(item.correct) + bValue,
        Number(c),
        `la solución no satisface la ecuación: ${item.stem} → x=${item.correct}`
      );
    }
  });

  test("el teorema de Pitágoras se cumple en los dos modos", () => {
    let asHypotenuse = 0;
    let asLeg = 0;

    for (let i = 0; i < 300; i += 1) {
      const item = generateItem("trig.hipotenusa", `hip-${i}`);

      // Modo 1: dados los catetos, hallar la hipotenusa.
      const legs = item.stem.match(/catetos .* miden (\d+) y (\d+)/);
      if (legs) {
        const [, a, b] = legs;
        assert.equal(
          Number(item.correct) ** 2,
          Number(a) ** 2 + Number(b) ** 2,
          `no cumple Pitágoras: ${item.stem}`
        );
        asHypotenuse += 1;
        continue;
      }

      // Modo 2: dada la hipotenusa y un cateto, hallar el otro.
      const [, hip, known] = item.stem.match(/hipotenusa mide (\d+) y uno de los catetos\s+mide (\d+)/);
      assert.equal(
        Number(hip) ** 2,
        Number(known) ** 2 + Number(item.correct) ** 2,
        `no cumple Pitágoras: ${item.stem}`
      );
      asLeg += 1;
    }

    assert.ok(asHypotenuse > 0, "debe aparecer el modo hipotenusa");
    assert.ok(asLeg > 0, "debe aparecer el modo cateto");
  });

  test("la ley de cosenos se cumple para 60° y 120°", () => {
    let seen60 = 0;
    let seen120 = 0;

    for (let i = 0; i < 300; i += 1) {
      const item = generateItem("trig.leyDeCosenos", `lc-${i}`);
      const [, a, b] = item.stem.match(/miden (\d+) y (\d+)/);
      const [, angle] = item.stem.match(/es de (\d+)°/);

      const A = Number(a);
      const B = Number(b);
      const C = Number(item.correct);

      // 60° → c² = a²+b²−ab ; 120° → c² = a²+b²+ab
      const expected = Number(angle) === 60 ? A * A + B * B - A * B : A * A + B * B + A * B;

      assert.equal(C * C, expected, `no cumple la ley de cosenos: ${item.stem}`);

      if (Number(angle) === 60) seen60 += 1;
      else seen120 += 1;
    }

    assert.ok(seen60 > 0 && seen120 > 0, "deben aparecer ambos ángulos");
  });

  test("la conversión grados→radianes usa la fracción simplificada correcta", () => {
    for (let i = 0; i < 200; i += 1) {
      const item = generateItem("trig.gradosARadianes", `gr-${i}`);
      const [, deg] = item.stem.match(/ángulo de (\d+)°/);

      // item.correct llega en LaTeX (p.ej. "\(\frac{7\pi}{12}\)"); se
      // normaliza de vuelta a "7π/12" antes de reconstruir el valor numérico.
      const label = item.correct
        .replace(/\\\(|\\\)/g, "")
        .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/, "$1/$2")
        .replace(/\\pi/g, "π");
      const match = label.match(/^(\d*)π(?:\/(\d+))?$/);
      assert.ok(match, `etiqueta inesperada: ${item.correct} (normalizada: ${label})`);

      const numerator = match[1] === "" ? 1 : Number(match[1]);
      const denominator = match[2] ? Number(match[2]) : 1;
      const radians = (numerator * Math.PI) / denominator;

      assert.ok(
        Math.abs(radians - (Number(deg) * Math.PI) / 180) < 1e-9,
        `${deg}° no corresponde a ${label}`
      );
    }
  });

  test("la conversión numérica a radianes es correcta", () => {
    for (let i = 0; i < 50; i += 1) {
      const item = generateItem("trig.conversionNumerica", `conv-${i}`);
      const [, deg] = item.stem.match(/Convierte (\d+)°/);
      const expected = (Number(deg) * Math.PI) / 180;
      assert.ok(
        Math.abs(item.numeric - expected) <= item.tolerance,
        `${deg}° → ${item.numeric}, esperado ~${expected}`
      );
    }
  });

  test("la altura por tangente es correcta", () => {
    for (let i = 0; i < 50; i += 1) {
      const item = generateItem("trig.alturaPorTangente", `alt-${i}`);
      const [, distance] = item.stem.match(/a (\d+) m de la base/);
      const [, angle] = item.stem.match(/es de (\d+)°/);
      const expected = Number(distance) * Math.tan((Number(angle) * Math.PI) / 180);
      assert.ok(
        Math.abs(item.numeric - expected) <= 0.05,
        `${distance} m a ${angle}° → ${item.numeric}, esperado ~${expected.toFixed(2)}`
      );
    }
  });

  test("los valores en ángulos notables coinciden con la tabla", () => {
    const TABLE = {
      "sen(0°)": "0",
      "cos(0°)": "1",
      "sen(90°)": "1",
      "cos(90°)": "0",
      "sen(30°)": "1/2",
      "cos(60°)": "1/2",
      "tan(45°)": "1"
    };

    // item.correct llega en LaTeX (p.ej. "\(\frac{\sqrt{3}}{2}\)" o
    // "\(-\frac{1}{2}\)"); se normaliza de vuelta al formato de TABLE.
    const normalizeNotable = (value) => {
      if (value === "indefinida") return value;
      let body = value.replace(/^\\\(|\\\)$/g, "");
      const negative = body.startsWith("-");
      if (negative) body = body.slice(1);
      body = body.replace(/\\frac\{([^}]*)\}\{([^}]*)\}/, "$1/$2");
      body = body.replace(/\\sqrt\{(\d+)\}/g, "√$1");
      return (negative ? "−" : "") + body;
    };

    for (let i = 0; i < 200; i += 1) {
      const item = generateItem("trig.valorNotable", `not-${i}`);
      // Estem viene como "...valor de \(\operatorname{sen}(30^\circ)\)?" o
      // "...\(\cos(60^\circ)\)?" / "...\(\tan(45^\circ)\)?".
      const match = item.stem.match(
        /valor de \\\((?:\\operatorname\{(\w+)\}|\\(cos|tan))\((\d+)\^\\circ\)\\\)/
      );
      assert.ok(match, `enunciado inesperado: ${item.stem}`);

      const fnName = match[1] || match[2];
      const expression = `${fnName}(${match[3]}°)`;

      if (TABLE[expression]) {
        assert.equal(
          normalizeNotable(item.correct),
          TABLE[expression],
          `${expression} debería ser ${TABLE[expression]} (llegó ${item.correct})`
        );
      }
    }
  });
});

describe("errores", () => {
  test("un generador inexistente lanza un error claro", () => {
    assert.throws(() => generateItem("no.existe", "x"), /No existe el generador/);
  });
});
