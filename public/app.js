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
  timerInterval: null
};

const startCard = document.getElementById("startCard");
const quizCard = document.getElementById("quizCard");
const resultCard = document.getElementById("resultCard");
const warningModal = document.getElementById("warningModal");

const studentNameInput = document.getElementById("studentName");
const startBtn = document.getElementById("startBtn");
const closeModalBtn = document.getElementById("closeModalBtn");
const nextBtn = document.getElementById("nextBtn");
const nextBtnLabel = document.getElementById("nextBtnLabel");
const restartBtn = document.getElementById("restartBtn");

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

  hide(startCard);
  hide(resultCard);
  show(quizCard);

  renderQuestion();
  requestFullscreen();
  updateTimer();
  state.timerInterval = setInterval(updateTimer, 1000);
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

startBtn.addEventListener("click", startQuiz);
nextBtn.addEventListener("click", nextQuestion);
restartBtn.addEventListener("click", restartQuiz);
closeModalBtn.addEventListener("click", () => hide(warningModal));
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
  const blocked = ["F12"];
  const ctrlBlocked = ["c", "v", "x", "u", "s", "p"];

  if (blocked.includes(event.key)) {
    event.preventDefault();
  }

  if (event.ctrlKey && ctrlBlocked.includes(event.key.toLowerCase())) {
    event.preventDefault();
  }
});
