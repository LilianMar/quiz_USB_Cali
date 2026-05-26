const MAX_FOCUS_VIOLATIONS = 5;
const DEFAULT_QUIZ_DURATION_MINUTES = 20;
const urlParams = new URLSearchParams(window.location.search);
const QUIZ_DURATION_MINUTES = Math.max(
  1,
  Number(urlParams.get("duration")) || Number(urlParams.get("durationMinutes")) || DEFAULT_QUIZ_DURATION_MINUTES
);
const QUIZ_DURATION_SECONDS = QUIZ_DURATION_MINUTES * 60;
const QUESTIONS_PER_LEVEL = {
  facil: 8,
  medio_alto: 7
};

const state = {
  studentName: "",
  studentId: null,
  questions: [],
  currentIndex: 0,
  selectedOption: null,
  correctAnswers: 0,
  startedAt: null,
  timeLimitSeconds: QUIZ_DURATION_SECONDS,
  finished: false,
  violations: 0,
  events: [],
  explanationShown: false,
  timerInterval: null,
  approvalCheckInterval: null
};

const startCard = document.getElementById("startCard");
const waitingCard = document.getElementById("waitingCard");
const quizCard = document.getElementById("quizCard");
const resultCard = document.getElementById("resultCard");
const warningModal = document.getElementById("warningModal");

const studentNameInput = document.getElementById("studentName");
const startBtn = document.getElementById("startBtn");
const closeModalBtn = document.getElementById("closeModalBtn");
const nextBtn = document.getElementById("nextBtn");
const nextBtnLabel = document.getElementById("nextBtnLabel");
const backFromWaitingBtn = document.getElementById("backFromWaitingBtn");
const startAfterApprovalBtn = document.getElementById("startAfterApprovalBtn");
const waitingStudentName = document.getElementById("waitingStudentName");
const waitingMessage = document.getElementById("waitingMessage");
const approvalMessage = document.getElementById("approvalMessage");
const declinedMessage = document.getElementById("declinedMessage");

const questionCounter = document.getElementById("questionCounter");
const questionText = document.getElementById("questionText");
const optionsContainer = document.getElementById("optionsContainer");
const feedbackPanel = document.getElementById("feedbackPanel");
const resultSummary = document.getElementById("resultSummary");
const resultMeta = document.getElementById("resultMeta");
const violationBadge = document.getElementById("violationBadge");
const timerText = document.getElementById("timerText");

function updateStartButtonState() {
  startBtn.disabled = !studentNameInput.value.trim();
}

function shuffle(array) {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function formatSeconds(seconds) {
  const mins = String(Math.floor(seconds / 60)).padStart(2, "0");
  const secs = String(seconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function elapsedSeconds() {
  if (!state.startedAt) return 0;
  return Math.floor((Date.now() - state.startedAt) / 1000);
}

function remainingSeconds() {
  return Math.max(0, state.timeLimitSeconds - elapsedSeconds());
}

function updateTimer() {
  timerText.textContent = `Tiempo restante: ${formatSeconds(remainingSeconds())}`;

  if (!state.finished && state.startedAt && remainingSeconds() <= 0) {
    finishQuiz(false, "timeout");
  }
}

function show(element) {
  element.classList.remove("hidden");
  element.classList.add("visible");
}

function hide(element) {
  element.classList.add("hidden");
  element.classList.remove("visible");
}

function setFeedback(content) {
  feedbackPanel.innerHTML = content;
  show(feedbackPanel);
}

function clearFeedback() {
  feedbackPanel.innerHTML = "";
  hide(feedbackPanel);
}

function lockOptions() {
  const inputs = optionsContainer.querySelectorAll('input[type="radio"]');
  inputs.forEach((input) => {
    input.disabled = true;
  });
}

function renderAnswerFeedback(question, isCorrect) {
  const correctAnswer = question.options[question.answerIndex];
  const explanation = question.explanation || "No explanation available for this question.";
  const status = isCorrect ? "Correcto" : "Incorrecto";
  const statusText = isCorrect
    ? "Tu respuesta coincide con el razonamiento esperado."
    : `La respuesta correcta era: ${correctAnswer}.`;

  setFeedback(`
    <strong>${status}</strong>
    <p>${statusText}</p>
    <p><strong>Explicacion:</strong> ${explanation}</p>
  `);
}

function renderQuestion() {
  const question = state.questions[state.currentIndex];
  state.selectedOption = null;
  state.explanationShown = false;
  nextBtn.disabled = true;
  nextBtnLabel.textContent = "Continuar";
  clearFeedback();

  questionCounter.textContent = `Pregunta ${state.currentIndex + 1} de ${state.questions.length}`;
  questionText.textContent = question.question;

  optionsContainer.innerHTML = "";

  question.options.forEach((option, index) => {
    const label = document.createElement("label");
    label.className = "option";

    const input = document.createElement("input");
    input.type = "radio";
    input.name = "questionOption";
    input.value = String(index);

    input.addEventListener("change", () => {
      state.selectedOption = Number(input.value);
      nextBtn.disabled = false;
    });

    const span = document.createElement("span");
    span.textContent = option;

    label.appendChild(input);
    label.appendChild(span);
    optionsContainer.appendChild(label);
  });
}

function registerViolation(type) {
  if (state.finished || !state.startedAt) return;

  state.violations += 1;
  const event = {
    type,
    timestamp: new Date().toISOString(),
    elapsedSeconds: elapsedSeconds()
  };
  state.events.push(event);

  violationBadge.textContent = `Cambios de foco: ${state.violations}`;
  show(warningModal);

  if (state.violations >= MAX_FOCUS_VIOLATIONS) {
    finishQuiz(true);
  }
}

function requestFullscreen() {
  const root = document.documentElement;
  if (!document.fullscreenElement && root.requestFullscreen) {
    root.requestFullscreen().catch(() => {
      // En algunos navegadores puede rechazarse si no hay gesto del usuario.
    });
  }
}

function pickQuestionsByLevel() {
  const selected = [];
  const levels = Object.keys(QUESTIONS_PER_LEVEL);

  levels.forEach((level) => {
    const bank = Array.isArray(QUESTION_BANK_BY_LEVEL[level]) ? QUESTION_BANK_BY_LEVEL[level] : [];
    const amount = Math.max(0, Number(QUESTIONS_PER_LEVEL[level]) || 0);
    const picked = shuffle(bank).slice(0, Math.min(amount, bank.length));
    selected.push(...picked);
  });

  return selected;
}

function initializeQuestions() {
  const selectedQuestions = pickQuestionsByLevel();

  const prepared = selectedQuestions.map((q) => {
    const optionPairs = q.options.map((opt, idx) => ({ text: opt, isCorrect: idx === q.answerIndex }));
    const shuffledOptions = shuffle(optionPairs);
    return {
      question: q.question,
      options: shuffledOptions.map((o) => o.text),
      answerIndex: shuffledOptions.findIndex((o) => o.isCorrect),
      explanation: q.explanation
    };
  });

  state.questions = shuffle(prepared);
}

function nextQuestion() {
  if (!state.explanationShown) {
    const current = state.questions[state.currentIndex];
    const isCorrect = state.selectedOption === current.answerIndex;

    if (isCorrect) {
      state.correctAnswers += 1;
    }

    state.explanationShown = true;
    lockOptions();
    renderAnswerFeedback(current, isCorrect);
    nextBtn.disabled = false;
    nextBtnLabel.textContent = state.currentIndex + 1 >= state.questions.length ? "Finalizar" : "Continuar";
    return;
  }

  const current = state.questions[state.currentIndex];
  state.currentIndex += 1;

  if (state.currentIndex >= state.questions.length) {
    finishQuiz(false);
    return;
  }

  renderQuestion();
}

async function saveResult() {
  const payload = {
    name: state.studentName,
    totalQuestions: state.questions.length,
    correctAnswers: state.correctAnswers,
    violations: state.violations,
    events: state.events
  };

  const response = await fetch("/api/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error("No se pudo guardar el resultado.");
  }

  return response.json();
}

async function finishQuiz(forcedByViolations, reason = "normal") {
  state.finished = true;
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
  }

  hide(quizCard);
  hide(warningModal);
  show(resultCard);

  const grade = ((state.correctAnswers * 5) / state.questions.length).toFixed(2);
  resultSummary.textContent = `${state.studentName}, obtuviste ${state.correctAnswers}/${state.questions.length} respuestas correctas. Nota final: ${grade}/5.0.`;

  let statusText = "Intento finalizado normalmente.";
  if (forcedByViolations) {
    statusText =
      "El intento se cerro automaticamente por exceder el limite de cambios de foco permitidos.";
  }
  if (reason === "timeout") {
    statusText = "El tiempo de la evaluación se agotó.";
  }

  resultMeta.innerHTML = `
    <p><strong>Cambios de foco registrados:</strong> ${state.violations}</p>
    <p><strong>Duración configurada:</strong> ${formatSeconds(state.timeLimitSeconds)}</p>
    <p><strong>Tiempo utilizado:</strong> ${formatSeconds(Math.min(elapsedSeconds(), state.timeLimitSeconds))}</p>
    <p><strong>Estado:</strong> ${statusText}</p>
  `;

  try {
    await saveResult();
  } catch (error) {
    resultMeta.innerHTML += "<p><strong>Advertencia:</strong> no se pudo guardar en servidor.</p>";
  }
}

function startQuiz() {
  const name = studentNameInput.value.trim();
  if (!name) {
    alert("Debes ingresar tu nombre completo.");
    return;
  }

  state.studentName = name;

  registerArrival(name);
}

async function registerArrival(name) {
  try {
    const response = await fetch("/api/register-arrival", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name })
    });

    const data = await response.json();

    if (!response.ok) {
      alert(data.error || "No se pudo registrar la llegada.");
      return;
    }

    state.studentId = data.approval.id;
    waitingStudentName.textContent = name;

    hide(startCard);
    hide(resultCard);
    show(waitingCard);
    waitingMessage.style.display = "block";
    approvalMessage.style.display = "none";
    declinedMessage.style.display = "none";
    backFromWaitingBtn.style.display = "inline-block";
    startAfterApprovalBtn.style.display = "none";

    state.approvalCheckInterval = setInterval(() => checkApprovalStatus(name), 2000);
  } catch (error) {
    alert("Error al registrar la llegada.");
  }
}

async function checkApprovalStatus(name) {
  try {
    const response = await fetch("/api/check-approval", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name })
    });

    const data = await response.json();

    if (data.status === "approved") {
      clearInterval(state.approvalCheckInterval);
      waitingMessage.style.display = "none";
      approvalMessage.style.display = "block";
      backFromWaitingBtn.style.display = "none";
      startAfterApprovalBtn.style.display = "inline-block";
    } else if (data.status === "declined") {
      clearInterval(state.approvalCheckInterval);
      waitingMessage.style.display = "none";
      declinedMessage.style.display = "block";
      backFromWaitingBtn.style.display = "inline-block";
      startAfterApprovalBtn.style.display = "none";
    }
  } catch (error) {
    // Error silencioso en polling
  }
}

function startQuizAfterApproval() {
  if (state.approvalCheckInterval) {
    clearInterval(state.approvalCheckInterval);
  }

  state.currentIndex = 0;
  state.correctAnswers = 0;
  state.timeLimitSeconds = QUIZ_DURATION_SECONDS;
  state.violations = 0;
  state.events = [];
  state.finished = false;
  state.explanationShown = false;
  state.startedAt = Date.now();
  violationBadge.textContent = "Cambios de foco: 0";

  initializeQuestions();

  hide(waitingCard);
  hide(resultCard);
  show(quizCard);

  renderQuestion();
  requestFullscreen();
  updateTimer();
  state.timerInterval = setInterval(updateTimer, 1000);
}

function goBackFromWaiting() {
  if (state.approvalCheckInterval) {
    clearInterval(state.approvalCheckInterval);
  }
  hide(waitingCard);
  show(startCard);
  studentNameInput.value = "";
  studentNameInput.focus();
  updateStartButtonState();
}

function restartQuiz() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
  }
  hide(quizCard);
  hide(resultCard);
  hide(warningModal);
  show(startCard);
  studentNameInput.focus();
}

/* ========== PROTECCIONES PARA DISPOSITIVOS MÓVILES ========== */

const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

if (isMobile) {
  let lastVolumeChangeTime = 0;
  let volumeChangeCount = 0;

  document.addEventListener("keydown", (evt) => {
    if (evt.keyCode === 24 || evt.keyCode === 25) {
      if (state.startedAt && !state.finished) {
        const now = Date.now();
        if (now - lastVolumeChangeTime < 500) {
          volumeChangeCount++;
        } else {
          volumeChangeCount = 1;
        }
        lastVolumeChangeTime = now;

        if (volumeChangeCount >= 2) {
          registerViolation("volume_button_combo_mobile");
          volumeChangeCount = 0;
        }
      }
    }
    if (evt.keyCode === 27) {
      evt.preventDefault();
    }
  });

  if (navigator.mediaSession) {
    navigator.mediaSession.setActionHandler("play", () => {});
    navigator.mediaSession.setActionHandler("pause", () => {});
    navigator.mediaSession.setActionHandler("stop", () => {});
  }
}

if (navigator.storage && navigator.storage.estimate) {
  const originalEstimate = navigator.storage.estimate.bind(navigator.storage);
  navigator.storage.estimate = function() {
    if (state.startedAt && !state.finished) {
      registerViolation("storage_access_attempt");
    }
    return originalEstimate();
  };
}

if (window.RTCConnection) {
  const originalRTCConnection = window.RTCConnection;
  window.RTCConnection = function() {
    if (state.startedAt && !state.finished) {
      registerViolation("rtc_connection_attempt");
    }
    throw new Error("Conexiones RTC bloqueadas.");
  };
}

document.addEventListener("touchstart", (event) => {
  if (event.touches.length > 4 && state.startedAt && !state.finished) {
    registerViolation("multi_touch_gesture");
  }
}, false);

document.addEventListener("touchmove", (event) => {
  if (state.startedAt && !state.finished && event.touches.length === 3) {
    event.preventDefault();
    registerViolation("three_finger_swipe");
  }
}, { passive: false });

window.addEventListener("orientationchange", () => {
  if (state.startedAt && !state.finished) {
    registerViolation("device_rotation_detected");
  }
});

if (window.DeviceOrientationEvent) {
  window.addEventListener("deviceorientation", (event) => {
    if (state.startedAt && !state.finished && Math.abs(event.beta) > 60) {
      registerViolation("extreme_device_tilt");
    }
  }, true);
}

if (window.screen && window.screen.orientation) {
  window.screen.orientation.onchange = () => {
    if (state.startedAt && !state.finished) {
      registerViolation("screen_orientation_changed");
    }
  };
}

startBtn.addEventListener("click", startQuiz);
nextBtn.addEventListener("click", nextQuestion);
closeModalBtn.addEventListener("click", () => hide(warningModal));
backFromWaitingBtn.addEventListener("click", goBackFromWaiting);
startAfterApprovalBtn.addEventListener("click", startQuizAfterApproval);
studentNameInput.addEventListener("input", updateStartButtonState);
studentNameInput.addEventListener("change", updateStartButtonState);

updateStartButtonState();

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    registerViolation("visibility_hidden");
  }
});

window.addEventListener("blur", () => registerViolation("window_blur"));

document.addEventListener("fullscreenchange", () => {
  if (state.startedAt && !state.finished && !document.fullscreenElement) {
    registerViolation("fullscreen_exit");
  }
});

document.addEventListener("contextmenu", (event) => event.preventDefault());
document.addEventListener("copy", (event) => event.preventDefault());
document.addEventListener("paste", (event) => event.preventDefault());

document.addEventListener("keydown", (event) => {
  const blocked = ["F12", "PrintScreen"];
  const ctrlBlocked = ["c", "v", "x", "u", "s", "p"];
  const shiftAltBlocked = ["s"];

  if (blocked.includes(event.key)) {
    event.preventDefault();
    if (event.key === "PrintScreen" && state.startedAt && !state.finished) {
      registerViolation("screenshot_key_pressed");
    }
  }

  if (event.ctrlKey && ctrlBlocked.includes(event.key.toLowerCase())) {
    event.preventDefault();
  }

  if (event.shiftKey && event.altKey && shiftAltBlocked.includes(event.key.toLowerCase())) {
    event.preventDefault();
    if (state.startedAt && !state.finished) {
      registerViolation("screenshot_shortcut");
    }
  }

  if (event.key === "PrintScreen") {
    event.preventDefault();
    if (state.startedAt && !state.finished) {
      registerViolation("screenshot_attempt");
    }
  }

  if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "s") {
    event.preventDefault();
    if (state.startedAt && !state.finished) {
      registerViolation("firefox_screenshot");
    }
  }

  if (event.metaKey && event.shiftKey && event.key.toLowerCase() === "3") {
    if (state.startedAt && !state.finished) {
      registerViolation("macos_screenshot");
    }
  }

  if (event.key === "Insert") {
    event.preventDefault();
  }
});

if (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) {
  const originalGetDisplayMedia = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getDisplayMedia = function() {
    if (state.startedAt && !state.finished) {
      registerViolation("screen_capture_attempt");
    }
    return Promise.reject(new DOMException("Captura de pantalla bloqueada durante la evaluación.", "NotAllowedError"));
  };
}

if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
  const originalGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = function() {
    if (state.startedAt && !state.finished) {
      registerViolation("media_capture_attempt");
    }
    return Promise.reject(new DOMException("Acceso a cámara/micrófono bloqueado durante la evaluación.", "NotAllowedError"));
  };
}

Object.defineProperty(window, 'onscreenchange', {
  set: function() {},
  get: function() { return null; }
});

if (document.documentElement.requestPointerLock) {
  const originalRequestPointerLock = document.documentElement.requestPointerLock;
  document.documentElement.requestPointerLock = function() {
    return Promise.reject(new Error("Pointer lock bloqueado."));
  };
}
