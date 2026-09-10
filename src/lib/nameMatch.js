"use strict";

/**
 * Cruce de nombres entre una fuente externa (una hoja de calculo) y las cuentas
 * de la plataforma.
 *
 * Vive aparte porque lo usan dos caminos que TIENEN que decidir igual:
 *
 *   - la importacion inicial            (scripts/import-notas-xlsx.js)
 *   - el resolvedor de pendientes       (services/pendingGrades.service.js)
 *
 * Si cada uno tuviera su propia regla, una nota rechazada al importar podria
 * aceptarse despues con un cruce mas laxo —y nadie lo notaria hasta que un
 * estudiante viera la nota de otro.
 *
 * ANTE LA DUDA, NO SE DECIDE
 *
 * Todas las funciones devuelven null si hay mas de un candidato. Adivinar aqui
 * significa ponerle a alguien la calificacion de otra persona, que es el peor
 * error que puede cometer este sistema: no se detecta solo, y cuando se detecta
 * ya se actuo sobre una nota.
 */

/** Minusculas, sin tildes, sin espacios repetidos. */
function norm(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Palabras de un nombre ya normalizado, como conjunto. */
function tokens(text) {
  return new Set(norm(text).split(" ").filter(Boolean));
}

const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

/**
 * Cruza UN nombre externo contra una lista de candidatos.
 *
 * Tres reglas, de mas a menos estricta. La tercera acepta que el nombre
 * registrado sea mas corto que el del archivo —"Diego Granja" frente a "Diego
 * Armando Granja Rodriguez"— porque en la practica la gente se registra con dos
 * palabras. Exige al menos dos para que un nombre de pila suelto no arrastre
 * coincidencias: "Juan" no puede cruzar con "Juan Esteban Espana Torres".
 *
 * @param {string} externalName  nombre tal como viene de la fuente externa
 * @param {Array<{full_name: string}>} candidates
 * @returns {{candidate: object, how: string} | null}
 */
function matchName(externalName, candidates) {
  const target = norm(externalName);
  if (!target) return null;

  const exact = candidates.filter((c) => norm(c.full_name) === target);
  if (exact.length === 1) return { candidate: exact[0], how: "exacto" };
  if (exact.length > 1) return null;

  const targetTokens = tokens(externalName);

  const equalSet = candidates.filter((c) => sameSet(tokens(c.full_name), targetTokens));
  if (equalSet.length === 1) return { candidate: equalSet[0], how: "mismo conjunto" };
  if (equalSet.length > 1) return null;

  const subset = candidates.filter((c) => {
    const t = tokens(c.full_name);
    return t.size >= 2 && [...t].every((x) => targetTokens.has(x));
  });
  if (subset.length === 1) return { candidate: subset[0], how: "subconjunto" };

  return null;
}

/**
 * El cruce inverso: UNA cuenta contra una lista de nombres externos pendientes.
 *
 * Es el caso del resolvedor —acaba de registrarse alguien y hay que ver si
 * alguna nota huerfana es suya— y no es simetrico con el anterior: aqui la
 * direccion del subconjunto se invierte, porque quien varia es el nombre del
 * archivo, no el de la cuenta.
 *
 * @param {string} accountName
 * @param {Array<{source_name: string}>} pendings
 * @returns {{pending: object, how: string} | null}
 */
function matchPendingForAccount(accountName, pendings) {
  const accTokens = tokens(accountName);
  if (accTokens.size === 0) return null;
  const accNorm = norm(accountName);

  const exact = pendings.filter((p) => norm(p.source_name) === accNorm);
  if (exact.length === 1) return { pending: exact[0], how: "exacto" };
  if (exact.length > 1) return null;

  const equalSet = pendings.filter((p) => sameSet(tokens(p.source_name), accTokens));
  if (equalSet.length === 1) return { pending: equalSet[0], how: "mismo conjunto" };
  if (equalSet.length > 1) return null;

  // El nombre de la cuenta esta contenido en el del archivo.
  const subset = pendings.filter((p) => {
    const src = tokens(p.source_name);
    return accTokens.size >= 2 && [...accTokens].every((x) => src.has(x));
  });
  if (subset.length === 1) return { pending: subset[0], how: "subconjunto" };

  return null;
}

module.exports = { norm, tokens, matchName, matchPendingForAccount };
