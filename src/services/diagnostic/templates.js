"use strict";

/**
 * Plantillas de items genericos (Fase 4, Modulo 2).
 *
 * Copiadas literalmente de reference/diagnostico_saberes_previos.html. No se
 * han reescrito ni "mejorado": son el trabajo de redaccion que ya existia, y
 * cambiarlas al portarlas habria hecho imposible comparar los resultados de la
 * herramienta nueva con los de la vieja.
 *
 * Los marcadores {concepto}, {tema} y {objetivo} los rellena `fill()`.
 *
 * ADVERTENCIA SOBRE LA CALIDAD DE ESTOS ITEMS, que conviene tener a la vista
 * cada vez que se toque este archivo: un item generado con estas plantillas
 * PARECE una pregunta pero apenas evalua contenido. Sus opciones hablan de
 * "aplicar correctamente el concepto" sin decir nunca cual seria esa
 * aplicacion, asi que se responden por forma —la opcion afirmativa suele ser
 * la correcta— y no por saber.
 *
 * Sirven como encuesta de familiaridad y como punto de partida para editar a
 * mano. Por eso la revision antes de publicar es un paso OBLIGATORIO del
 * modulo, no un extra. Ver PLAN.md §15, H-044.
 *
 * Para matematicas NO se usan: ahi entran los generadores parametricos de la
 * Fase 2B, que producen ejercicios reales con respuesta verificable.
 */


const CASE_TPLS = [
  "En un contexto de educación superior, un estudiante debe abordar una situación relacionada con {tema}. Una institución busca aplicar los principios de {tema} para resolver un problema vinculado al objetivo de aprendizaje: \"{objetivo}\". El estudiante cuenta con información parcial y debe usar sus conocimientos previos para tomar decisiones fundamentadas.",
  "Un equipo de trabajo enfrenta un desafío directamente relacionado con {tema} y necesita tomar decisiones antes de avanzar. La situación exige comprender los elementos clave de {tema} en función del objetivo de aprendizaje: \"{objetivo}\", considerando tanto la teoría como la práctica.",
  "Durante una actividad práctica vinculada a {tema}, se presenta un caso donde deben aplicarse criterios sólidos para lograr el objetivo de aprendizaje: \"{objetivo}\". El caso requiere identificar qué conocimientos previos son pertinentes y cuáles no aplican a la situación."
];

const NARRATIVE_TPLS = [
  "Te embarcas en la aventura \"{tema}: la misión del saber\". Cada reto que completes te acercará a dominar los conocimientos necesarios para alcanzar tu objetivo: \"{objetivo}\". ¡Supera cada desafío y desbloquea tu progreso!",
  "Bienvenido/a a la expedición de {tema}. A lo largo de este viaje enfrentarás retos que ponen a prueba tus saberes previos, todo en función del objetivo: \"{objetivo}\". ¡Cada respuesta correcta te acerca a la meta final!",
  "Un nuevo desafío te espera en el mundo de {tema}. Como explorador/a del conocimiento, deberás superar una serie de retos relacionados con el objetivo de aprendizaje: \"{objetivo}\". ¡Prepárate para poner a prueba lo que ya sabes!"
];

const MC_STEMS = [
  "Según el caso presentado, ¿cuál de las siguientes opciones aplica correctamente el concepto de \"{concepto}\" en {tema}?",
  "De acuerdo con la situación descrita, ¿qué alternativa refleja una aplicación adecuada del concepto de \"{concepto}\" en {tema}?",
  "En el escenario planteado, ¿cuál de las siguientes opciones es coherente con el concepto de \"{concepto}\" dentro de {tema}?",
  "Con base en el caso, ¿qué opción identifica correctamente el papel del concepto de \"{concepto}\" en {tema}?"
];

const GAM_STEMS = [
  "🎯 Reto: para avanzar en la misión debes resolver el siguiente desafío relacionado con \"{concepto}\" en {tema}. ¿Qué opción te permite superarlo correctamente?",
  "⚡ Desafío: un obstáculo relacionado con \"{concepto}\" en {tema} bloquea tu camino. ¿Cuál de las siguientes opciones te ayuda a avanzar?",
  "🏆 Misión: para ganar esta insignia, demuestra tu dominio de \"{concepto}\" en {tema} eligiendo la opción correcta.",
  "🔑 Llave del conocimiento: solo una opción abre la puerta al siguiente nivel aplicando correctamente \"{concepto}\" en {tema}."
];

const MC_CORRECT_TPLS = [
  "Aplica correctamente el concepto de \"{concepto}\" considerando el objetivo de aprendizaje planteado.",
  "Refleja de forma adecuada el concepto de \"{concepto}\" según la situación presentada.",
  "Integra correctamente el concepto de \"{concepto}\" con las exigencias del caso descrito."
];

const MC_DISTRACTOR_TPLS = [
  "Ignora por completo el concepto de \"{concepto}\", centrándose en aspectos irrelevantes del caso.",
  "Aplica el concepto de \"{concepto}\" de manera invertida, contradiciendo su propósito original.",
  "Confunde el concepto de \"{concepto}\" con una idea distinta no relacionada con el caso.",
  "Utiliza el concepto de \"{concepto}\" de forma parcial, sin considerar el contexto completo.",
  "Supone que el concepto de \"{concepto}\" no aplica a la situación planteada.",
  "Generaliza el concepto de \"{concepto}\" sin ajustarse a las particularidades del caso descrito."
];

const VF_TRUE_TPLS = [
  "El concepto de \"{concepto}\" es esencial para comprender {tema} y alcanzar el objetivo de aprendizaje planteado.",
  "Dominar \"{concepto}\" permite avanzar adecuadamente hacia el objetivo de aprendizaje del curso.",
  "\"{concepto}\" se relaciona directamente con los saberes previos necesarios antes de iniciar el curso.",
  "\"{concepto}\" constituye una base fundamental dentro de {tema} para el desarrollo del curso."
];

const VF_FALSE_TPLS = [
  "El concepto de \"{concepto}\" no tiene ninguna relación con {tema} ni con el objetivo de aprendizaje planteado.",
  "\"{concepto}\" puede omitirse por completo sin afectar el logro del objetivo de aprendizaje.",
  "\"{concepto}\" es irrelevante para los saberes previos requeridos antes de iniciar el curso.",
  "\"{concepto}\" contradice los principios básicos que se buscan desarrollar en {tema}."
];

const MC_EXPL_TPL = "La opción correcta refleja una aplicación adecuada del concepto de \"{concepto}\" en {tema}, en coherencia con el objetivo de aprendizaje: \"{objetivo}\". Las demás opciones representan errores conceptuales frecuentes al abordar este contenido.";

const MC_JUST_TPL = "Este ítem evalúa el saber previo relacionado con \"{concepto}\" dentro de {tema}, necesario para alcanzar el objetivo de aprendizaje antes de iniciar el curso.";

const VF_EXPL_TRUE_TPL = "La afirmación es verdadera porque \"{concepto}\" contribuye directamente al logro del objetivo de aprendizaje: \"{objetivo}\".";

const VF_EXPL_FALSE_TPL = "La afirmación es falsa porque \"{concepto}\" sí es relevante y necesario para alcanzar el objetivo de aprendizaje: \"{objetivo}\".";

const VF_JUST_TPL = "Este ítem evalúa el reconocimiento de la importancia de \"{concepto}\" dentro de {tema} como saber previo indispensable para el curso.";


/** Rellena {marcadores} con los valores dados. */
function fill(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) =>
    vars[key] !== undefined ? vars[key] : match
  );
}

module.exports = {
  CASE_TPLS,
  NARRATIVE_TPLS,
  MC_STEMS,
  GAM_STEMS,
  MC_CORRECT_TPLS,
  MC_DISTRACTOR_TPLS,
  VF_TRUE_TPLS,
  VF_FALSE_TPLS,
  MC_EXPL_TPL,
  MC_JUST_TPL,
  VF_EXPL_TRUE_TPL,
  VF_EXPL_FALSE_TPL,
  VF_JUST_TPL,
  fill
};
