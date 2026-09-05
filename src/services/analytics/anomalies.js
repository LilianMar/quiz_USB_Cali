"use strict";

const { median, percentile, robustZ, robustCv, summarize, toNumber } = require("./stats");

/**
 * Deteccion de anomalias en los intentos.
 *
 * REGLA DE USO — no negociable
 *
 * Lo que produce este modulo es SOSPECHA, nunca prueba. Ningun indicador debe
 * generar una sancion automatica ni una nota cero. El flujo correcto es:
 *
 *   la plataforma marca -> la docente revisa la evidencia -> conversa con el
 *   estudiante o aplica una verificacion presencial sobre el mismo contenido.
 *
 * Esa reevaluacion si es concluyente y resiste una reclamacion. Un sistema que
 * pone ceros por estadistica expone a la docente, no al estudiante.
 * Ver EVALUACION_ANTITRAMPAS.md §7.4.
 */

/** Umbrales por defecto. Se recalibran con datos propios tras 2-3 aplicaciones. */
const DEFAULTS = Object.freeze({
  // Velocidad de lectura conservadora: 25 caracteres/segundo es mas rapido de
  // lo que lee una persona con comprension. Responder por debajo de eso
  // significa que no leyo el enunciado.
  charsPerSecond: 25,
  minReadingMs: 1500,

  // Cuantas MAD por encima de la mediana del grupo para considerar una pausa
  // larga en un item concreto.
  slowZ: 3,

  // Dispersion relativa por debajo de la cual la latencia es "sospechosamente
  // uniforme". Se exige un minimo de items para que el dato signifique algo.
  uniformCv: 0.25,
  uniformMinItems: 6,

  // Segundos fuera de foco a partir de los cuales una ausencia es relevante.
  absenceSeconds: 20
});

/* ---------------- Indicadores individuales ---------------- */

/**
 * Respuestas dadas mas rapido de lo que se tarda en leer el enunciado.
 *
 * Es el indicador mas solido de los tres: no depende de comparar con el grupo,
 * sino de un limite fisico. Si alguien responde una pregunta de 180 caracteres
 * en 2 segundos, no la leyo.
 */
function tooFastToRead(answers, options = {}) {
  const { charsPerSecond, minReadingMs } = { ...DEFAULTS, ...options };

  return answers
    .filter((a) => Number.isFinite(toNumber(a.latencyMs)) && a.latencyMs > 0)
    .map((a) => {
      const readingMs = Math.max(minReadingMs, ((a.stemLength || 0) / charsPerSecond) * 1000);
      return { ...a, readingMs, ratio: a.latencyMs / readingMs };
    })
    .filter((a) => a.latencyMs < a.readingMs)
    .map((a) => ({
      questionId: a.questionId,
      position: a.position,
      latencyMs: a.latencyMs,
      expectedReadingMs: Math.round(a.readingMs),
      isCorrect: a.isCorrect
    }));
}

/**
 * Items respondidos mucho mas lento que el resto del grupo Y acertados.
 *
 * Una pausa larga por si sola no dice nada: puede ser una pregunta dificil. Lo
 * que llama la atencion es pausa larga + acierto en un item que al grupo le
 * cuesta.
 */
function slowAndCorrect(answers, groupLatencyByQuestion, groupAccuracyByQuestion, options = {}) {
  const { slowZ } = { ...DEFAULTS, ...options };

  return answers
    .filter((a) => a.isCorrect && Number.isFinite(toNumber(a.latencyMs)))
    .map((a) => {
      const peers = groupLatencyByQuestion.get(a.questionId) || [];
      const z = robustZ(a.latencyMs, peers);
      const accuracy = groupAccuracyByQuestion.get(a.questionId);
      return { ...a, z, groupAccuracy: accuracy };
    })
    .filter((a) => a.z !== null && a.z >= slowZ && (a.groupAccuracy ?? 1) < 0.5)
    .map((a) => ({
      questionId: a.questionId,
      position: a.position,
      latencyMs: a.latencyMs,
      z: Math.round(a.z * 10) / 10,
      groupAccuracy: Math.round((a.groupAccuracy ?? 0) * 100)
    }));
}

/**
 * Latencia demasiado uniforme.
 *
 * Quien resuelve tarda poco en lo facil y mucho en lo dificil. Quien transcribe
 * cada enunciado a una herramienta externa tarda un tiempo parecido siempre.
 */
function uniformPace(answers, options = {}) {
  const { uniformCv, uniformMinItems } = { ...DEFAULTS, ...options };

  const latencies = answers.map((a) => a.latencyMs).map(toNumber).filter((n) => Number.isFinite(n) && n > 0);
  if (latencies.length < uniformMinItems) return null;

  const cv = robustCv(latencies);
  if (cv === null || cv >= uniformCv) return null;

  return {
    cv: Math.round(cv * 100) / 100,
    medianMs: Math.round(median(latencies)),
    items: latencies.length
  };
}

/**
 * Ausencias seguidas de acierto.
 *
 * Salir de la evaluacion y volver justo antes de acertar una pregunta que el
 * grupo falla es la correlacion mas directa entre la telemetria y el resultado.
 */
function absenceThenCorrect(answers, events, groupAccuracyByQuestion, options = {}) {
  const { absenceSeconds } = { ...DEFAULTS, ...options };

  const absences = events
    .filter((e) => ["window_blur", "visibility_hidden"].includes(e.type))
    .map((e) => ({ at: new Date(e.occurredAt).getTime(), durationMs: e.durationMs || 0 }))
    .filter((e) => Number.isFinite(e.at));

  if (absences.length === 0) return [];

  const hits = [];

  for (const answer of answers) {
    if (!answer.isCorrect || !answer.answeredAt) continue;

    const answeredAt = new Date(answer.answeredAt).getTime();
    if (!Number.isFinite(answeredAt)) continue;

    // Ausencia que termina dentro de los 60 s previos a la respuesta.
    const related = absences.find((a) => {
      const gap = answeredAt - (a.at + a.durationMs);
      return gap >= 0 && gap <= 60_000 && a.durationMs / 1000 >= absenceSeconds;
    });

    if (!related) continue;

    const accuracy = groupAccuracyByQuestion.get(answer.questionId) ?? 1;
    if (accuracy >= 0.5) continue;

    hits.push({
      questionId: answer.questionId,
      position: answer.position,
      absenceSeconds: Math.round(related.durationMs / 1000),
      groupAccuracy: Math.round(accuracy * 100)
    });
  }

  return hits;
}

/* ---------------- Composicion ---------------- */

/** Gravedad acumulada, para poder ordenar la lista que revisara la docente. */
function scoreOf(signals) {
  return (
    signals.tooFast.length * 3 +
    signals.slowAndCorrect.length * 2 +
    signals.absenceThenCorrect.length * 3 +
    (signals.uniformPace ? 2 : 0) +
    (signals.violations >= signals.maxViolations ? 3 : signals.violations)
  );
}

const LABELS = {
  tooFast: (n) => `${n} respuesta(s) más rápidas que el tiempo de lectura`,
  slowAndCorrect: (n) => `${n} acierto(s) tras una pausa larga en preguntas que el grupo falla`,
  absenceThenCorrect: (n) => `${n} acierto(s) justo después de salir de la evaluación`,
  uniformPace: () => "Ritmo de respuesta anormalmente uniforme",
  violations: (n) => `${n} salida(s) de la evaluación`
};

function levelOf(score) {
  if (score >= 8) return "alta";
  if (score >= 4) return "media";
  return score > 0 ? "baja" : "ninguna";
}

/** Traduce las senales a frases legibles para la docente. */
function buildReasons(signals) {
  const reasons = [];
  if (signals.tooFast.length) reasons.push(LABELS.tooFast(signals.tooFast.length));
  if (signals.slowAndCorrect.length) {
    reasons.push(LABELS.slowAndCorrect(signals.slowAndCorrect.length));
  }
  if (signals.absenceThenCorrect.length) {
    reasons.push(LABELS.absenceThenCorrect(signals.absenceThenCorrect.length));
  }
  if (signals.uniformPace) reasons.push(LABELS.uniformPace());
  if (signals.violations > 0) reasons.push(LABELS.violations(signals.violations));
  return reasons;
}

/**
 * Analiza un intento contra las estadisticas del grupo.
 *
 * @returns {{score, level, signals, reasons}} `level` es solo una ayuda visual
 *          para ordenar la revision, no un veredicto.
 */
function analyzeAttempt({ attempt, answers, events, groupStats, options = {} }) {
  const signals = {
    tooFast: tooFastToRead(answers, options),
    slowAndCorrect: slowAndCorrect(
      answers,
      groupStats.latencyByQuestion,
      groupStats.accuracyByQuestion,
      options
    ),
    absenceThenCorrect: absenceThenCorrect(
      answers,
      events,
      groupStats.accuracyByQuestion,
      options
    ),
    uniformPace: uniformPace(answers, options),
    violations: attempt.violations || 0,
    maxViolations: attempt.maxViolations || 5
  };

  const score = scoreOf(signals);

  return { score, level: levelOf(score), signals, reasons: buildReasons(signals) };
}

/**
 * Descarta las senales que afecta a casi todo el grupo.
 *
 * POR QUE HACE FALTA
 *
 * Si el 90 % de la clase dispara el mismo indicador, ese indicador no esta
 * senalando comportamiento individual: esta senalando que el umbral no encaja
 * con este examen. Por ejemplo, un quiz de aritmetica mental con enunciados
 * largos hace que casi todos respondan "mas rapido de lo que se lee".
 *
 * Sin este filtro el panel marca a los 40 estudiantes en rojo, que es
 * exactamente igual de util que no marcar a ninguno — con el agravante de que
 * invita a sospechar de todo el mundo.
 *
 * @param {Array} analyses  resultado de analyzeAttempt por intento
 * @param {number} threshold  proporcion a partir de la cual la senal es del grupo
 */
function suppressGroupWideSignals(analyses, threshold = 0.6) {
  if (analyses.length < 4) return { analyses, groupWide: [] };

  const kinds = ["tooFast", "slowAndCorrect", "absenceThenCorrect", "uniformPace"];
  const groupWide = [];

  for (const kind of kinds) {
    const affected = analyses.filter((a) =>
      kind === "uniformPace" ? Boolean(a.signals[kind]) : a.signals[kind].length > 0
    ).length;

    const prevalence = affected / analyses.length;
    if (prevalence >= threshold) {
      groupWide.push({ kind, affected, total: analyses.length, prevalence });
    }
  }

  if (groupWide.length === 0) return { analyses, groupWide };

  const suppressed = new Set(groupWide.map((g) => g.kind));

  const rescored = analyses.map((analysis) => {
    const signals = { ...analysis.signals };
    for (const kind of suppressed) {
      signals[kind] = kind === "uniformPace" ? null : [];
    }

    const score = scoreOf(signals);
    const reasons = buildReasons(signals);

    return {
      ...analysis,
      score,
      level: levelOf(score),
      reasons,
      // Se conserva lo suprimido para poder mostrarlo como contexto, no como
      // senal individual.
      suppressed: [...suppressed]
    };
  });

  return { analyses: rescored, groupWide };
}

/** Estadisticas del grupo que necesitan los indicadores. */
function buildGroupStats(allAnswers) {
  const latencyByQuestion = new Map();
  const correctByQuestion = new Map();
  const totalByQuestion = new Map();

  for (const answer of allAnswers) {
    if (Number.isFinite(toNumber(answer.latencyMs)) && answer.latencyMs > 0) {
      if (!latencyByQuestion.has(answer.questionId)) latencyByQuestion.set(answer.questionId, []);
      latencyByQuestion.get(answer.questionId).push(answer.latencyMs);
    }

    totalByQuestion.set(answer.questionId, (totalByQuestion.get(answer.questionId) || 0) + 1);
    if (answer.isCorrect) {
      correctByQuestion.set(answer.questionId, (correctByQuestion.get(answer.questionId) || 0) + 1);
    }
  }

  const accuracyByQuestion = new Map();
  for (const [questionId, total] of totalByQuestion) {
    accuracyByQuestion.set(questionId, (correctByQuestion.get(questionId) || 0) / total);
  }

  return { latencyByQuestion, accuracyByQuestion, totalByQuestion };
}

module.exports = {
  DEFAULTS,
  analyzeAttempt,
  buildGroupStats,
  suppressGroupWideSignals,
  tooFastToRead,
  slowAndCorrect,
  uniformPace,
  absenceThenCorrect,
  summarize,
  percentile
};
