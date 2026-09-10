import { get, post } from "../api.js";
import { el, showAlert, hideAlert, busy, renderHud, renderWatermark, requireSession } from "../ui.js";
import { renderMath } from "../math.js";
import { createSplitScreenDetector } from "../split-screen.js";

/**
 * Motor de evaluación del estudiante.
 *
 * Este archivo **no sabe** cuál es la respuesta correcta ni cuánta nota lleva.
 * No puede saberlo: el servidor no se lo dice. Su trabajo es mostrar la pregunta
 * que le den, enviar la opción elegida y reportar telemetría.
 *
 * Lo mismo con las vidas: el contador que se ve es un reflejo de lo que decide
 * el servidor. Manipularlo desde la consola no devuelve ninguna vida.
 */

const assessmentId = Number(new URLSearchParams(window.location.search).get("evaluacion"));

const alertBox = document.getElementById("alert");
const introCard = document.getElementById("introCard");
const questionCard = document.getElementById("questionCard");
const resultCard = document.getElementById("resultCard");
const lifeDialog = document.getElementById("lifeDialog");
const gameOverDialog = document.getElementById("gameOverDialog");
const frozenDialog = document.getElementById("frozenDialog");

const state = {
  attemptId: null,
  item: null,
  selectedKey: null,
  remainingSeconds: null,
  heartbeatSeq: 0,
  pendingEvents: [],
  finished: false,
  answered: false,
  paused: false,
  timerId: null,
  heartbeatId: null,
  focusLostAt: 0,
  frozen: false,
  detector: null,
  lives: 5,
  maxLives: 5,
  showFeedback: "after_close",
  declarationHash: null,
  startedAt: null
};

/* ---------------- Utilidades ---------------- */

function show(section) {
  for (const card of [introCard, questionCard, resultCard]) {
    card.hidden = card !== section;
  }
}

function formatTime(seconds) {
  const safe = Math.max(0, seconds ?? 0);
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

/** Dibuja los corazones: llenos los que quedan, apagados los perdidos. */
function renderLives(container, remaining, max) {
  container.replaceChildren(
    ...Array.from({ length: max }, (_, i) =>
      el("span", { class: i < remaining ? "life" : "life life--lost", text: "♥" })
    )
  );
}

/* ---------------- Telemetría ---------------- */

function queueEvent(type, durationMs = null) {
  if (state.finished || !state.attemptId) return;
  state.pendingEvents.push({
    type,
    occurredAt: new Date().toISOString(),
    elapsedSeconds: 0,
    ...(durationMs !== null ? { durationMs } : {})
  });
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    state.focusLostAt = Date.now();
    queueEvent("visibility_hidden");
    // Se envía de inmediato: si no vuelve, el evento ya llegó.
    sendHeartbeat();
  } else if (state.focusLostAt) {
    queueEvent("visibility_visible", Date.now() - state.focusLostAt);
    state.focusLostAt = 0;
    sendHeartbeat();
  }
});

window.addEventListener("blur", () => {
  if (!state.focusLostAt) state.focusLostAt = Date.now();
  queueEvent("window_blur");
});

document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && !state.finished && state.attemptId) {
    queueEvent("fullscreen_exit");
  }
});

/* ---------------- Detección de screen sharing ---------------- */
(function interceptScreenShare() {
  if (!navigator.mediaDevices?.getDisplayMedia) return;

  const _orig = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
  let _shareIntervalId = null;

  navigator.mediaDevices.getDisplayMedia = async function (opts) {
    const stream = await _orig(opts);

    queueEvent("screen_share_started");
    sendHeartbeat();

    // Monitoreo continuo: si siguen compartiendo, se reporta cada 15 s.
    _shareIntervalId = setInterval(() => {
      const active = stream.getTracks().some((t) => t.readyState === "live");
      if (active && !state.finished) {
        queueEvent("screen_share_active");
        sendHeartbeat();
      } else {
        clearInterval(_shareIntervalId);
        _shareIntervalId = null;
      }
    }, 15_000);

    stream.getTracks().forEach((track) => {
      track.addEventListener("ended", () => {
        clearInterval(_shareIntervalId);
        _shareIntervalId = null;
      });
    });

    return stream;
  };
})();

/** Pausa el quiz: deshabilita el botón de siguiente y las opciones. */
function pauseQuiz() {
  state.paused = true;
  const nextBtn = document.getElementById("nextBtn");
  if (nextBtn) nextBtn.disabled = true;
  document.querySelectorAll(".option-btn").forEach((btn) => { btn.disabled = true; });
}

/** Reanuda el quiz tras un aviso de vida perdida. */
function resumeQuiz() {
  state.paused = false;
  const nextBtn = document.getElementById("nextBtn");
  // Solo habilitar "Siguiente" si ya hay una opción seleccionada
  if (nextBtn && state.selectedKey) nextBtn.disabled = false;
  document.querySelectorAll(".option-btn").forEach((btn) => { btn.disabled = false; });
}

/** Aviso al perder una vida. Pausa el quiz y muestra el motivo. */
function showLifeLost(outcome) {
  const reason = outcome.violationReason || "Saliste de la evaluación";
  document.getElementById("lifeMessage").textContent =
    `${reason}. Te quedan ${outcome.livesRemaining} vida(s). ` +
    "Al agotarlas, el intento se cierra con lo que lleves respondido.";

  const continueBtn = document.getElementById("lifeContinueBtn");
  if (continueBtn) continueBtn.textContent = "Reactivar";

  renderLives(document.getElementById("lifeDialogHearts"), outcome.livesRemaining, outcome.maxLives);

  pauseQuiz();
  if (!lifeDialog.open) lifeDialog.showModal();
}

/* ---------------- Congelación por pantalla dividida ---------------- */

/**
 * El examen queda detenido hasta que la docente lo libere.
 *
 * A diferencia de la pérdida de vida, aquí el estudiante NO tiene botón: el
 * diálogo se abre sin `close` disponible y el reloj local se para. La única
 * salida es que el servidor conteste `frozen: false` en un latido posterior.
 */
function enterFrozen(outcome) {
  if (state.frozen) return;
  state.frozen = true;

  pauseQuiz();
  if (state.timerId) { clearInterval(state.timerId); state.timerId = null; }
  if (lifeDialog.open) lifeDialog.close();

  document.getElementById("frozenMessage").textContent =
    outcome.frozenReason || "Tu examen está en pausa.";
  if (!frozenDialog.open) frozenDialog.showModal();
}

/** El servidor dice que ya lo liberaron: se reanuda donde estaba. */
function exitFrozen(outcome) {
  if (!state.frozen) return;
  state.frozen = false;

  if (frozenDialog.open) frozenDialog.close();
  if (typeof outcome.remainingSeconds === "number") {
    state.remainingSeconds = outcome.remainingSeconds;
  }

  // La geometría actual pasa a ser la nueva referencia. Sin esto, un estudiante
  // al que se libera mientras sigue en pantalla dividida se volvería a congelar
  // en el acto y quedaría atrapado en un bucle.
  state.detector?.rebaseline();

  resumeQuiz();
  startTimers();
}

async function sendHeartbeat() {
  if (state.finished || !state.attemptId) return;

  const events = state.pendingEvents.splice(0, state.pendingEvents.length);
  state.heartbeatSeq += 1;

  try {
    const outcome = await post(`/api/v1/attempts/${state.attemptId}/heartbeat`, {
      seq: state.heartbeatSeq,
      clientTime: new Date().toISOString(),
      events
    });

    if (typeof outcome.livesRemaining === "number") {
      state.lives = outcome.livesRemaining;
      state.maxLives = outcome.maxLives ?? state.maxLives;
      renderLives(document.getElementById("lives"), state.lives, state.maxLives);
    }

    if (typeof outcome.remainingSeconds === "number") {
      state.remainingSeconds = outcome.remainingSeconds;
    }

    if (outcome.gameOver) return handleGameOver();

    if (outcome.frozen) return enterFrozen(outcome);
    if (state.frozen && outcome.frozen === false) exitFrozen(outcome);

    if (outcome.lifeLost) showLifeLost(outcome);
  } catch {
    // Si falla, los eventos vuelven a la cola para el siguiente latido.
    state.pendingEvents.unshift(...events);
  }
}

async function handleGameOver() {
  state.finished = true;
  stopTimers();
  if (lifeDialog.open) lifeDialog.close();
  if (!gameOverDialog.open) gameOverDialog.showModal();
}

/* ---------------- Temporizador ---------------- */

function tick() {
  if (state.remainingSeconds === null || state.finished) return;

  state.remainingSeconds = Math.max(0, state.remainingSeconds - 1);

  const timer = document.getElementById("timer");
  timer.textContent = formatTime(state.remainingSeconds);
  timer.style.color =
    state.remainingSeconds <= 60
      ? "var(--destructive)"
      : state.remainingSeconds <= 300
        ? "var(--accent)"
        : "";

  if (state.remainingSeconds === 0) refreshAttempt();
}

function startTimers() {
  if (!state.timerId) state.timerId = setInterval(tick, 1000);
  if (!state.heartbeatId) state.heartbeatId = setInterval(sendHeartbeat, 10_000);
  startSplitScreenWatch();
}

/**
 * Arranca la vigilancia de pantalla dividida.
 *
 * La referencia se toma aquí, con el examen ya en pantalla: si se tomara antes
 * de renderizar, cualquier ajuste de la propia página contaría como reducción.
 *
 * Solo `onConfirmed` congela. `viewport_shrink` y `viewport_restored` se envían
 * como telemetría —quedan en el monitor para que la docente vea el patrón— pero
 * no detienen nada por sí solos.
 */
function startSplitScreenWatch() {
  if (state.detector || !state.attemptId) return;

  state.detector = createSplitScreenDetector({
    onShrink(evidence) {
      queueEvent("viewport_shrink");
      state.pendingEvents.at(-1).evidence = evidence;
    },
    onRestored(evidence) {
      queueEvent("viewport_restored", evidence.shrunkForMs);
    },
    onConfirmed(evidence) {
      queueEvent("split_screen_freeze");
      const ev = state.pendingEvents.at(-1);
      if (ev) ev.evidence = { ...evidence, questionPosition: state.item?.position ?? null };
      // Se envía de inmediato: esperar al latido de los 10 s le regalaría al
      // estudiante ese margen con el examen todavía activo.
      sendHeartbeat();
    }
  });

  state.detector.start();
}

function stopTimers() {
  clearInterval(state.timerId);
  clearInterval(state.heartbeatId);
  state.timerId = null;
  state.heartbeatId = null;
}

/* ---------------- Render de la pregunta ---------------- */

const LETTERS = "ABCDEFGHIJ";

async function renderItem(attempt) {
  state.item = attempt.item;
  state.selectedKey = null;
  state.answered = false;
  state.remainingSeconds = attempt.remainingSeconds;
  if (!state.startedAt) state.startedAt = Date.now();
  state.showFeedback = attempt.assessment.showFeedback;

  // La marca que se superpone la compone el servidor. Si la evaluación no la
  // pide, `attempt.watermark` viene en null y la capa se retira.
  renderWatermark(attempt.watermark);

  const { progress, item } = attempt;

  document.getElementById("qCurrent").textContent = progress.position + 1;
  document.getElementById("qTotal").textContent = progress.total;
  document.getElementById("qFill").style.width = `${(progress.position / progress.total) * 100}%`;
  document.getElementById("timer").textContent = formatTime(attempt.remainingSeconds);
  const stemEl = document.getElementById("questionStem");
  stemEl.textContent = item.stem;
  await renderMath(stemEl);
  document.getElementById("courseTag").textContent = attempt.assessment.title;
  document.getElementById("topicLabel").textContent = "◆ Pregunta";

  document.getElementById("feedback").replaceChildren();

  const answers = document.getElementById("answers");
  const numericField = document.getElementById("numericField");
  const nextBtn = document.getElementById("nextBtn");

  nextBtn.disabled = true;
  nextBtn.textContent = "Responder";

  if (item.type === "numeric") {
    answers.replaceChildren();
    answers.hidden = true;
    numericField.hidden = false;

    const input = document.getElementById("numericAnswer");
    input.value = "";
    input.oninput = () => {
      nextBtn.disabled = input.value.trim() === "";
    };
    input.focus();
  } else {
    numericField.hidden = true;
    answers.hidden = false;

    answers.replaceChildren(
      ...item.options.map((option, index) =>
        el(
          "button",
          {
            class: "answer",
            type: "button",
            dataset: { key: option.key },
            onClick: (event) => selectOption(event.currentTarget, option.key)
          },
          [el("span", { class: "answer-key", text: LETTERS[index] }), el("span", { class: "answer-label", text: option.label })]
        )
      )
    );
    for (const label of answers.querySelectorAll(".answer-label")) await renderMath(label);
  }

  show(questionCard);
  startTimers();
}

function selectOption(button, key) {
  if (state.answered) return;

  state.selectedKey = key;
  for (const node of document.querySelectorAll(".answer")) {
    node.classList.toggle("is-selected", node.dataset.key === key);
  }
  document.getElementById("nextBtn").disabled = false;
}

/**
 * Retroalimentación en vivo.
 *
 * Solo se pinta si el servidor la envía. Con `after_close` no llega nada, así
 * que aquí no hay forma de revelar la respuesta aunque se manipule el cliente.
 */
async function renderLiveFeedback(feedback) {
  if (!feedback) return false;

  state.answered = true;

  for (const node of document.querySelectorAll(".answer")) {
    node.disabled = true;
    if (node.dataset.key === String(feedback.correctKey)) {
      node.classList.remove("is-selected");
      node.classList.add("is-correct");
      node.querySelector(".answer-key").textContent = "✓";
    } else if (node.dataset.key === state.selectedKey && !feedback.isCorrect) {
      node.classList.remove("is-selected");
      node.classList.add("is-wrong");
      node.querySelector(".answer-key").textContent = "✕";
    }
  }

  const explanationEl = el("span", {
    class: "feedback-explanation",
    text: feedback.explanation || (feedback.isCorrect ? "¡Bien!" : "Sigue adelante.")
  });

  document.getElementById("feedback").replaceChildren(
    el("div", { class: `feedback ${feedback.isCorrect ? "feedback--correct" : "feedback--wrong"}` }, [
      el("span", {
        class: "label",
        text: feedback.isCorrect ? "▸ Correcto" : "▸ Incorrecto"
      }),
      explanationEl
    ])
  );
  await renderMath(explanationEl);

  const nextBtn = document.getElementById("nextBtn");
  nextBtn.textContent = "Siguiente →";
  nextBtn.disabled = false;
  return true;
}

/* ---------------- Resultado ---------------- */

function createGaugeSVG(pct, color) {
  const ns = "http://www.w3.org/2000/svg";
  const r = 52, cx = 60, cy = 60;
  const circ = 2 * Math.PI * r;

  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "120");
  svg.setAttribute("height", "120");
  svg.setAttribute("viewBox", "0 0 120 120");
  svg.style.transform = "rotate(-90deg)";

  const track = document.createElementNS(ns, "circle");
  track.setAttribute("cx", cx); track.setAttribute("cy", cy); track.setAttribute("r", r);
  track.setAttribute("fill", "none");
  track.setAttribute("stroke", "oklch(0.22 0.04 290)");
  track.setAttribute("stroke-width", "9");

  const arc = document.createElementNS(ns, "circle");
  arc.setAttribute("cx", cx); arc.setAttribute("cy", cy); arc.setAttribute("r", r);
  arc.setAttribute("fill", "none");
  arc.setAttribute("stroke", color);
  arc.setAttribute("stroke-width", "9");
  arc.setAttribute("stroke-linecap", "round");
  arc.setAttribute("stroke-dasharray", `${circ * pct / 100} ${circ}`);
  arc.style.transition = "stroke-dasharray 0.8s ease";

  svg.appendChild(track);
  svg.appendChild(arc);
  return svg;
}

async function renderResult(result) {
  state.finished = true;
  stopTimers();

  const summary = document.getElementById("resultSummary");
  const topicsEl = document.getElementById("resultTopics");
  const dotsEl = document.getElementById("resultDots");
  const detail = document.getElementById("resultDetail");

  if (!result.gradeAvailable) {
    summary.replaceChildren(
      el("p", { class: "muted", style: "margin:1rem 0", text: result.message || "Respuesta registrada." })
    );
    if (topicsEl) topicsEl.hidden = true;
    if (dotsEl) dotsEl.hidden = true;
    if (detail) detail.replaceChildren();
    get("/api/v1/my/stats")
      .then((s) => renderHud(document.getElementById("hud"), { stats: s, hideExit: true }))
      .catch(() => {});
    show(resultCard);
    return;
  }

  const passed = result.grade >= (result.scaleMax || 5) * 0.6;
  const pct = result.maxScore > 0 ? Math.round((result.rawScore / result.maxScore) * 100) : 0;
  const detailItems = Array.isArray(result.detail) ? result.detail : [];
  const correctCount = detailItems.length > 0
    ? detailItems.filter(d => d.isCorrect).length
    : (result.rawScore ?? 0);
  const wrongCount = detailItems.length > 0
    ? detailItems.filter(d => !d.isCorrect).length
    : (result.maxScore ?? 0) - (result.rawScore ?? 0);
  const elapsed = state.startedAt ? Math.round((Date.now() - state.startedAt) / 1000) : null;

  const pctColor = passed ? "var(--success)" : pct >= 50 ? "var(--accent)" : "var(--destructive)";

  summary.replaceChildren(
    el("div", { class: "result-radial" }, [
      el("p", { class: "result-headline", text: passed ? "¡Buen trabajo!" : "Sigue practicando" }),
      el("div", { class: "result-gauge-wrap" }, [
        createGaugeSVG(pct, pctColor),
        el("div", { class: "result-gauge-center" }, [
          el("div", { class: "result-gauge-pct", style: `color:${pctColor}`, text: `${pct}%` }),
          el("div", { class: "result-gauge-sub", text: "Puntaje" })
        ])
      ]),
      el("p", { class: "result-grade", text: `${result.grade ?? "—"} / ${result.scaleMax}` })
    ]),
    el("div", { class: "result-metrics" }, [
      el("div", { class: "result-metric" }, [
        el("div", { class: "result-metric-icon", text: "✓" }),
        el("div", { class: "result-metric-value", style: "color:var(--success)", text: String(correctCount) }),
        el("div", { class: "result-metric-label", text: "Correctas" })
      ]),
      el("div", { class: "result-metric" }, [
        el("div", { class: "result-metric-icon", text: "✕" }),
        el("div", { class: "result-metric-value", style: "color:var(--destructive)", text: String(wrongCount) }),
        el("div", { class: "result-metric-label", text: "Incorrectas" })
      ]),
      el("div", { class: "result-metric" }, [
        el("div", { class: "result-metric-icon", text: "⏱" }),
        el("div", { class: "result-metric-value", text: elapsed !== null ? formatTime(elapsed) : "—" }),
        el("div", { class: "result-metric-label", text: "Tiempo" })
      ]),
      el("div", { class: "result-metric" }, [
        el("div", { class: "result-metric-icon", text: "⚡" }),
        el("div", { class: "result-metric-value", style: "color:var(--accent)", text: `+${correctCount * 10}` }),
        el("div", { class: "result-metric-label", text: "XP" })
      ])
    ])
  );

  // Topic breakdown
  if (topicsEl) {
    const withTopics = detailItems.filter(d => d.topic);
    if (withTopics.length > 0) {
      const byTopic = {};
      for (const d of detailItems) {
        const t = d.topic || "Sin tema";
        if (!byTopic[t]) byTopic[t] = { correct: 0, total: 0 };
        byTopic[t].total++;
        if (d.isCorrect) byTopic[t].correct++;
      }
      const topics = Object.entries(byTopic).sort((a, b) =>
        (b[1].correct / b[1].total) - (a[1].correct / a[1].total)
      );
      topicsEl.replaceChildren(
        el("p", { class: "label", style: "margin:0 0 .5rem", text: "◆ Rendimiento por tema" }),
        el("div", { class: "topic-bars" }, topics.map(([name, data]) => {
          const tp = Math.round((data.correct / data.total) * 100);
          const fillClass = tp >= 70 ? "topic-fill--high" : tp >= 50 ? "topic-fill--mid" : "topic-fill--low";
          return el("div", { class: "topic-row" }, [
            el("div", { class: "topic-row-header" }, [
              el("span", { class: "topic-row-name", text: name }),
              el("span", { class: "topic-row-stat", text: `${tp}% · ${data.correct}/${data.total}` })
            ]),
            el("div", { class: "topic-track" }, [
              el("div", { class: `topic-fill ${fillClass}`, style: `width:${tp}%` })
            ])
          ]);
        }))
      );
      topicsEl.hidden = false;
    } else {
      topicsEl.hidden = true;
    }
  }

  // Question dot grid with expandable detail
  if (dotsEl && detailItems.length > 0) {
    let expandedIdx = null;

    function makeDotBtns() {
      return detailItems.map((entry, i) => {
        const btn = el("button", {
          class: `dot dot--${entry.isCorrect ? "correct" : "wrong"}${expandedIdx === i ? " dot--active" : ""}`,
          type: "button",
          text: String(i + 1)
        });
        btn.addEventListener("click", () => {
          expandedIdx = expandedIdx === i ? null : i;
          renderDotSection();
        });
        return btn;
      });
    }

    async function renderDotSection() {
      const children = [
        el("p", { class: "label", style: "margin:0 0 .35rem", text: "◆ Detalle de preguntas" }),
        el("div", { class: "dot-legend" }, [
          el("div", { class: "dot-legend-item" }, [
            el("span", { class: "dot-legend-color", style: "background:var(--success)" }),
            el("span", { text: "Correcta" })
          ]),
          el("div", { class: "dot-legend-item" }, [
            el("span", { class: "dot-legend-color", style: "background:var(--destructive)" }),
            el("span", { text: "Incorrecta" })
          ])
        ]),
        el("div", { class: "dot-grid" }, makeDotBtns())
      ];

      if (expandedIdx !== null) {
        const entry = detailItems[expandedIdx];
        const stemEl = el("div", { class: "q-detail-stem", text: entry.stem ?? "" });
        const expId = `qexp-${expandedIdx}`;
        const expEl = entry.explanation
          ? el("div", { class: "q-detail-explanation", id: expId, text: entry.explanation })
          : null;

        const panel = el("div", { class: "q-detail" }, [
          stemEl,
          el("div", {
            class: "q-detail-answer",
            style: entry.isCorrect ? "color:var(--success)" : "color:var(--destructive)",
            text: `${entry.isCorrect ? "✓" : "✕"} Tu respuesta: ${entry.yourAnswer ?? "(sin responder)"}`
          }),
          ...(!entry.isCorrect && entry.correctAnswer
            ? [el("div", { class: "q-detail-answer", style: "color:var(--success)", text: `✓ Correcta: ${entry.correctAnswer}` })]
            : []),
          ...(expEl ? [expEl] : [])
        ]);
        children.push(panel);

        dotsEl.replaceChildren(...children);
        await renderMath(stemEl);
        if (expEl) await renderMath(expEl);
        return;
      }

      dotsEl.replaceChildren(...children);
    }

    await renderDotSection();
    dotsEl.hidden = false;
  } else if (dotsEl) {
    dotsEl.hidden = true;
  }

  if (detail) detail.replaceChildren();

  get("/api/v1/my/stats")
    .then((s) => renderHud(document.getElementById("hud"), { stats: s, hideExit: true }))
    .catch(() => {});

  show(resultCard);
}

/* ---------------- Flujo ---------------- */

async function refreshAttempt() {
  try {
    const data = await get(`/api/v1/attempts/${state.attemptId}`);
    if (data.finished) return await renderResult(data.result);
    if (!data.attempt.item) return submitAttempt();
    await renderItem(data.attempt);
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

async function answerAndContinue() {
  const nextBtn = document.getElementById("nextBtn");

  // Segunda pulsación tras ver la retroalimentación: avanzar.
  if (state.answered) return refreshAttempt();

  const restore = busy(nextBtn, "Guardando...");
  const payload = { questionId: state.item.questionId };

  if (state.item.type === "numeric") {
    payload.numericAnswer = Number(document.getElementById("numericAnswer").value);
  } else {
    payload.answerKey = state.selectedKey;
  }

  try {
    const data = await post(`/api/v1/attempts/${state.attemptId}/answers`, payload);
    restore();
    sendHeartbeat();

    if (await renderLiveFeedback(data.feedback)) return;
    if (!data.attempt.item) return submitAttempt();
    await renderItem(data.attempt);
  } catch (error) {
    restore();
    if (error.status === 409) return refreshAttempt();
    showAlert(alertBox, error.message);
  }
}

async function submitAttempt() {
  try {
    const data = await post(`/api/v1/attempts/${state.attemptId}/submit`);
    await renderResult(data.result);
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

async function startAttempt() {
  const restore = busy(document.getElementById("startBtn"), "Preparando...");

  try {
    // Se envía el hash de la versión aceptada, no un simple "sí". Si el texto
    // cambió mientras la página estaba abierta, el servidor lo rechaza en vez
    // de dar por aceptada una redacción que el estudiante nunca vio.
    const data = await post(`/api/v1/assessments/${assessmentId}/attempts`, {
      declarationHash: state.declarationHash
    });
    if (data.finished) return await renderResult(data.result);

    state.attemptId = data.attempt.id;
    state.maxLives = data.attempt.maxViolations ?? 5;
    state.lives = Math.max(0, state.maxLives - (data.attempt.violations ?? 0));
    renderLives(document.getElementById("lives"), state.lives, state.maxLives);

    document.documentElement.requestFullscreen?.().catch(() => {});

    if (!data.attempt.item) return submitAttempt();
    await renderItem(data.attempt);
  } catch (error) {
    restore();
    showAlert(alertBox, error.message);
  }
}

/* ---------------- Eventos de la interfaz ---------------- */

document.getElementById("declarationCheck").addEventListener("change", (event) => {
  document.getElementById("startBtn").disabled = !event.target.checked;
});

document.getElementById("startBtn").addEventListener("click", startAttempt);
document.getElementById("nextBtn").addEventListener("click", answerAndContinue);
document.getElementById("lifeContinueBtn").addEventListener("click", () => {
  lifeDialog.close();
  resumeQuiz();
});
document.getElementById("gameOverBtn").addEventListener("click", () => {
  gameOverDialog.close();
  refreshAttempt();
});

// Último latido al cerrar: recupera los eventos que quedaron en cola.
window.addEventListener("pagehide", () => {
  if (state.finished || !state.attemptId || state.pendingEvents.length === 0) return;
  navigator.sendBeacon?.(
    `/api/v1/attempts/${state.attemptId}/heartbeat`,
    new Blob([JSON.stringify({ seq: state.heartbeatSeq + 1, events: state.pendingEvents })], {
      type: "application/json"
    })
  );
});

/* ---------------- Requisitos previos (Fase 2D) ---------------- */

/**
 * Pinta lo que hace falta ANTES de empezar: declaración y, si aplica, el aviso
 * de Safe Exam Browser.
 *
 * Se consulta antes de mostrar el botón a propósito. Si el estudiante
 * descubriera el requisito con un error después de pulsar «Insert coin», lo
 * haría con el examen ya empezado y el reloj corriendo.
 */
async function renderRequirements() {
  const box = document.getElementById("declarationBox");
  const notice = document.getElementById("sebNotice");
  const startBtn = document.getElementById("startBtn");

  let reqs;
  try {
    reqs = await get(`/api/v1/assessments/${assessmentId}/requisitos`);
  } catch {
    // Si no se pueden leer los requisitos, no se bloquea el examen: el servidor
    // vuelve a comprobarlos al iniciar y esa es la comprobación que manda.
    startBtn.disabled = false;
    return;
  }

  if (reqs.seb && reqs.seb.required && reqs.seb.status !== "verified") {
    notice.hidden = false;
    notice.className = "alert error";
    notice.textContent =
      reqs.seb.status === "mismatch"
        ? "Tu Safe Exam Browser tiene otra configuración. Pide a tu docente el archivo correcto."
        : "Esta evaluación debe presentarse con Safe Exam Browser. Ábrela desde el archivo que te entregó tu docente.";
    startBtn.disabled = true;
    return;
  }

  if (!reqs.declaration) {
    // Sin declaración exigida no hay nada que aceptar: el botón se habilita.
    startBtn.disabled = false;
    return;
  }

  state.declarationHash = reqs.declaration.hash;
  document.getElementById("declarationIntro").textContent = reqs.declaration.intro;

  const list = document.getElementById("declarationPoints");
  list.replaceChildren(...reqs.declaration.points.map((text) => el("li", { text })));

  box.hidden = false;
}

/* ---------------- Arranque ---------------- */

async function init() {
  hideAlert(alertBox);

  const user = await requireSession();
  renderHud(document.getElementById("hud"), { user, stats: {}, hideExit: true });
  renderWatermark(user);

  if (!Number.isInteger(assessmentId) || assessmentId <= 0) {
    showAlert(alertBox, "No se indicó qué evaluación presentar.");
    return;
  }

  try {
    const assessments = await get("/api/v1/my/assessments");
    const assessment = assessments.find((a) => a.id === assessmentId);

    if (!assessment) {
      showAlert(alertBox, "Esta evaluación no está disponible para ti.");
      return;
    }

    document.title = `${assessment.title} | Buenaventura Quiz`;
    document.getElementById("introTitle").textContent = assessment.title;
    document.getElementById("introMeta").textContent =
      `${assessment.courseName} · ${assessment.durationMinutes} minutos`;
    const introInstructionsEl = document.getElementById("introInstructions");
    introInstructionsEl.textContent = assessment.instructions || "";
    await renderMath(introInstructionsEl);

    if (assessment.openAttemptId) {
      state.attemptId = assessment.openAttemptId;
      return refreshAttempt();
    }

    if (!assessment.available) {
      showAlert(alertBox, "Esta evaluación no está abierta en este momento.", "warning");
      return;
    }

    await renderRequirements();
    show(introCard);
  } catch (error) {
    showAlert(alertBox, error.message);
  }
}

init();
