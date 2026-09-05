"use strict";

const rateLimit = require("express-rate-limit");
const { tooMany } = require("../lib/httpError");

/**
 * Limites de tasa (hallazgo A3).
 *
 * ELECCION DE CLAVE — esto importa mas de lo que parece en este proyecto.
 *
 * Un salon entero comparte una sola IP publica (NAT del campus o del router
 * del aula). Con limites por IP, 30 estudiantes presentando a la vez se ven
 * como un solo cliente abusivo y el sistema les cierra la puerta en plena
 * evaluacion. El latido del motor de intentos agrava el problema: cada
 * estudiante manda varias peticiones por minuto durante todo el examen.
 *
 * Por eso:
 *
 * - Endpoints de AUTENTICACION -> clave por IP. Es lo correcto: se defiende
 *   contra fuerza bruta, y solo la docente inicia sesion, asi que compartir IP
 *   no molesta a nadie.
 *
 * - Resto de la API -> clave por sesion, con la IP como respaldo. Cada
 *   navegador recibe su propio presupuesto y el aula deja de contarse como un
 *   unico cliente.
 *
 * La clave por sesion se puede eludir rotando cookies, asi que no sirve como
 * defensa anti-DoS: esa corresponde al proxy inverso (ver PLAN.md §13). Aqui
 * el objetivo es contener el abuso de endpoints concretos sin romper el uso
 * legitimo, y para eso la sesion es la unidad correcta.
 *
 * Nota sobre proxies: req.ip depende de `trust proxy`. Si TRUST_PROXY queda mal
 * configurado, el limite por IP se elude falsificando X-Forwarded-For.
 */

/** Clave por sesion cuando existe; si no, por IP. */
function sessionOrIp(req) {
  return req.sessionID ? `s:${req.sessionID}` : `ip:${req.ip}`;
}

function build({ windowMs, max, message, skipSuccess = false, keyGenerator }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: skipSuccess,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (_req, _res, next) => next(tooMany(message))
  });
}

/**
 * Login: 30 intentos fallidos por IP cada 15 minutos.
 *
 * Antes eran 5. Con estudiantes autenticandose por el mismo endpoint que la
 * docente (no solo ella, como asumia el comentario original de este archivo),
 * un salon entero comparte la IP del campus: cinco contrasenas mal escritas
 * repartidas entre cualquier combinacion de estudiantes bastaban para dejar a
 * todos sin poder entrar justo antes del quiz. Es la misma trampa que
 * registerLimiter, aplicada al login.
 *
 * La defensa real contra fuerza bruta no es esta, es el bloqueo POR CUENTA
 * (ver auth.service.js, LOCKOUT): 10 fallos en la misma cuenta la bloquean 15
 * minutos, sin afectar a nadie mas. Este limite por IP solo pone un techo al
 * abuso masivo contra cuentas distintas desde la misma IP.
 */
const loginLimiter = () =>
  build({
    windowMs: 15 * 60 * 1000,
    max: 30,
    skipSuccess: true,
    message: "Demasiados intentos de inicio de sesion. Espera 15 minutos."
  });

/**
 * Registro de estudiantes: 60 por hora y por IP.
 *
 * El limite parece alto a proposito. El primer dia de clase, un grupo entero se
 * registra a la vez desde la misma IP del campus: un tope de 3 o 5 dejaria fuera
 * a 35 de 40 personas. Es la misma trampa que H-002, aplicada al registro.
 *
 * La puerta real no es este contador, es el CODIGO DE MATRICULA: sin uno valido
 * no se crea ninguna cuenta. Este limite solo acota la creacion masiva con un
 * codigo ya filtrado, y 60/hora es de sobra para un aula y demasiado poco para
 * un abuso util.
 */
const registerLimiter = () =>
  build({
    windowMs: 60 * 60 * 1000,
    max: 60,
    message: "Demasiados registros desde esta red. Intenta en unos minutos."
  });

/** Restablecimiento de contrasena: 10 por hora por IP. */
const accountLimiter = () =>
  build({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: "Demasiadas solicitudes. Intenta dentro de una hora."
  });

// submitLimiter se elimino con /api/submit (H-029). El motor de intentos no lo
// necesita: es el servidor quien decide que item sigue y cuando vence el plazo,
// asi que repetir una peticion no adelanta nada. Le basta el limite general.

/**
 * Limite general: 300 por minuto y por sesion.
 * Cubre con holgura el sondeo de aprobacion (~30/min) mas la navegacion normal.
 *
 * El maximo es configurable porque la primera peticion de cada sesion todavia
 * no tiene cookie y cae al respaldo por IP. En la suite de pruebas todos los
 * archivos comparten 127.0.0.1 y, al ejecutarse en paralelo, agotaban ese cubo
 * provocando fallos intermitentes ajenos a lo que se estaba probando. El limite
 * real se verifica en su propia prueba, no de forma incidental en las demas.
 */
const apiLimiter = ({ max = 300 } = {}) =>
  build({
    windowMs: 60 * 1000,
    max,
    keyGenerator: sessionOrIp,
    message: "Demasiadas solicitudes."
  });

module.exports = {
  loginLimiter,
  registerLimiter,
  accountLimiter,
  apiLimiter,
  sessionOrIp
};
