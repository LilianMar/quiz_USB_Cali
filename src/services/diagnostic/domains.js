"use strict";

/**
 * Deteccion de dominio y bancos de subtemas (Fase 4, Modulo 2).
 *
 * Extraido de reference/diagnostico_saberes_previos.html sin reescribirlo: los
 * bancos de subtemas son trabajo docente acumulado y no hay nada que mejorar en
 * ellos desde el codigo.
 *
 * PARA QUE SIRVE. La docente escribe un objetivo de aprendizaje y una tematica
 * en texto libre. De ahi se deduce a que area pertenece, y eso decide como se
 * generan los items:
 *
 *   matematicas  -> generadores parametricos reales (Fase 2B). Preguntas que
 *                   se resuelven, con respuesta verificable.
 *   otro dominio -> plantillas sobre el banco de subtemas del area.
 *   ninguno      -> plantillas sobre aspectos genericos.
 *
 * La diferencia de calidad entre el primer camino y los otros dos es enorme, y
 * esta documentada en generate.js. No es un defecto de la extraccion: es como
 * funciona la herramienta original.
 */

/** Palabras clave por dominio. El orden importa: gana la primera que coincide. */
const DOMAIN_KEYWORDS = {
  matematicas: [
    "matematic",
    "algebra",
    "aritmetic",
    "calculo diferencial",
    "calculo integral",
    "geometria",
    "trigonometri",
    "numeros reales",
    "numeros enteros",
    "razonamiento cuantitativo"
  ],
  estadistica: ["estadistic", "probabilidad"],
  programacion: [
    "programacion",
    "algoritmo",
    "informatica",
    "codigo",
    "software",
    "desarrollo de software",
    "logica computacional"
  ],
  contabilidad: ["contabilidad", "contable", "finanza", "financier"],
  fisica: ["fisica", "mecanica clasica", "cinematica"],
  quimica: ["quimica"],
  biologia: ["biologia", "genetica"],
  lengua: [
    "lengua materna",
    "comunicacion",
    "redaccion",
    "comprension lectora",
    "ortografia",
    "lenguaje"
  ],
  administracion: [
    "administracion",
    "gestion empresarial",
    "gestion de negocios",
    " negocios"
  ],
  marketing: ["marketing", "mercadeo", "mercadotecnia"]
};

/** Subtemas reales por dominio. Son los conceptos sobre los que se pregunta. */
const DOMAIN_SUBTOPICS = {
  estadistica: [
    "Media, mediana y moda",
    "Distribución de frecuencias",
    "Probabilidad básica",
    "Variables cualitativas y cuantitativas",
    "Desviación estándar",
    "Muestra y población",
    "Representación gráfica de datos",
    "Correlación básica"
  ],
  programacion: [
    "Variables y tipos de datos",
    "Estructuras condicionales",
    "Estructuras de repetición (bucles)",
    "Funciones y procedimientos",
    "Arreglos y listas",
    "Lógica booleana",
    "Depuración de errores",
    "Algoritmos básicos"
  ],
  contabilidad: [
    "Activos, pasivos y patrimonio",
    "Estados financieros básicos",
    "Partida doble",
    "Cuentas por cobrar y pagar",
    "Depreciación",
    "Flujo de caja",
    "Costos fijos y variables",
    "Punto de equilibrio"
  ],
  fisica: [
    "Cinemática: velocidad y aceleración",
    "Leyes de Newton",
    "Energía cinética y potencial",
    "Unidades de medida (SI)",
    "Fuerza y masa",
    "Movimiento rectilíneo uniforme",
    "Trabajo y potencia"
  ],
  quimica: [
    "Tabla periódica",
    "Enlaces químicos",
    "Estados de la materia",
    "Reacciones químicas",
    "Concepto de mol",
    "Ácidos y bases (pH)",
    "Fórmulas químicas básicas"
  ],
  biologia: [
    "Célula y sus partes",
    "ADN y herencia genética",
    "Fotosíntesis",
    "Sistemas del cuerpo humano",
    "Clasificación de los seres vivos",
    "Ecosistemas"
  ],
  lengua: [
    "Ortografía y acentuación",
    "Estructura del párrafo",
    "Comprensión lectora",
    "Tipos de textos",
    "Coherencia y cohesión",
    "Gramática básica (sujeto y predicado)"
  ],
  administracion: [
    "Planeación estratégica",
    "Proceso administrativo",
    "Estructura organizacional",
    "Toma de decisiones",
    "Liderazgo y trabajo en equipo",
    "Análisis FODA"
  ],
  marketing: [
    "Segmentación de mercado",
    "Las 4P del marketing",
    "Comportamiento del consumidor",
    "Posicionamiento de marca",
    "Marketing digital básico",
    "Investigación de mercados"
  ]
};

/** Aspectos de respaldo cuando no se reconoce el dominio. */
const ASPECTS = [
  { short: "Conceptos fundamentales" },
  { short: "Aplicación práctica" },
  { short: "Relación con el contexto" },
  { short: "Análisis crítico" },
  { short: "Resolución de problemas" },
  { short: "Interpretación de resultados" }
];

/** Minusculas sin tildes, para comparar sin sorpresas. */
function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/**
 * Deduce el dominio a partir del objetivo y la tematica.
 *
 * Devuelve null si no reconoce ninguno, y ese null es informacion util: la
 * interfaz avisa de que los items saldran genericos y conviene revisarlos con
 * mas cuidado.
 */
function detectDomain(objetivo, tema) {
  const text = normalize(`${objetivo ?? ""} ${tema ?? ""}`);

  for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS)) {
    if (keywords.some((keyword) => text.includes(keyword))) return domain;
  }

  return null;
}

/** Conceptos sobre los que preguntar. null si el dominio no tiene banco. */
function subtopicsFor(domain) {
  return DOMAIN_SUBTOPICS[domain] || null;
}

/** Dominios con banco propio, para mostrarlos en la interfaz. */
function listDomains() {
  return Object.keys(DOMAIN_KEYWORDS).map((key) => ({
    key,
    hasSubtopics: Boolean(DOMAIN_SUBTOPICS[key]),
    subtopics: DOMAIN_SUBTOPICS[key] ? DOMAIN_SUBTOPICS[key].length : 0
  }));
}

module.exports = {
  DOMAIN_KEYWORDS,
  DOMAIN_SUBTOPICS,
  ASPECTS,
  normalize,
  detectDomain,
  subtopicsFor,
  listDomains
};
