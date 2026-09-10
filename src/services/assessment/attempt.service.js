"use strict";

const crypto = require("crypto");
const { buildAttemptItems } = require("./itemBuilder");
const { gradeAttempt } = require("./grading");
const { badRequest, forbidden, notFound, conflict } = require("../../lib/httpError");
const declaration = require("./declaration");
const watermark = require("./watermark");
const { makeCanary, pickCanaryQuestions } = require("./canary");

/**
 * Ciclo de vida de un intento.
 *
 * Toda la autoridad vive aqui, en el servidor:
 *
 *  - QUE preguntas y en que orden       -> se congela al iniciar (C1)
 *  - CUANTO tiempo queda                -> `deadline_at` en la base
 *  - QUE nota se obtiene                -> se recalcula desde la base (C2)
 *  - SI el intento sigue abierto        -> lo decide el servidor, no el cliente
 *
 * El cliente solo aporta: que opcion eligio y eventos de telemetria.
 */

/** Fechas de SQLite (UTC sin zona) -> Date. */
function parseSqlDate(value) {
  if (!value) return null;
  return new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
}

function toSqlDate(date) {
  return date.toISOString().replace("T", " ").slice(0, 19);
}

function createAttemptService({
  assessmentRepo,
  attemptRepo,
  questionRepo,
  enrollmentRepo,
  auditRepo,
  logger,
  db
}) {
  /* ---------------- Consultas de estado ---------------- */

  /**
   * Segundos que le quedan al intento.
   *
   * Con el intento CONGELADO el reloj se detiene: se mide contra el instante en
   * que se congelo, no contra ahora. Si no, el estudiante perderia tiempo de
   * examen mientras espera a que lo liberen —y si la deteccion se equivoco, eso
   * es una reclamacion de nota justificada.
   */
  function remainingSeconds(attempt) {
    const deadline = parseSqlDate(attempt.deadline_at);
    if (!deadline) return null;

    const frozenAt = parseSqlDate(attempt.frozen_at);
    const reference = frozenAt ? frozenAt.getTime() : Date.now();

    return Math.max(0, Math.floor((deadline.getTime() - reference) / 1000));
  }

  function isExpired(attempt) {
    // Un intento congelado no vence: su reloj esta detenido. Sin esta guarda,
    // esperar a que la docente libere podria agotarle el tiempo al estudiante.
    if (attempt.frozen_at) return false;

    const deadline = parseSqlDate(attempt.deadline_at);
    return Boolean(deadline && deadline.getTime() <= Date.now());
  }

  function assessmentIsOpen(assessment) {
    if (assessment.status !== "open") return false;
    const now = Date.now();
    const opens = parseSqlDate(assessment.opens_at);
    const closes = parseSqlDate(assessment.closes_at);
    if (opens && now < opens.getTime()) return false;
    if (closes && now > closes.getTime()) return false;
    return true;
  }

  /* ---------------- Inicio y reanudacion ---------------- */

  /**
   * Devuelve el intento en curso o crea uno nuevo.
   *
   * Es deliberadamente idempotente: si el estudiante recarga, cierra el
   * navegador o se le cae la conexion, vuelve al MISMO intento con el mismo
   * reloj y las mismas preguntas. Esa es la correccion del "reroll".
   */
  function startOrResume({
    assessmentId,
    student,
    ipHash,
    userAgent,
    deviceHash,
    sessionId,
    declarationHash = null,
    sebStatus = null
  }) {
    const assessment = assessmentRepo.findWithCourse(assessmentId);
    if (!assessment) throw notFound("Evaluacion no encontrada.");

    if (!enrollmentRepo.isEnrolledInCourse(student.id, assessment.course_id)) {
      throw notFound("Evaluacion no encontrada.");
    }

    const existing = attemptRepo.findOpenForStudent(assessmentId, student.id);

    if (existing) {
      // Aunque este vencido se devuelve: la ruta lo cerrara y mostrara el
      // resultado. Crear otro aqui regalaria un intento extra.
      if (isExpired(existing)) {
        return { attempt: finalizeAttempt(existing.id, "auto_submitted", "timeout"), resumed: true };
      }
      return { attempt: existing, resumed: true };
    }

    if (!assessmentIsOpen(assessment)) {
      throw forbidden("Esta evaluacion no esta abierta en este momento.");
    }

    /**
     * Puertas de entrada (Fase 2D). Se comprueban ANTES de crear el intento y
     * antes de consumir uno de los permitidos: si la evaluacion exige SEB y el
     * estudiante llega con Chrome, negarle la entrada y ademas gastarle el
     * intento seria castigarlo por una configuracion, no por su conducta.
     */
    if (assessment.require_seb && sebStatus !== "verified") {
      throw forbidden(
        sebStatus === "mismatch"
          ? "Tu Safe Exam Browser tiene otra configuracion. Pide a tu docente el archivo correcto."
          : "Esta evaluacion debe presentarse con Safe Exam Browser."
      );
    }

    if (assessment.require_declaration && !declaration.accepts(declarationHash)) {
      throw badRequest(
        "Debes leer y aceptar la declaracion de integridad para iniciar.",
        { code: "DECLARATION_REQUIRED" }
      );
    }

    const used = attemptRepo.countForStudent(assessmentId, student.id);
    if (used >= assessment.max_attempts) {
      throw conflict(
        assessment.max_attempts === 1
          ? "Ya presentaste esta evaluacion."
          : `Agotaste los ${assessment.max_attempts} intentos permitidos.`
      );
    }

    // Se numera a partir del MAXIMO usado, no del recuento: los anulados no
    // cuentan para el limite pero si ocupan su numero (H-058).
    const attemptNumber = attemptRepo.maxAttemptNumber(assessmentId, student.id) + 1;

    const seed = crypto.randomUUID();
    const { items, questionOrder, optionOrders } = buildAttemptItems({
      assessment,
      fixedQuestions: assessmentRepo.listQuestions(assessmentId),
      rules: assessmentRepo.listRules(assessmentId),
      questionRepo,
      seed
    });

    // Semilla propia de la marca, independiente de la de los items: si se
    // derivara de ella, conocer un enunciado permitiria fabricar la marca de
    // otro estudiante y atribuirle una filtracion que no hizo.
    const watermarkSeed = crypto.randomUUID();

    // El reloj lo fija el servidor. El cliente solo lo muestra.
    const durationMinutes = assessment.duration_minutes || 60;
    const deadline = new Date(Date.now() + durationMinutes * 60_000);

    const attempt = attemptRepo.createWithItems(
      {
        assessment_id: assessmentId,
        student_id: student.id,
        // Se numera a partir del MAXIMO usado, no del recuento: los anulados
        // no cuentan para el limite pero si ocupan su numero (H-058).
        attempt_number: attemptNumber,
        status: "in_progress",
        question_order: JSON.stringify(questionOrder),
        option_orders: JSON.stringify(optionOrders),
        deadline_at: toSqlDate(deadline),
        ip_hash: ipHash,
        user_agent: userAgent ? String(userAgent).slice(0, 300) : null,
        device_hash: deviceHash,
        session_id: sessionId,
        declaration_accepted_at: assessment.require_declaration ? toSqlDate(new Date()) : null,
        declaration_hash: assessment.require_declaration ? declarationHash : null,
        seb_status: assessment.require_seb ? sebStatus : null,
        watermark_seed: watermarkSeed
      },
      items
    );

    // Marca de agua y canarios se aplican DESPUES de crear el intento porque
    // ambos dependen de su identificador: la marca lo codifica, y el canario
    // reparte variantes por hash del intento.
    applyDeterrents({ attempt, assessment, items, watermarkSeed, seed });

    auditRepo.record({
      actorId: student.id,
      actorRole: "student",
      action: "attempt.started",
      entityType: "attempt",
      entityId: attempt.id,
      newValue: {
        assessmentId,
        items: items.length,
        attemptNumber,
        seb: assessment.require_seb ? sebStatus : null,
        declaration: assessment.require_declaration ? declaration.DECLARATION_HASH.slice(0, 12) : null
      },
      ipHash
    });

    return { attempt, resumed: false };
  }

  /**
   * Aplica marca de agua invisible y canarios a los items ya guardados.
   *
   * Ninguno de los dos impide hacer trampa: la marca vuelve ATRIBUIBLE una
   * filtracion, y el canario distingue "copio la clave ajena" de "respondio
   * rapido". Ver EVALUACION_ANTITRAMPAS.md §7.7.
   */
  function applyDeterrents({ attempt, assessment, items, watermarkSeed, seed }) {
    const marca = assessment.watermark_mode === "both";

    // La semilla es la de la EVALUACION, no la del intento: todos los
    // estudiantes deben compartir la misma pregunta canario, o no hay nada que
    // comparar entre ellos (H-033).
    const canaryQuestions = pickCanaryQuestions(
      items.map((i) => i.question_id),
      assessment.canary_count || 0,
      `evaluacion:${assessment.id}`
    );

    if (!marca && canaryQuestions.size === 0) return;

    const stored = attemptRepo.listItemsWithAnswers(attempt.id);

    const apply = db.transaction(() => {
      for (const item of stored) {
        if (marca) {
          attemptRepo.setItemStem(item.id, watermark.embed(item.stem, attempt.id, watermarkSeed));
        }

        if (canaryQuestions.has(item.question_id)) {
          const canary = makeCanary(item, { attemptId: attempt.id, seed });
          // makeCanary devuelve null si el item no admite variantes (numerico):
          // forzarlo produciria una pregunta sin respuesta posible.
          if (canary) attemptRepo.setItemCanary(item.id, canary.canary_variant);
        }
      }
    });

    apply();
  }

  /* ---------------- Entrega de items ---------------- */

  /**
   * Devuelve el item que toca, SIN la respuesta correcta.
   *
   * Con `one_item_at_a_time`, el estudiante recibe una pregunta a la vez y el
   * examen completo nunca existe en el navegador: no se puede volcar de una
   * sola vez a una herramienta externa.
   */
  function getCurrentItem(attempt, assessment) {
    const total = attemptRepo.countItems(attempt.id);
    const answered = attemptRepo.answeredPositions(attempt.id);
    const answeredSet = new Set(answered);

    let position;
    if (assessment.allow_back) {
      position = 0;
      while (position < total && answeredSet.has(position)) position += 1;
      if (position >= total) position = total - 1;
    } else {
      position = answered.length;
    }

    if (position >= total) {
      return { item: null, position: total, total, answeredCount: answered.length };
    }

    const item = attemptRepo.findItemAt(attempt.id, position);
    if (!item) return { item: null, position, total, answeredCount: answered.length };

    // El instante de entrega es la base de la medicion de latencia (§7.4).
    attemptRepo.markServed(item.id);

    const question = attemptRepo.findItemWithType(attempt.id, item.question_id);

    return {
      item: {
        questionId: item.question_id,
        position: item.position,
        stem: item.stem,
        type: question ? question.type : "multiple_choice",
        points: item.points,
        // Solo clave y etiqueta. `correct_key` se queda en el servidor.
        options: item.options_json ? JSON.parse(item.options_json) : null
      },
      position,
      total,
      answeredCount: answered.length
    };
  }

  /** Vista completa del intento para el cliente. Nunca incluye respuestas. */
  function describeAttempt(attempt, assessment) {
    const current = getCurrentItem(attempt, assessment);

    // El nombre para la marca visible se lee de la base, no de la sesion: el
    // valor que se superpone en pantalla debe ser el del dueno del intento.
    const withStudent =
      assessment.watermark_mode === "none"
        ? attempt
        : attemptRepo.findByIdWithStudent(attempt.id) || attempt;

    return {
      id: attempt.id,
      status: attempt.status,
      startedAt: attempt.started_at,
      remainingSeconds: remainingSeconds(attempt),
      serverTime: new Date().toISOString(),
      violations: attempt.violations,
      maxViolations: assessment.max_violations,
      assessment: {
        id: assessment.id,
        title: assessment.title,
        instructions: assessment.instructions,
        oneItemAtATime: assessment.one_item_at_a_time,
        allowBack: assessment.allow_back,
        showFeedback: assessment.show_feedback,
        watermarkMode: assessment.watermark_mode
      },
      // Marca de agua VISIBLE: se superpone en pantalla para que una foto lleve
      // encima quien la tomo. No impide la captura —eso lo hace el sistema
      // operativo, no el navegador— pero le quita el anonimato.
      //
      // Se arma en el servidor a proposito: si el cliente compusiera el texto,
      // bastaria con editarlo en el navegador para fotografiar sin firma.
      watermark:
        assessment.watermark_mode === "none"
          ? null
          : {
              label: [withStudent.student_name, withStudent.student_email]
                .filter(Boolean)
                .join(" · "),
              attemptId: attempt.id
            },
      progress: {
        position: current.position,
        total: current.total,
        answered: current.answeredCount
      },
      item: current.item
    };
  }

  /* ---------------- Registro de respuestas ---------------- */

  function saveAnswer({ attempt, assessment, questionId, answerKey, numericAnswer }) {
    if (attempt.status !== "in_progress") {
      throw conflict("Este intento ya fue enviado.");
    }

    if (isExpired(attempt)) {
      // El envio tardio no se acepta: se cierra con lo que haya.
      const finalized = finalizeAttempt(attempt.id, "auto_submitted", "timeout");
      throw conflict("Se acabo el tiempo. El intento se cerro automaticamente.", {
        attemptId: finalized.id
      });
    }

    const item = attemptRepo.findItemWithType(attempt.id, questionId);
    if (!item) throw badRequest("Esa pregunta no pertenece a este intento.");

    if (!assessment.allow_back) {
      const answered = new Set(attemptRepo.answeredPositions(attempt.id));
      if (answered.has(item.position)) {
        throw conflict("Esta evaluacion no permite cambiar una respuesta ya enviada.");
      }
    }

    // La clave debe ser una de las opciones servidas: descarta valores inventados.
    if (item.options_json) {
      const validKeys = JSON.parse(item.options_json).map((o) => o.key);
      if (answerKey !== null && answerKey !== undefined && !validKeys.includes(String(answerKey))) {
        throw badRequest("La opcion elegida no es valida para esta pregunta.");
      }
    }

    const servedAt = parseSqlDate(item.served_at);
    const latencyMs = servedAt ? Math.max(0, Date.now() - servedAt.getTime()) : null;

    attemptRepo.saveAnswer({
      attemptId: attempt.id,
      questionId,
      optionId: item.options_json && answerKey ? Number(answerKey) || null : null,
      answerKey: answerKey === undefined ? null : answerKey,
      numericAnswer: numericAnswer === undefined ? null : numericAnswer,
      latencyMs
    });

    if (item.is_canary) {
      checkCanary({ attempt, assessment, item, answerKey });
    }

    return attemptRepo.findById(attempt.id);
  }

  /**
   * Comprueba si la respuesta a un canario reproduce la variante de otro.
   *
   * Se registra el hallazgo pero NO se marca el intento ni se resta nota. Una
   * coincidencia aislada tiene una probabilidad nada despreciable de ocurrir
   * por azar —1/4 con cuatro opciones—, y actuar sobre ella seria acusar a
   * quien simplemente eligio mal. Lo que vale es el patron: el mismo par
   * coincidiendo en varias evaluaciones.
   *
   * El fallo se traga a proposito: un error detectando una senal secundaria no
   * puede tumbar la respuesta de un estudiante en mitad del examen.
   */
  function checkCanary({ attempt, assessment, item, answerKey }) {
    try {
      const chosen = answerKey === null || answerKey === undefined ? null : String(answerKey);
      if (!chosen || chosen === item.canary_variant) return;

      const options = item.options_json ? JSON.parse(item.options_json) : [];
      if (options.length < 2) return;

      const peers = attemptRepo.listCanaryPeers(item.question_id, assessment.id, attempt.id);
      const match = peers.find((p) => p.canary_variant === chosen) || null;

      attemptRepo.recordCanaryHit({
        attemptId: attempt.id,
        questionId: item.question_id,
        chosenKey: chosen,
        ownVariant: item.canary_variant,
        matchedAttemptId: match ? match.id : null,
        matchedStudentId: match ? match.student_id : null,
        chance: 1 / options.length
      });

      if (match) {
        auditRepo.record({
          actorId: attempt.student_id,
          actorRole: "student",
          action: "canary.match",
          entityType: "attempt",
          entityId: attempt.id,
          newValue: { questionId: item.question_id, matchedAttemptId: match.id, chance: 1 / options.length }
        });
      }
    } catch (error) {
      logger.warn({ err: error, attemptId: attempt.id }, "No se pudo evaluar el canario");
    }
  }

  /**
   * Retroalimentacion inmediata de un item recien respondido.
   *
   * Devuelve null salvo que la evaluacion tenga `show_feedback = 'immediate'`.
   * Esa comprobacion vive AQUI, en el servidor: el cliente no puede pedir que
   * se la manden. Con cualquier otro ajuste la clave correcta sigue sin salir,
   * que es la garantia del hallazgo C1.
   */
  function buildImmediateFeedback({ attempt, assessment, questionId }) {
    if (assessment.show_feedback !== "immediate") return null;

    const item = attemptRepo.findItemWithType(attempt.id, questionId);
    if (!item) return null;

    const answer = attemptRepo
      .listAnswers(attempt.id)
      .find((a) => a.question_id === questionId);
    if (!answer) return null;

    const isCorrect =
      item.options_json
        ? String(answer.answer_key) === String(item.correct_key)
        : (() => {
            const [expected, tolerance] = String(item.correct_key).split("|");
            return Math.abs(Number(answer.numeric_answer) - Number(expected)) <= Number(tolerance || 0);
          })();

    return {
      isCorrect,
      correctKey: item.correct_key,
      explanation: item.explanation || null
    };
  }

  /* ---------------- Envio y calificacion ---------------- */

  /**
   * Cierra y califica el intento.
   *
   * No recibe ningun dato del cliente: relee los items y las respuestas desde
   * la base. Es la razon por la que un `fetch` manipulado no puede cambiar la
   * nota (hallazgo C2).
   */
  const finalizeAttempt = db.transaction((attemptId, status, reason = "normal") => {
    const attempt = attemptRepo.findById(attemptId);
    if (!attempt) throw notFound("Intento no encontrado.");

    if (attempt.status !== "in_progress") return attempt;

    const assessment = assessmentRepo.findWithCourse(attempt.assessment_id);
    const items = attemptRepo.listItemsWithAnswers(attempt.id);
    const answers = attemptRepo.listAnswers(attempt.id);

    const typeByQuestion = new Map();
    for (const item of items) {
      const withType = attemptRepo.findItemWithType(attempt.id, item.question_id);
      typeByQuestion.set(item.question_id, withType ? withType.type : "multiple_choice");
    }

    const result = gradeAttempt({
      items,
      answers,
      typeByQuestion,
      scaleMax: assessment ? assessment.grade_scale_max : 5
    });

    for (const entry of result.detail) {
      if (entry.answered) {
        attemptRepo.scoreAnswer(attempt.id, entry.questionId, entry.isCorrect, entry.points);
      }
    }

    // Si la evaluacion exige sustentacion, la nota queda provisional.
    const finalStatus =
      assessment && assessment.requires_defense && status !== "voided" ? "provisional" : status;

    const finalized = attemptRepo.finalize({
      id: attempt.id,
      status: finalStatus,
      rawScore: result.rawScore,
      maxScore: result.maxScore,
      answerGrade: result.answerGrade
    });

    auditRepo.record({
      actorId: attempt.student_id,
      actorRole: "student",
      action: "attempt.submitted",
      entityType: "attempt",
      entityId: attempt.id,
      newValue: {
        reason,
        status: finalStatus,
        rawScore: result.rawScore,
        maxScore: result.maxScore,
        answerGrade: result.answerGrade,
        correct: result.correctCount,
        total: result.totalItems
      },
      ipHash: attempt.ip_hash
    });

    return finalized;
  });

  /**
   * Resultado que ve el estudiante, respetando `show_feedback`.
   * Con `after_close` no se revela nada hasta que la docente cierre la
   * evaluacion para todo el grupo (hallazgo §4.2).
   */
  function buildResult(attempt, assessment) {
    // 'after_close' ahora requiere que el docente haya publicado explicitamente
    // (results_published_at != null), no solo que haya cerrado la evaluacion.
    const resultsPublished = Boolean(assessment.results_published_at);

    const canSeeGrade =
      assessment.show_feedback !== "never" &&
      (assessment.show_feedback !== "after_close" || resultsPublished);

    const canSeeDetail =
      assessment.show_feedback === "immediate" ||
      (assessment.show_feedback === "after_close" && resultsPublished);

    const base = {
      attemptId: attempt.id,
      status: attempt.status,
      submittedAt: attempt.submitted_at,
      violations: attempt.violations,
      pendingDefense: attempt.status === "provisional",
      gradeAvailable: canSeeGrade && attempt.status !== "provisional"
    };

    if (!base.gradeAvailable) {
      return {
        ...base,
        message:
          attempt.status === "provisional"
            ? "Respuesta registrada. Tu nota queda pendiente de la sustentacion en clase."
            : "Respuesta registrada. Tu docente publicara los resultados."
      };
    }

    const elapsedSeconds = attempt.started_at && attempt.submitted_at
      ? Math.round((new Date(attempt.submitted_at) - new Date(attempt.started_at)) / 1000)
      : null;

    const result = {
      ...base,
      grade: attempt.answer_grade,
      scaleMax: assessment.grade_scale_max,
      rawScore: attempt.raw_score,
      maxScore: attempt.max_score,
      elapsedSeconds
    };

    if (canSeeDetail) {
      /**
       * Los canarios NO aparecen en la revision del estudiante (H-036).
       *
       * Si aparecieran, el estudiante veria una pregunta marcada como fallada
       * junto a una nota perfecta —porque el canario no puntua— y bastaria
       * compararla con la de un companero para descubrir que a cada uno le
       * dieron una "correcta" distinta. El canario se delataria en la primera
       * revision de notas.
       *
       * Se paga un precio y conviene saberlo: quien cuente las preguntas vera
       * una menos de las que respondio.
       */
      const items = attemptRepo
        .listItemsWithAnswers(attempt.id)
        .filter((item) => !item.is_canary);
      const answers = new Map(attemptRepo.listAnswers(attempt.id).map((a) => [a.question_id, a]));

      result.detail = items.map((item) => {
        const answer = answers.get(item.question_id);
        const withType = attemptRepo.findItemWithType(attempt.id, item.question_id);
        const options = item.options_json ? JSON.parse(item.options_json) : null;

        return {
          position: item.position,
          stem: item.stem,
          isCorrect: answer ? Boolean(answer.is_correct) : false,
          yourAnswer: answer
            ? options
              ? (options.find((o) => o.key === String(answer.answer_key)) || {}).label || null
              : answer.numeric_answer
            : null,
          correctAnswer: options
            ? (options.find((o) => o.key === String(item.correct_key)) || {}).label || null
            : String(item.correct_key).split("|")[0],
          explanation: withType ? withType.explanation : null,
          topic: withType ? withType.topic : null
        };
      });
    }

    return result;
  }

  /* ---------------- Telemetria ---------------- */

  /**
   * Procesa un latido.
   *
   * La senal fuerte no es el evento reportado, es la AUSENCIA de latidos: si el
   * estudiante desactiva JavaScript para evadir la telemetria, deja de llegar y
   * el intento queda marcado. Invertir la logica —de "reportar infracciones" a
   * "demostrar presencia"— es lo que la hace resistente a manipulacion.
   */
  function processHeartbeat({ attempt, assessment, seq, clientTime, events = [], sessionId }) {
    if (attempt.status !== "in_progress") {
      return { ok: false, status: attempt.status };
    }

    /**
     * Congelacion por pantalla dividida.
     *
     * Se resuelve ANTES que las vidas y por separado: congelar no descuenta una
     * vida. Son dos decisiones distintas —detener el examen y penalizarlo— y la
     * segunda la toma la docente viendo la evidencia, no el sistema solo.
     */
    const freezeEvent = events.find((e) => e.type === "split_screen_freeze");
    if (freezeEvent && !attempt.frozen_at) {
      for (const event of events) attemptRepo.addEvent(attempt.id, event);

      attemptRepo.freeze(
        attempt.id,
        "Pantalla dividida o ventana redimensionada durante el examen",
        freezeEvent.evidence || null
      );

      auditRepo.record({
        actorId: attempt.student_id,
        actorRole: "student",
        action: "attempt.frozen",
        entityType: "attempt",
        entityId: attempt.id,
        newValue: { evidence: freezeEvent.evidence || null },
        ipHash: attempt.ip_hash
      });

      logger.warn({ attemptId: attempt.id }, "Intento congelado por pantalla dividida");

      const frozen = attemptRepo.findById(attempt.id);
      return {
        ok: true,
        frozen: true,
        frozenReason:
          "Detectamos que la ventana cambio de tamano o se dividio la pantalla. " +
          "Tu examen esta en pausa y el reloj esta detenido. Avisa a tu docente para continuar.",
        remainingSeconds: remainingSeconds(frozen),
        livesRemaining: Math.max(0, assessment.max_violations - frozen.violations),
        maxLives: assessment.max_violations
      };
    }

    // Mientras siga congelado, el latido solo sirve para saber si ya lo liberaron.
    if (attempt.frozen_at) {
      return {
        ok: true,
        frozen: true,
        frozenReason:
          "Tu examen sigue en pausa. El reloj esta detenido hasta que tu docente lo reactive.",
        remainingSeconds: remainingSeconds(attempt),
        livesRemaining: Math.max(0, assessment.max_violations - attempt.violations),
        maxLives: assessment.max_violations
      };
    }

    const reasons = [];

    if (Number.isInteger(seq) && seq < attempt.heartbeat_seq) {
      reasons.push("secuencia_retrocedida");
    }

    if (clientTime) {
      const drift = Math.abs(Date.now() - new Date(clientTime).getTime());
      if (Number.isFinite(drift) && drift > 30_000) {
        reasons.push(`reloj_desviado_${Math.round(drift / 1000)}s`);
      }
    }

    if (sessionId && attempt.session_id && sessionId !== attempt.session_id) {
      reasons.push("sesion_distinta");
    }

    // Deduplicacion: un solo cambio de pestana dispara blur y visibilitychange
    // casi a la vez. Se cuenta como maximo UNA infraccion por lote de heartbeat,
    // independientemente de cuantos eventos de perdida de foco lleguen (C §4.3).
    let newViolations = 0;
    let focusSeconds = 0;
    let hasFocusLossInBatch = false;
    let violationReason = null;

    const FOCUS_LOSS_TYPES = ["window_blur", "visibility_hidden", "fullscreen_exit", "screen_share_started", "screen_share_active"];
    const REASON_LABELS = {
      window_blur: "Cambiaste de ventana",
      visibility_hidden: "Cambiaste de pestaña",
      fullscreen_exit: "Saliste del modo pantalla completa",
      screen_share_started: "Iniciaste compartir pantalla",
      screen_share_active: "Sigues compartiendo pantalla"
    };

    for (const event of events) {
      const isFocusLoss = FOCUS_LOSS_TYPES.includes(event.type);

      attemptRepo.addEvent(attempt.id, event);

      if (isFocusLoss) {
        if (!hasFocusLossInBatch) {
          hasFocusLossInBatch = true;
          newViolations = 1;
          violationReason = REASON_LABELS[event.type] || "Saliste de la evaluación";
        }
        focusSeconds += Math.round((event.durationMs || 0) / 1000);
      }
    }

    if (newViolations || focusSeconds) {
      attemptRepo.addViolations(attempt.id, newViolations, focusSeconds);
    }

    attemptRepo.recordHeartbeat(attempt.id, Number.isInteger(seq) ? seq : attempt.heartbeat_seq + 1);

    const updated = attemptRepo.findById(attempt.id);

    const maxLives = assessment.max_violations;
    const livesRemaining = Math.max(0, maxLives - updated.violations);
    const gameOver = livesRemaining === 0;

    if (gameOver) {
      reasons.push(`vidas_agotadas_${updated.violations}`);
    }

    if (reasons.length) {
      attemptRepo.flag(attempt.id, reasons);
      logger.warn({ attemptId: attempt.id, reasons }, "Intento marcado por telemetria");
    }

    /**
     * Cierre por agotar las vidas.
     *
     * La docente lo pidio explicitamente y es defendible AHORA porque la
     * deteccion quedo limpia: se deduplican los eventos correlacionados y se
     * retiraron los detectores que producian falsos positivos (el del
     * acelerometro marcaba infraccion por sostener el telefono derecho).
     * Con el sistema anterior, cerrar el examen automaticamente habria
     * castigado a estudiantes honestos.
     *
     * Se cierra con lo respondido hasta el momento: no se descarta el trabajo.
     */
    if (gameOver) {
      const closed = finalizeAttempt(attempt.id, "auto_submitted", "violations");

      auditRepo.record({
        actorId: attempt.student_id,
        actorRole: "student",
        action: "attempt.game_over",
        entityType: "attempt",
        entityId: attempt.id,
        newValue: { violations: updated.violations, maxLives, reasons },
        ipHash: attempt.ip_hash
      });

      return {
        ok: true,
        gameOver: true,
        livesRemaining: 0,
        maxLives,
        violations: updated.violations,
        flagged: true,
        status: closed.status
      };
    }

    // Aviso en cada vida perdida, no solo al final: el estudiante debe poder
    // corregir el comportamiento antes de quedarse sin intento.
    const lostNow = newViolations > 0;

    return {
      ok: true,
      gameOver: false,
      frozen: false,
      remainingSeconds: remainingSeconds(updated),
      violations: updated.violations,
      livesRemaining,
      maxLives,
      lifeLost: lostNow,
      violationReason: lostNow ? violationReason : null,
      flagged: Boolean(updated.flagged) || reasons.length > 0,
      warning: lostNow
        ? `Saliste de la evaluacion. Te quedan ${livesRemaining} vida(s).`
        : null
    };
  }

  /**
   * Libera un intento congelado y le devuelve el tiempo detenido.
   *
   * Liberar y penalizar son acciones separadas: esto solo reanuda el examen. Si
   * la docente decide ademas descontar una vida, lo hace aparte y queda como
   * decision suya, no como efecto automatico de una deteccion.
   */
  function unfreezeAttempt(attemptId, { actorId = null, actorRole = "teacher" } = {}) {
    const before = attemptRepo.findById(attemptId);
    if (!before) throw notFound("Intento no encontrado.");
    if (!before.frozen_at) throw conflict("Este intento no esta congelado.");

    attemptRepo.unfreeze(attemptId);
    const after = attemptRepo.findById(attemptId);

    auditRepo.record({
      actorId,
      actorRole,
      action: "attempt.unfrozen",
      entityType: "attempt",
      entityId: attemptId,
      oldValue: { frozenAt: before.frozen_at, deadlineAt: before.deadline_at },
      newValue: { deadlineAt: after.deadline_at, frozenSeconds: after.frozen_seconds }
    });

    return after;
  }

  /**
   * Reanuda los intentos que llevan demasiado tiempo congelados.
   *
   * La docente puede no estar mirando el monitor —esta atendiendo el salon— y un
   * estudiante congelado hasta el final del examen pierde la nota por un
   * problema de logistica, no por su conducta. El intento se reanuda solo, con
   * el incidente registrado para que ella lo revise despues.
   */
  function releaseStaleFrozen(minutes = 10) {
    const ids = attemptRepo.listFrozenLongerThan(minutes);
    for (const id of ids) {
      try {
        unfreezeAttempt(id, { actorId: null, actorRole: "system" });
        logger.warn({ attemptId: id, minutes }, "Intento reanudado por plazo de seguridad");
      } catch (error) {
        logger.error({ attemptId: id, err: error.message }, "No se pudo reanudar el intento");
      }
    }
    return ids.length;
  }

  /** Cierra todos los intentos en curso de una evaluacion (cuando el docente la cierra). */
  function closeOpenAttemptsForAssessment(assessmentId) {
    const ids = attemptRepo.listInProgressForAssessment(assessmentId);
    for (const id of ids) {
      try {
        finalizeAttempt(id, "auto_submitted", "assessment_closed");
      } catch (error) {
        logger.error({ attemptId: id, err: error }, "No se pudo autocerrar el intento al cerrar evaluacion");
      }
    }
    return ids.length;
  }

  /** Cierra los intentos cuyo plazo vencio sin que el cliente enviara nada. */
  function closeExpiredAttempts() {
    const ids = attemptRepo.listExpired();
    for (const id of ids) {
      try {
        finalizeAttempt(id, "auto_submitted", "timeout");
      } catch (error) {
        logger.error({ attemptId: id, err: error }, "No se pudo autocerrar el intento");
      }
    }
    return ids.length;
  }

  return {
    startOrResume,
    describeAttempt,
    buildImmediateFeedback,
    getCurrentItem,
    saveAnswer,
    finalizeAttempt,
    buildResult,
    processHeartbeat,
    unfreezeAttempt,
    releaseStaleFrozen,
    closeExpiredAttempts,
    closeOpenAttemptsForAssessment,
    remainingSeconds,
    isExpired,
    assessmentIsOpen
  };
}

module.exports = { createAttemptService, parseSqlDate, toSqlDate };
