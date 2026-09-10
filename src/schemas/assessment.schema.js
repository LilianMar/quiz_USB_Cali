"use strict";

const { z } = require("zod");

const QUESTION_TYPES = ["multiple_choice", "true_false", "numeric", "parametric"];
const DIFFICULTIES = ["facil", "medio", "dificil"];

/* ---------------- Bancos ---------------- */

const bankSchema = z.object({
  name: z.string().trim().min(3, "El nombre del banco es obligatorio.").max(120),
  description: z.string().trim().max(1000).optional().or(z.literal(""))
});

/* ---------------- Preguntas ---------------- */

const optionSchema = z.object({
  label: z.string().trim().min(1, "Cada opcion necesita texto.").max(500),
  isCorrect: z.boolean().default(false)
});

const questionSchema = z
  .object({
    type: z.enum(QUESTION_TYPES).default("multiple_choice"),
    difficulty: z.enum(DIFFICULTIES).default("medio"),
    topic: z.string().trim().max(120).optional().or(z.literal("")),
    learningGoal: z.string().trim().max(500).optional().or(z.literal("")),
    // Las paramétricas no llevan enunciado propio: lo produce el generador.
    stem: z.string().trim().max(2000).optional().or(z.literal("")),
    generatorKey: z.string().trim().max(60).optional().or(z.literal("")),
    explanation: z.string().trim().max(2000).optional().or(z.literal("")),
    points: z.coerce.number().positive().max(100).default(1),
    correctNumeric: z.coerce.number().optional().nullable(),
    numericTolerance: z.coerce.number().min(0).max(1000).default(0),
    options: z.array(optionSchema).max(10).default([])
  })
  .superRefine((data, ctx) => {
    // Una paramétrica solo necesita su generador: enunciado, opciones y
    // respuesta se producen al materializar el intento.
    if (data.type === "parametric") {
      if (!data.generatorKey) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["generatorKey"],
          message: "Elige un generador para la pregunta paramétrica."
        });
      }
      return;
    }

    if (!data.stem || data.stem.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stem"],
        message: "El enunciado es obligatorio."
      });
      return;
    }

    if (data.type === "numeric") {
      if (data.correctNumeric === null || data.correctNumeric === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["correctNumeric"],
          message: "Una pregunta numerica necesita su respuesta."
        });
      }
      return;
    }

    if (data.options.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options"],
        message: "Se necesitan al menos dos opciones."
      });
      return;
    }

    const correct = data.options.filter((o) => o.isCorrect).length;
    if (correct !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["options"],
        message:
          correct === 0
            ? "Marca cual es la opcion correcta."
            : "Solo puede haber una opcion correcta."
      });
    }
  });

/** Importacion masiva con el formato de seeds/banco-trigonometria.json. */
const importQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().trim().min(5).max(2000),
        options: z.array(z.string().trim().min(1).max(500)).min(2).max(10),
        answerIndex: z.coerce.number().int().min(0),
        explanation: z.string().trim().max(2000).optional().or(z.literal("")),
        difficulty: z.enum(DIFFICULTIES).optional().catch("medio"),
        topic: z.string().trim().max(120).optional()
      })
    )
    .min(1, "No hay preguntas que importar.")
    .max(500)
});

/* ---------------- Evaluaciones ---------------- */

const assessmentFields = z.object({
  title: z.string().trim().min(3, "El titulo es obligatorio.").max(200),
  instructions: z.string().trim().max(4000).optional().or(z.literal("")),
  courseGroupId: z.coerce.number().int().positive().nullable().optional(),
  /**
   * 'manual' e 'hybrid' habilitan el Modulo 3 (Fase 3):
   *   manual  examen en papel; la nota es la de la rubrica
   *   hybrid  respuesta en linea + procedimiento a mano, ponderados
   */
  kind: z.enum(["quiz", "diagnostic", "manual", "hybrid"]).default("quiz"),

  /* Calificacion manual e hibrida (Fase 3) */
  rubricId: z.coerce.number().int().positive().nullable().optional(),
  answerWeight: z.coerce.number().min(0).max(1).default(0.2),
  procedureWeight: z.coerce.number().min(0).max(1).default(0.8),
  missingProcedurePolicy: z
    .enum(["zero_procedure", "hold", "void_attempt"])
    .default("zero_procedure"),

  durationMinutes: z.coerce.number().int().min(1).max(600).nullable().optional(),
  opensAt: z.string().trim().max(40).nullable().optional().or(z.literal("")),
  closesAt: z.string().trim().max(40).nullable().optional().or(z.literal("")),
  maxAttempts: z.coerce.number().int().min(1).max(10).default(1),

  shuffleQuestions: z.boolean().default(true),
  shuffleOptions: z.boolean().default(true),
  oneItemAtATime: z.boolean().default(true),
  allowBack: z.boolean().default(false),

  showFeedback: z.enum(["never", "immediate", "after_submit", "after_close"]).default("after_close"),
  maxViolations: z.coerce.number().int().min(1).max(50).default(5),

  requireSeb: z.boolean().default(false),

  /* Entorno y disuasion (Fase 2D) */
  requireDeclaration: z.boolean().default(true),
  watermarkMode: z.enum(["none", "visible", "both"]).default("visible"),
  // Mas de 2 canarios desperdicia preguntas: cada uno ocupa un espacio del
  // examen y no mide nada del estudiante.
  canaryCount: z.coerce.number().int().min(0).max(2).default(0),

  requiresDefense: z.boolean().default(false),
  defensePolicy: z.enum(["confirm", "weighted"]).default("confirm"),
  defenseSamplePct: z.coerce.number().int().min(0).max(100).default(25),

  weightInCourse: z.coerce.number().min(0).max(100).default(0)
});

const assessmentSchema = assessmentFields;

const assessmentContentSchema = z.object({
  questions: z
    .array(
      z.object({
        questionId: z.coerce.number().int().positive(),
        points: z.coerce.number().positive().max(100).nullable().optional()
      })
    )
    .max(200)
    .default([]),
  rules: z
    .array(
      z.object({
        bankId: z.coerce.number().int().positive(),
        difficulty: z.enum(DIFFICULTIES).nullable().optional(),
        topic: z.string().trim().max(120).nullable().optional(),
        count: z.coerce.number().int().min(1).max(100)
      })
    )
    // Antes 20: armar una regla por tema x dificultad (p. ej. "todos los
    // temas, 2 dificiles + 2 medias + 1 facil cada uno") pasa ese tope con
    // apenas 7 temas. 200 sigue acotado, solo deja de ser el cuello de
    // botella de ese flujo.
    .max(200)
    .default([])
});

const statusSchema = z.object({
  status: z.enum(["draft", "scheduled", "open", "closed", "archived"])
});

/* ---------------- Intentos ---------------- */

const answerSchema = z
  .object({
    questionId: z.coerce.number().int().positive(),
    answerKey: z.string().trim().max(40).nullable().optional(),
    numericAnswer: z.coerce.number().nullable().optional()
  })
  .refine(
    (d) =>
      (d.answerKey !== null && d.answerKey !== undefined && d.answerKey !== "") ||
      (d.numericAnswer !== null && d.numericAnswer !== undefined),
    { message: "Debes elegir o escribir una respuesta." }
  );

const heartbeatSchema = z.object({
  seq: z.coerce.number().int().min(0).max(1_000_000),
  clientTime: z.string().trim().max(40).optional(),
  deviceHash: z.string().trim().max(64).optional(),
  events: z
    .array(
      z.object({
        type: z.string().trim().max(40),
        occurredAt: z.string().trim().max(40).optional(),
        elapsedSeconds: z.coerce.number().int().min(0).max(86400).default(0),
        durationMs: z.coerce.number().int().min(0).max(86_400_000).optional(),

        /**
         * Contexto de la deteccion geometrica: dimensiones antes y despues,
         * cuanto se sostuvo, y en que pregunta estaba. Es lo que la docente
         * mira para decidir si congelar fue correcto.
         *
         * `passthrough` no: se acotan los campos a proposito. El cliente no
         * decide que se guarda de el, y sin la lista el evento seria un hueco
         * por donde meter cualquier cosa en la base.
         */
        evidence: z
          .object({
            ratio: z.coerce.number().min(0).max(10).optional(),
            width: z.coerce.number().int().min(0).max(20000).optional(),
            height: z.coerce.number().int().min(0).max(20000).optional(),
            baselineWidth: z.coerce.number().int().min(0).max(20000).nullable().optional(),
            baselineHeight: z.coerce.number().int().min(0).max(20000).nullable().optional(),
            screenWidth: z.coerce.number().int().min(0).max(20000).optional(),
            screenHeight: z.coerce.number().int().min(0).max(20000).optional(),
            visualHeight: z.coerce.number().int().min(0).max(20000).nullable().optional(),
            sustainedMs: z.coerce.number().int().min(0).max(86_400_000).optional(),
            shrunkForMs: z.coerce.number().int().min(0).max(86_400_000).optional(),
            questionPosition: z.coerce.number().int().min(0).max(1000).nullable().optional(),
            occurredAt: z.string().trim().max(40).optional()
          })
          .optional()
      })
    )
    .max(50)
    .default([])
});

module.exports = {
  QUESTION_TYPES,
  DIFFICULTIES,
  bankSchema,
  questionSchema,
  importQuestionsSchema,
  assessmentSchema,
  assessmentContentSchema,
  statusSchema,
  answerSchema,
  heartbeatSchema
};
