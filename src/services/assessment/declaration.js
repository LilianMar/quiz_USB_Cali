"use strict";

const { sha256 } = require("../../lib/crypto");

/**
 * Declaracion de integridad academica.
 *
 * NO ES SOLO DISUASION. Es tambien el requisito legal que hace licito todo lo
 * demas: la Ley 1581 de 2012 exige informar al titular que datos se recogen y
 * para que. Esta plataforma registra latencias por pregunta y cambios de
 * ventana durante el examen. Monitorear eso sin avisar es una infraccion, por
 * mucho que la finalidad sea legitima.
 *
 * Asi que la declaracion cumple dos funciones a la vez y ninguna es opcional:
 * informa —lo que la vuelve licita— y disuade —lo que la vuelve util—.
 *
 * SE VERSIONA POR HASH. Si el texto cambia, cambia el hash, y el intento guarda
 * cual acepto. Ante una reclamacion se puede demostrar que texto exacto vio el
 * estudiante ese dia, no el que este vigente hoy.
 *
 * Texto acordado en EVALUACION_ANTITRAMPAS.md §12.2.
 */

const DECLARATION_TEXT = `Al iniciar esta evaluación declaro que:

· La presento de forma individual, sin ayuda de otras personas.

· No consultaré apuntes, internet, mensajería ni herramientas de inteligencia artificial durante su desarrollo, salvo los materiales que la docente haya autorizado de forma expresa.

· No compartiré el contenido de esta evaluación —preguntas, respuestas o capturas— con ninguna persona, durante ni después de su presentación.

· Entiendo que la plataforma registra el tiempo de respuesta de cada pregunta y los cambios de ventana durante el examen, con el único fin de verificar la integridad de la evaluación, y que estos datos se conservan hasta el cierre del periodo académico.

· Entiendo que un indicio de irregularidad da lugar a una verificación presencial sobre el mismo contenido, y que las consecuencias se rigen por el reglamento estudiantil.`;

/** Puntos sueltos, para pintarlos como lista en la interfaz. */
const DECLARATION_POINTS = DECLARATION_TEXT.split("\n\n")
  .filter((line) => line.startsWith("·"))
  .map((line) => line.slice(1).trim());

const DECLARATION_INTRO = "Al iniciar esta evaluación declaro que:";

/** Version vigente del texto. Cambia sola si el texto cambia. */
const DECLARATION_HASH = sha256(DECLARATION_TEXT);

/**
 * Comprueba que el estudiante acepto ESTA version.
 *
 * Se exige el hash y no un simple `true` a proposito: si el texto se actualiza
 * a mitad de semestre, un cliente con la pagina vieja abierta enviaria una
 * aceptacion de un texto que ya no es el que dice haber leido.
 */
function accepts(hashFromClient) {
  return typeof hashFromClient === "string" && hashFromClient === DECLARATION_HASH;
}

module.exports = {
  DECLARATION_TEXT,
  DECLARATION_POINTS,
  DECLARATION_INTRO,
  DECLARATION_HASH,
  accepts
};
