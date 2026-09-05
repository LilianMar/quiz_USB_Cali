"use strict";

const { round2, toNumber } = require("../../lib/numbers");

/**
 * Nota definitiva del curso (Fase 5, Modulo 4).
 *
 * Es la ultima funcion de la cadena: la que produce el numero que va al acta
 * institucional. Como `formula.js` de la Fase 3, vive aparte y sin dependencias
 * de base de datos para poder leerse entera y probarse caso por caso.
 *
 *     definitiva = Σ (nota_evaluacion × peso) / Σ pesos
 *
 * LA DIVISION POR LA SUMA DE PESOS NO ES DECORATIVA. A mitad de semestre solo
 * hay tres de las siete evaluaciones aplicadas. Sin normalizar, un estudiante
 * con 5,0 en todo lo entregado veria un 2,1 —porque le faltan pesos por
 * cursar— y eso no es "va mal", es "todavia no ha terminado".
 *
 * Por eso se devuelven DOS numeros distintos y con nombres distintos:
 *
 *   `current`     Como va con lo cursado hasta hoy. Es lo que se muestra.
 *   `projected`   Como quedaria si lo que falta valiera cero. Es el aviso.
 *
 * Confundirlos es la forma mas facil de alarmar a un estudiante sin motivo, o
 * de tranquilizarlo cuando deberia preocuparse.
 */

/**
 * Comprueba que los pesos del curso sumen 100 %.
 *
 * No lo impide —a mitad de semestre es normal que falte configurar— pero lo
 * avisa. Un curso cuyos pesos suman 80 % produce notas que parecen correctas y
 * no lo son.
 */
function checkWeights(assessments) {
  const total = assessments.reduce((sum, a) => sum + (toNumber(a.weight) || 0), 0);
  const rounded = round2(total);

  if (Math.abs(rounded - 100) < 0.01) {
    return { total: rounded, ok: true, warning: null };
  }

  return {
    total: rounded,
    ok: false,
    warning:
      rounded < 100
        ? `Los pesos suman ${rounded} % y no 100 %. Faltan ${round2(100 - rounded)} puntos por asignar.`
        : `Los pesos suman ${rounded} %, que es más de 100 %. Revisa la configuración de las evaluaciones.`
  };
}

/**
 * Calcula la nota de un estudiante.
 *
 * @param {object[]} entries  { weight, grade, published }
 * @param {number} scaleMax   nota maxima del curso
 */
function computeFinal(entries, { scaleMax = 5 } = {}) {
  let weightedSum = 0;
  let countedWeight = 0;
  let totalWeight = 0;
  let missing = 0;

  for (const entry of entries) {
    const weight = toNumber(entry.weight);
    if (!Number.isFinite(weight) || weight <= 0) continue;

    totalWeight += weight;

    const grade = toNumber(entry.grade);

    /**
     * Solo cuentan las notas PUBLICADAS.
     *
     * Una nota calificada pero sin publicar todavia puede cambiar. Meterla en
     * la definitiva mostraria al estudiante —o a la docente— un numero que
     * cambia solo al publicar, sin que nadie haya tocado nada.
     */
    if (!Number.isFinite(grade) || entry.published === false) {
      missing += 1;
      continue;
    }

    weightedSum += grade * weight;
    countedWeight += weight;
  }

  const current = countedWeight > 0 ? round2(weightedSum / countedWeight) : null;

  // Proyeccion: lo que falta cuenta como cero sobre el peso TOTAL configurado.
  const projected =
    totalWeight > 0 ? round2(Math.min(weightedSum / totalWeight, scaleMax)) : null;

  return {
    current,
    projected,
    // Cuanto del curso lleva evaluado. Sin esto, un 4,8 "actual" sobre el 15 %
    // del curso se lee como si el semestre estuviera resuelto.
    coverage: totalWeight > 0 ? Math.round((countedWeight / totalWeight) * 100) : 0,
    countedWeight: round2(countedWeight),
    totalWeight: round2(totalWeight),
    missing
  };
}

/**
 * Construye el libro completo.
 *
 * @param {object[]} students     { id, name }
 * @param {object[]} assessments  { id, title, weight }
 * @param {Map} gradesByStudent   studentId -> Map(assessmentId -> {grade, published})
 */
function buildGradebook({ students, assessments, gradesByStudent, scaleMax = 5, passing = 3 }) {
  const weights = checkWeights(assessments);

  const rows = students.map((student) => {
    const own = gradesByStudent.get(student.id) || new Map();

    const cells = assessments.map((assessment) => {
      const cell = own.get(assessment.id) || null;
      return {
        assessmentId: assessment.id,
        grade: cell && cell.published !== false ? cell.grade : null,
        published: cell ? cell.published !== false : false,
        // Distingue "no presentó" de "no está publicada": la primera es del
        // estudiante, la segunda es de la docente.
        status: !cell ? "missing" : cell.published === false ? "unpublished" : "graded"
      };
    });

    const final = computeFinal(
      assessments.map((a, i) => ({
        weight: a.weight,
        grade: cells[i].grade,
        published: cells[i].published
      })),
      { scaleMax }
    );

    return {
      studentId: student.id,
      studentName: student.name,
      cells,
      ...final,
      passing: final.current !== null ? final.current >= passing : null
    };
  });

  return { weights, rows };
}

module.exports = { computeFinal, checkWeights, buildGradebook };
