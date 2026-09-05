"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { median, percentile, mad, robustZ, robustCv } = require("../../src/services/analytics/stats");
const {
  analyzeAttempt,
  buildGroupStats,
  tooFastToRead,
  uniformPace,
  absenceThenCorrect
} = require("../../src/services/analytics/anomalies");
const { comparePair, findSuspiciousPairs } = require("../../src/services/analytics/similarity");
const { compareAssessments } = require("../../src/services/analytics/contrast");

describe("estadística robusta", () => {
  test("mediana con número impar y par de valores", () => {
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 3, 2]), 2.5);
  });

  test("mediana de una lista vacía es null, no cero", () => {
    assert.equal(median([]), null, "cero sería una respuesta falsa");
  });

  test("descarta valores no finitos", () => {
    assert.equal(median([1, 2, 3, NaN, null, undefined, "x"]), 2);
  });

  test("percentiles interpolan", () => {
    const values = [10, 20, 30, 40, 50];
    assert.equal(percentile(values, 0), 10);
    assert.equal(percentile(values, 0.5), 30);
    assert.equal(percentile(values, 1), 50);
  });

  describe("por qué mediana y no media", () => {
    test("un valor extremo no arrastra la mediana", () => {
      const normal = [10, 11, 12, 13, 14];
      const conExtremo = [...normal, 100000];

      assert.equal(median(normal), 12);
      assert.equal(median(conExtremo), 12.5, "apenas se mueve");

      const mediaNormal = normal.reduce((a, b) => a + b) / normal.length;
      const mediaExtremo = conExtremo.reduce((a, b) => a + b) / conExtremo.length;
      assert.ok(
        mediaExtremo > mediaNormal * 100,
        "la media sí se dispara: por eso no se usa"
      );
    });

    test("el caso extremo no esconde a los demás", () => {
      // Escenario real: alguien dejó la pestaña 30 minutos y otros dos tardaron
      // el triple que el grupo. Con desviación estándar, los dos se pierden.
      const grupo = [5000, 5200, 4800, 5100, 4900, 15000, 15500, 1800000];

      const zRobusto = robustZ(15000, grupo);
      assert.ok(zRobusto > 3, `los casos intermedios siguen destacando (z=${zRobusto})`);
    });
  });

  test("MAD es cero cuando todos los valores son iguales", () => {
    assert.equal(mad([7, 7, 7, 7]), 0);
  });

  test("robustZ devuelve null si no hay dispersión", () => {
    assert.equal(
      robustZ(7, [7, 7, 7]),
      null,
      "sin dispersión, 'atípico' no significa nada"
    );
  });

  test("robustCv mide dispersión relativa", () => {
    const uniforme = [1000, 1010, 990, 1005, 995];
    const variado = [500, 3000, 800, 12000, 1500];

    assert.ok(robustCv(uniforme) < 0.05);
    assert.ok(robustCv(variado) > 0.3);
  });
});

/* ================================================================ */

describe("detección de anomalías", () => {
  const answer = (o) => ({
    questionId: 1,
    position: 0,
    latencyMs: 8000,
    isCorrect: true,
    stemLength: 120,
    answeredAt: new Date().toISOString(),
    ...o
  });

  describe("respondió más rápido de lo que se puede leer", () => {
    test("marca una respuesta imposible de leer a tiempo", () => {
      // 200 caracteres a 25 c/s son 8 s de lectura. Responder en 1,2 s
      // significa que no leyó el enunciado.
      const hits = tooFastToRead([answer({ latencyMs: 1200, stemLength: 200 })]);
      assert.equal(hits.length, 1);
      assert.equal(hits[0].expectedReadingMs, 8000);
    });

    test("no marca una lectura plausible", () => {
      const hits = tooFastToRead([answer({ latencyMs: 12000, stemLength: 200 })]);
      assert.equal(hits.length, 0);
    });

    test("respeta un mínimo para enunciados muy cortos", () => {
      // "¿2+2?" son 5 caracteres = 0,2 s. Sin mínimo, cualquier respuesta
      // rápida a una pregunta corta se marcaría.
      const hits = tooFastToRead([answer({ latencyMs: 1800, stemLength: 5 })]);
      assert.equal(hits.length, 0, "1,8 s en una pregunta corta es normal");
    });

    test("ignora latencias ausentes o negativas", () => {
      assert.equal(tooFastToRead([answer({ latencyMs: null })]).length, 0);
      assert.equal(tooFastToRead([answer({ latencyMs: -5 })]).length, 0);
    });
  });

  describe("ritmo uniforme", () => {
    test("marca una latencia sospechosamente pareja", () => {
      const answers = Array.from({ length: 10 }, (_, i) =>
        answer({ questionId: i, latencyMs: 30000 + (i % 2) * 500 })
      );

      const result = uniformPace(answers);
      assert.ok(result, "debe marcarse");
      assert.ok(result.cv < 0.25);
    });

    test("no marca un ritmo normal: rápido en fáciles, lento en difíciles", () => {
      const times = [3000, 45000, 5000, 60000, 4000, 38000, 7000, 52000];
      const answers = times.map((ms, i) => answer({ questionId: i, latencyMs: ms }));

      assert.equal(uniformPace(answers), null);
    });

    test("no concluye con pocos ítems", () => {
      const answers = Array.from({ length: 4 }, (_, i) =>
        answer({ questionId: i, latencyMs: 30000 })
      );
      assert.equal(uniformPace(answers), null, "4 ítems no son evidencia de nada");
    });
  });

  describe("ausencia seguida de acierto", () => {
    test("marca cuando vuelve y acierta lo que el grupo falla", () => {
      const base = Date.now();
      const events = [
        { type: "window_blur", occurredAt: new Date(base).toISOString(), durationMs: 40000 }
      ];
      const answers = [
        answer({
          questionId: 7,
          isCorrect: true,
          answeredAt: new Date(base + 50000).toISOString()
        })
      ];

      const accuracy = new Map([[7, 0.2]]);
      const hits = absenceThenCorrect(answers, events, accuracy);

      assert.equal(hits.length, 1);
      assert.equal(hits[0].absenceSeconds, 40);
    });

    test("no marca si la pregunta la acierta casi todo el grupo", () => {
      const base = Date.now();
      const events = [
        { type: "window_blur", occurredAt: new Date(base).toISOString(), durationMs: 40000 }
      ];
      const answers = [
        answer({ questionId: 7, answeredAt: new Date(base + 50000).toISOString() })
      ];

      const hits = absenceThenCorrect(answers, events, new Map([[7, 0.9]]));
      assert.equal(hits.length, 0, "acertar lo fácil no es sospechoso");
    });

    test("no marca una ausencia breve", () => {
      const base = Date.now();
      const events = [
        { type: "window_blur", occurredAt: new Date(base).toISOString(), durationMs: 900 }
      ];
      const answers = [
        answer({ questionId: 7, answeredAt: new Date(base + 5000).toISOString() })
      ];

      const hits = absenceThenCorrect(answers, events, new Map([[7, 0.2]]));
      assert.equal(hits.length, 0, "una notificación de 0,9 s no es una consulta");
    });

    test("no marca si la ausencia fue mucho después de responder", () => {
      const base = Date.now();
      const events = [
        { type: "window_blur", occurredAt: new Date(base + 600000).toISOString(), durationMs: 40000 }
      ];
      const answers = [
        answer({ questionId: 7, answeredAt: new Date(base).toISOString() })
      ];

      assert.equal(absenceThenCorrect(answers, events, new Map([[7, 0.2]])).length, 0);
    });
  });

  describe("análisis completo", () => {
    const groupStats = buildGroupStats([
      { questionId: 1, latencyMs: 20000, isCorrect: true },
      { questionId: 1, latencyMs: 22000, isCorrect: false },
      { questionId: 1, latencyMs: 19000, isCorrect: false },
      { questionId: 1, latencyMs: 21000, isCorrect: false }
    ]);

    test("un intento limpio no genera señales", () => {
      const result = analyzeAttempt({
        attempt: { violations: 0, maxViolations: 5 },
        answers: [answer({ questionId: 1, latencyMs: 20000, stemLength: 100 })],
        events: [],
        groupStats
      });

      assert.equal(result.score, 0);
      assert.equal(result.level, "ninguna");
      assert.deepEqual(result.reasons, []);
    });

    test("acumula señales y las explica en texto", () => {
      const answers = Array.from({ length: 8 }, (_, i) =>
        answer({ questionId: i, latencyMs: 900, stemLength: 200 })
      );

      const result = analyzeAttempt({
        attempt: { violations: 2, maxViolations: 5 },
        answers,
        events: [],
        groupStats
      });

      assert.ok(result.score > 8);
      assert.equal(result.level, "alta");
      assert.ok(result.reasons.some((r) => /tiempo de lectura/.test(r)));
      assert.ok(result.reasons.some((r) => /salida/.test(r)));
    });

    test("buildGroupStats calcula el acierto por pregunta", () => {
      assert.equal(groupStats.accuracyByQuestion.get(1), 0.25);
      assert.equal(groupStats.latencyByQuestion.get(1).length, 4);
    });
  });

  describe("señales que afectan a todo el grupo", () => {
    const { suppressGroupWideSignals } = require("../../src/services/analytics/anomalies");

    /** Un análisis mínimo con la señal indicada. */
    const analysis = (tooFastCount, violations = 0) => ({
      score: tooFastCount * 3 + violations,
      level: "alta",
      reasons: [],
      signals: {
        tooFast: Array.from({ length: tooFastCount }, () => ({ position: 0 })),
        slowAndCorrect: [],
        absenceThenCorrect: [],
        uniformPace: null,
        violations,
        maxViolations: 5
      }
    });

    test("si el 100 % dispara la misma señal, deja de contarse", () => {
      // Escenario real: un quiz con enunciados largos y respuestas de opción
      // rápida hace que todos parezcan "más rápidos que el tiempo de lectura".
      const todos = Array.from({ length: 8 }, () => analysis(6));

      const { analyses, groupWide } = suppressGroupWideSignals(todos);

      assert.equal(groupWide.length, 1);
      assert.equal(groupWide[0].kind, "tooFast");
      assert.equal(groupWide[0].affected, 8);

      for (const a of analyses) {
        assert.equal(a.score, 0, "sin la señal del grupo, no queda nada individual");
        assert.equal(a.level, "ninguna");
      }
    });

    test("una señal que afecta a pocos SÍ se conserva", () => {
      const grupo = [
        analysis(6),
        ...Array.from({ length: 7 }, () => analysis(0))
      ];

      const { analyses, groupWide } = suppressGroupWideSignals(grupo);

      assert.equal(groupWide.length, 0, "1 de 8 no es una señal del grupo");
      assert.ok(analyses[0].score > 0, "el caso aislado sigue marcado");
    });

    test("las salidas de la evaluación nunca se suprimen", () => {
      // Son un hecho registrado, no una inferencia estadística: aunque medio
      // grupo salga, sigue siendo información que la docente debe ver.
      const grupo = Array.from({ length: 8 }, () => analysis(6, 3));

      const { analyses } = suppressGroupWideSignals(grupo);
      assert.ok(analyses[0].score > 0);
      assert.ok(analyses[0].reasons.some((r) => /salida/.test(r)));
    });

    test("con menos de 4 intentos no se suprime nada", () => {
      const grupo = [analysis(6), analysis(6)];
      const { analyses, groupWide } = suppressGroupWideSignals(grupo);

      assert.equal(groupWide.length, 0, "2 intentos no permiten hablar de 'el grupo'");
      assert.ok(analyses[0].score > 0);
    });
  });
});

/* ================================================================ */

describe("errores idénticos compartidos", () => {
  const a = (questionId, answerKey, isCorrect = false) => ({
    questionId,
    answerKey,
    isCorrect,
    optionCount: 4
  });

  test("dos estudiantes que fallan igual varias veces destacan", () => {
    const alumnoA = [a(1, "x"), a(2, "y"), a(3, "z"), a(4, "w")];
    const alumnoB = [a(1, "x"), a(2, "y"), a(3, "z"), a(4, "w")];

    const result = comparePair(alumnoA, alumnoB);

    assert.equal(result.identicalErrors, 4);
    assert.ok(result.excess > 2, `exceso sobre el azar: ${result.excess}`);
  });

  test("coincidir en pocos fallos no destaca", () => {
    const alumnoA = [a(1, "x"), a(2, "y"), a(3, "z")];
    const alumnoB = [a(1, "x"), a(2, "otro"), a(3, "distinto")];

    const result = comparePair(alumnoA, alumnoB);
    assert.equal(result.identicalErrors, 1);
    assert.ok(result.excess < 1, "un fallo en común es lo esperable por azar");
  });

  test("acertar lo mismo no cuenta", () => {
    const alumnoA = [a(1, "correcta", true), a(2, "correcta", true)];
    const alumnoB = [a(1, "correcta", true), a(2, "correcta", true)];

    const result = comparePair(alumnoA, alumnoB);
    assert.equal(result.identicalErrors, 0);
    assert.equal(result.bothWrong, 0);
  });

  test("sin preguntas en común devuelve null", () => {
    // Es el caso normal con ítems parametrizados.
    const result = comparePair([a(1, "x")], [a(99, "x")]);
    assert.equal(result, null);
  });

  test("findSuspiciousPairs ordena por exceso sobre el azar", () => {
    const answers = new Map([
      [1, [a(1, "x"), a(2, "y"), a(3, "z"), a(4, "w")]],
      [2, [a(1, "x"), a(2, "y"), a(3, "z"), a(4, "w")]],
      [3, [a(1, "p"), a(2, "q"), a(3, "r"), a(4, "s")]]
    ]);

    const meta = {
      1: { attemptId: 1, studentName: "Ana" },
      2: { attemptId: 2, studentName: "Luis" },
      3: { attemptId: 3, studentName: "Carla" }
    };

    const pairs = findSuspiciousPairs(answers, meta);

    assert.equal(pairs.length, 1, "solo el par que coincide debe aparecer");
    assert.deepEqual(
      [pairs[0].a.studentName, pairs[0].b.studentName].sort(),
      ["Ana", "Luis"]
    );
  });

  test("señala si además comparten dispositivo", () => {
    const answers = new Map([
      [1, [a(1, "x"), a(2, "y"), a(3, "z"), a(4, "w")]],
      [2, [a(1, "x"), a(2, "y"), a(3, "z"), a(4, "w")]]
    ]);

    const meta = {
      1: { attemptId: 1, deviceHash: "abc" },
      2: { attemptId: 2, deviceHash: "abc" }
    };

    const pairs = findSuspiciousPairs(answers, meta);
    assert.equal(pairs[0].sameDevice, true);
  });
});

/* ================================================================ */

describe("contraste entre evaluaciones", () => {
  test("señala al estudiante cuya brecha se sale del patrón del grupo", () => {
    const rows = [
      { studentId: 1, studentName: "Ana", gradeA: 4.5, gradeB: 4.3 },
      { studentId: 2, studentName: "Luis", gradeA: 3.8, gradeB: 3.6 },
      { studentId: 3, studentName: "Carla", gradeA: 4.2, gradeB: 4.0 },
      { studentId: 4, studentName: "Diego", gradeA: 3.5, gradeB: 3.4 },
      { studentId: 5, studentName: "Marta", gradeA: 5.0, gradeB: 1.7 }
    ];

    const { flagged, groupGap } = compareAssessments(rows);

    assert.ok(Math.abs(groupGap.median - 0.2) < 0.001, "la brecha típica es 0,2");
    assert.equal(flagged.length, 1);
    assert.equal(flagged[0].studentName, "Marta");
  });

  test("si TODO el grupo saca mejor nota en una, no se marca a nadie", () => {
    // Una evaluación más fácil que otra no es un problema de integridad.
    const rows = [
      { studentId: 1, studentName: "Ana", gradeA: 4.5, gradeB: 3.0 },
      { studentId: 2, studentName: "Luis", gradeA: 4.4, gradeB: 2.9 },
      { studentId: 3, studentName: "Carla", gradeA: 4.6, gradeB: 3.1 },
      { studentId: 4, studentName: "Diego", gradeA: 4.3, gradeB: 2.8 }
    ];

    assert.equal(compareAssessments(rows).flagged.length, 0);
  });

  test("la brecha inversa no se marca", () => {
    // Le fue mucho mejor en la supervisada: es un mal día, no una trampa.
    const rows = [
      { studentId: 1, studentName: "Ana", gradeA: 4.0, gradeB: 4.1 },
      { studentId: 2, studentName: "Luis", gradeA: 3.9, gradeB: 4.0 },
      { studentId: 3, studentName: "Carla", gradeA: 4.1, gradeB: 4.2 },
      { studentId: 4, studentName: "Diego", gradeA: 1.5, gradeB: 4.8 }
    ];

    assert.equal(compareAssessments(rows).flagged.length, 0);
  });

  test("con menos de 3 estudiantes no concluye", () => {
    const result = compareAssessments([
      { studentId: 1, gradeA: 5, gradeB: 1 },
      { studentId: 2, gradeA: 4, gradeB: 4 }
    ]);

    assert.equal(result.flagged.length, 0);
    assert.ok(result.note, "debe explicar por qué no concluye");
  });

  test("ignora a quien no tiene ambas notas", () => {
    const rows = [
      { studentId: 1, gradeA: 4.5, gradeB: 4.3 },
      { studentId: 2, gradeA: 3.8, gradeB: null },
      { studentId: 3, gradeA: 4.2, gradeB: 4.0 },
      { studentId: 4, gradeA: 3.5, gradeB: 3.4 }
    ];

    assert.equal(compareAssessments(rows).gaps.length, 3);
  });
});
