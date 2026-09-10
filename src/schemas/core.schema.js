"use strict";

const { z } = require("zod");
const { PASSWORD } = require("../config/constants");

/* ---------------- Primitivas ---------------- */

const email = z
  .string()
  .trim()
  .min(5, "El correo es obligatorio.")
  .max(150, "El correo es demasiado largo.")
  .email("El correo no tiene un formato valido.")
  .transform((value) => value.toLowerCase());

const password = z
  .string()
  .min(1, "La contrasena es obligatoria.")
  .max(PASSWORD.maxLength, `La contrasena no puede superar ${PASSWORD.maxLength} caracteres.`);

const personName = z
  .string()
  .trim()
  .min(3, "El nombre debe tener al menos 3 caracteres.")
  .max(120, "El nombre no puede superar 120 caracteres.")
  .transform((value) => value.replace(/\s+/g, " "));

const enrollCode = z
  .string()
  .trim()
  .min(4, "El codigo de matricula es obligatorio.")
  .max(16)
  .transform((value) => value.toUpperCase().replace(/\s+/g, ""));

const idParam = (key = "id") =>
  z.object({ [key]: z.coerce.number().int().positive("Identificador invalido.") });

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha debe tener el formato AAAA-MM-DD.");

/* ---------------- Autenticacion ---------------- */

const loginSchema = z.object({ email, password });

const registerSchema = z.object({
  email,
  password,
  fullName: personName,
  documentId: z.string().trim().max(30).optional().or(z.literal("")),
  enrollCode
});

const changePasswordSchema = z.object({
  currentPassword: password,
  newPassword: password
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(10).max(200),
  newPassword: password
});

/**
 * Solicitud autonoma de restablecimiento. Solo el correo: cualquier otro dato
 * que se pidiera aqui seria un dato mas que filtrar sin ganar nada.
 */
const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(160)
});

const joinSchema = z.object({ enrollCode });

/* ---------------- Periodos ---------------- */

const termSchema = z
  .object({
    code: z.string().trim().min(2).max(20),
    name: z.string().trim().min(3).max(80),
    startsOn: isoDate,
    endsOn: isoDate,
    isActive: z.boolean().default(true)
  })
  .refine((data) => data.endsOn > data.startsOn, {
    message: "La fecha de fin debe ser posterior a la de inicio.",
    path: ["endsOn"]
  });

/* ---------------- Materias ---------------- */

const courseFields = z.object({
  termId: z.coerce.number().int().positive(),
  code: z.string().trim().min(2, "El codigo es obligatorio.").max(20),
  name: z.string().trim().min(3, "El nombre es obligatorio.").max(120),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  gradeScaleMin: z.coerce.number().min(0).max(100).default(0),
  gradeScaleMax: z.coerce.number().min(1).max(100).default(5),
  passingGrade: z.coerce.number().min(0).max(100).default(3)
});

/**
 * Las reglas de la escala se aplican por igual al crear y al actualizar.
 * Se definen sobre el objeto base y se reutilizan: encadenar .refine() sobre un
 * esquema ya refinado impide despues usar .omit(), porque deja de ser ZodObject.
 */
const withScaleRules = (schema) =>
  schema
    .refine((d) => d.gradeScaleMax > d.gradeScaleMin, {
      message: "La nota maxima debe ser mayor que la minima.",
      path: ["gradeScaleMax"]
    })
    .refine((d) => d.passingGrade >= d.gradeScaleMin && d.passingGrade <= d.gradeScaleMax, {
      message: "La nota de aprobacion debe estar dentro de la escala.",
      path: ["passingGrade"]
    });

const courseSchema = withScaleRules(courseFields);
const courseUpdateSchema = withScaleRules(courseFields.omit({ termId: true }));

/* ---------------- Grupos ---------------- */

const groupSchema = z.object({
  name: z.string().trim().min(2, "El nombre del grupo es obligatorio.").max(80),
  enrollOpen: z.boolean().default(true),
  maxStudents: z.coerce.number().int().positive().max(500).nullable().optional()
});

/* ---------------- Estudiantes ---------------- */

const addStudentSchema = z.object({
  email,
  fullName: personName,
  documentId: z.string().trim().max(30).optional().or(z.literal(""))
});

const importCsvSchema = z.object({
  csv: z.string().min(10, "El contenido del archivo esta vacio.").max(1_000_000)
});

/* ---------------- Reconciliacion de datos heredados ---------------- */

const reconcileSchema = z.object({
  resultId: z.coerce.number().int().positive(),
  studentId: z.coerce.number().int().positive().nullable(),
  groupId: z.coerce.number().int().positive().nullable().optional()
});

module.exports = {
  email,
  password,
  personName,
  enrollCode,
  idParam,
  loginSchema,
  registerSchema,
  changePasswordSchema,
  resetPasswordSchema,
  forgotPasswordSchema,
  joinSchema,
  termSchema,
  courseSchema,
  courseUpdateSchema,
  groupSchema,
  addStudentSchema,
  importCsvSchema,
  reconcileSchema
};
