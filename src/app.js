"use strict";

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const pinoHttp = require("pino-http");

const { SqliteSessionStore } = require("./db/sessionStore");

const { createUserRepo } = require("./repositories/user.repo");
const { createCourseRepo } = require("./repositories/course.repo");
const { createEnrollmentRepo } = require("./repositories/enrollment.repo");
const { createTokenRepo } = require("./repositories/token.repo");
const { createQuestionRepo } = require("./repositories/question.repo");
const { createAssessmentRepo } = require("./repositories/assessment.repo");
const { createAttemptRepo } = require("./repositories/attempt.repo");
const { createLegacyRepo } = require("./repositories/legacy.repo");
const { createAnalyticsRepo } = require("./repositories/analytics.repo");
const { createDefenseRepo } = require("./repositories/defense.repo");
const { createGradingRepo } = require("./repositories/grading.repo");
const { createDiagnosticRepo } = require("./repositories/diagnostic.repo");
const { createGradebookRepo } = require("./repositories/gradebook.repo");
const { createAuditRepo } = require("./repositories/audit.repo");

const { createAuthService } = require("./services/auth.service");
const { createAccountService } = require("./services/account.service");
const { createRosterService } = require("./services/roster.service");
const { createMailerService } = require("./services/mailer.service");
const { createPendingGradesService } = require("./services/pendingGrades.service");
const { createAttemptService } = require("./services/assessment/attempt.service");
const { createGradingService } = require("./services/grading/grading.service");
const { createDiagnosticService } = require("./services/diagnostic/diagnostic.service");
const { createStorage } = require("./services/grading/storage");

const { createAuthRoutes } = require("./routes/auth.routes");
const { createCourseRoutes } = require("./routes/courses.routes");
const { createStudentRoutes } = require("./routes/students.routes");
const { createReconciliationRoutes } = require("./routes/reconciliation.routes");
const { createBankRoutes } = require("./routes/banks.routes");
const { createAssessmentRoutes } = require("./routes/assessments.routes");
const { createAttemptRoutes } = require("./routes/attempts.routes");
const { createAnalyticsRoutes } = require("./routes/analytics.routes");
const { createDefenseRoutes } = require("./routes/defenses.routes");
const { createGradingRoutes } = require("./routes/grading.routes");
const { createDiagnosticRoutes } = require("./routes/diagnostic.routes");
const { createGradebookRoutes } = require("./routes/gradebook.routes");
const { createLegacyRoutes } = require("./routes/legacy.routes");

const { createAccessGuards } = require("./middleware/rbac");
const { methodOverride } = require("./middleware/methodOverride");
const { csrfToken, csrfProtection } = require("./middleware/csrf");
const { apiLimiter } = require("./middleware/rateLimit");
const { errorHandler, notFoundHandler } = require("./middleware/errorHandler");
const { requireStaffPage, requireAuthPage } = require("./middleware/auth");
const { ROLES } = require("./config/constants");
const { hashIp } = require("./lib/crypto");
const { SESSION_COOKIE_NAME } = require("./config/constants");

function buildApp({ config, db, logger }) {
  const app = express();
  const publicDir = path.join(config.rootDir, "public");

  // Prefijo de montaje: "" en la raiz de un dominio, "/quiz" colgado de una
  // ruta compartida. Sale de APP_URL, ver lib/basePath.js.
  // El `?? ""` no es defensa cosmetica: un config sin basePath produciria
  // rutas literales "undefined/api" que no coinciden con nada, y el sintoma
  // seria un 404 en toda la API sin ningun error que lo explique.
  const basePath = config.basePath ?? "";
  const at = (route) => `${basePath}${route}`;
  // Las vistas viven fuera del directorio estatico. Si estuvieran en public/,
  // express.static las serviria sin pasar por la autenticacion.
  const viewsDir = path.join(config.rootDir, "src", "views");

  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY);
  app.locals.sessionCookieName = SESSION_COOKIE_NAME;

  /* ---------- Registro de peticiones ---------- */

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.headers["x-request-id"] || crypto.randomUUID(),
      // El healthcheck entra cada 30 segundos y no dice nada: fuera del log.
      // Se comprueban las dos direcciones porque responde en la raiz y bajo el
      // prefijo (ver mas abajo).
      autoLogging: {
        ignore: (req) => req.url === "/healthz" || req.url === `${config.basePath ?? ""}/healthz`
      },
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      }
    })
  );

  /* ---------- Cabeceras de seguridad (hallazgo A5) ---------- */

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // Sin 'unsafe-inline' ni 'unsafe-eval': todo el JS vive en archivos,
          // no en atributos onclick ni en etiquetas <script> en linea. Esta es
          // la directiva que realmente contiene un XSS.
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          // Concesion acotada (PLAN.md §15, H-008): las plantillas heredadas
          // todavia tienen atributos style="..." sueltos. Solo afecta a
          // atributos y no permite ejecutar JavaScript.
          styleSrcAttr: ["'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "blob:"],
          fontSrc: ["'self'"],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          ...(config.isProduction ? { upgradeInsecureRequests: [] } : {})
        }
      },
      hsts: config.isProduction
        ? { maxAge: 31536000, includeSubDomains: true, preload: true }
        : false,
      referrerPolicy: { policy: "same-origin" },
      crossOriginOpenerPolicy: { policy: "same-origin" },
      crossOriginResourcePolicy: { policy: "same-origin" }
    })
  );

  /* ---------- Cuerpo de la peticion ---------- */

  // 2 MB: el limite alto es para la importacion de listas por CSV.
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: false, limit: "256kb" }));

  /* ---------- Sobreescritura de metodo (firewall de red delante del dominio) ---------- */

  app.use(methodOverride);

  /* ---------- Sesion (hallazgos A1 y A6) ---------- */

  const sessionStore = new SqliteSessionStore(db);
  app.locals.sessionStore = sessionStore;

  app.use(
    session({
      name: SESSION_COOKIE_NAME,
      secret: config.SESSION_SECRET,
      store: sessionStore,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        secure: config.cookieSecure,
        sameSite: "lax",
        maxAge: config.SESSION_HOURS * 60 * 60 * 1000,
        // Acotada al prefijo: bajo un dominio compartido con otras
        // aplicaciones, una cookie en "/" se enviaria tambien a ellas y
        // colisionaria con las suyas si coincide el nombre.
        path: basePath || "/"
      }
    })
  );

  /* ---------- IP hasheada, disponible para auditoria ---------- */

  app.use((req, _res, next) => {
    req.ipHash = hashIp(req.ip, config.APP_SALT);
    // Disponible en toda la aplicacion para construir redirecciones: un
    // res.redirect("/login") a secas sale del prefijo y cae en otra aplicacion.
    req.basePath = basePath;
    next();
  });

  /* ---------- Composicion de dependencias ---------- */

  const userRepo = createUserRepo(db);
  const courseRepo = createCourseRepo(db);
  const enrollmentRepo = createEnrollmentRepo(db);
  const tokenRepo = createTokenRepo(db);
  const questionRepo = createQuestionRepo(db);
  const assessmentRepo = createAssessmentRepo(db);
  const attemptRepo = createAttemptRepo(db);
  const legacyRepo = createLegacyRepo(db);
  const analyticsRepo = createAnalyticsRepo(db);
  const defenseRepo = createDefenseRepo(db);
  const gradingRepo = createGradingRepo(db);
  const diagnosticRepo = createDiagnosticRepo(db);
  const gradebookRepo = createGradebookRepo(db);
  const auditRepo = createAuditRepo(db);

  const guards = createAccessGuards({ courseRepo, enrollmentRepo });

  const authService = createAuthService({ userRepo, auditRepo, logger });
  const pendingGradesService = createPendingGradesService({ db, auditRepo, logger });
  const accountService = createAccountService({
    userRepo,
    courseRepo,
    enrollmentRepo,
    tokenRepo,
    auditRepo,
    pendingGradesService,
    db
  });
  const rosterService = createRosterService({ userRepo, enrollmentRepo, auditRepo, db });
  const mailerService = createMailerService({ config, logger });

  // Los procedimientos se guardan FUERA del webroot: express.static no los ve.
  const storage = createStorage({
    uploadDir: config.uploadDir,
    maxBytes: config.MAX_UPLOAD_MB * 1024 * 1024
  });
  const gradingService = createGradingService({
    gradingRepo,
    enrollmentRepo,
    attemptRepo,
    auditRepo,
    db
  });
  const diagnosticService = createDiagnosticService({
    questionRepo,
    assessmentRepo,
    auditRepo,
    db
  });
  const attemptService = createAttemptService({
    assessmentRepo,
    attemptRepo,
    questionRepo,
    enrollmentRepo,
    auditRepo,
    logger,
    db
  });

  /* ---------- Paginas ---------- */

  /**
   * Sirve una vista sustituyendo el prefijo de montaje.
   *
   * Las plantillas escriben {{BASE}} delante de cada direccion absoluta
   * (href, src, action). Aqui se cambia por "" o por "/quiz" segun APP_URL.
   *
   * Ademas se inyecta <meta name="base-path"> en el <head>: es lo que lee
   * public/js/base.js para que el JavaScript del navegador construya las
   * mismas direcciones. Va en un <meta> y no en un <script> en linea porque la
   * CSP declara scriptSrc: 'self' sin 'unsafe-inline', y esa directiva no se
   * relaja por una variable de configuracion.
   *
   * Se cachea el resultado: las vistas son archivos estaticos que no cambian
   * mientras el proceso vive. En desarrollo la cache se salta para que
   * `npm run dev` refleje los cambios sin reiniciar.
   */
  const viewCache = new Map();

  const renderView = (name) => {
    const build = () => {
      const raw = fs.readFileSync(path.join(viewsDir, name), "utf8");
      const meta = `<meta name="base-path" content="${basePath}/" />`;
      return raw.replace(/\{\{BASE\}\}/g, basePath).replace(/<head>/i, `<head>\n    ${meta}`);
    };

    return (_req, res) => {
      if (!config.isProduction) return res.type("html").send(build());
      if (!viewCache.has(name)) viewCache.set(name, build());
      return res.type("html").send(viewCache.get(name));
    };
  };

  // El healthcheck del contenedor llama a http://127.0.0.1:3000/healthz sin
  // pasar por el proxy, asi que la raiz tiene que responder aunque la
  // aplicacion viva bajo un prefijo. Con prefijo se atiende en las dos.
  app.get(basePath ? ["/healthz", at("/healthz")] : "/healthz", (_req, res) =>
    res.json({ status: "ok" })
  );

  /**
   * La raiz ya no sirve el quiz anterior: ahora es un desvio segun quien llegue.
   *
   * Antes, `/` entregaba public/index.html —el quiz de trigonometria de un solo
   * tema, sin autenticacion, con las respuestas correctas dentro del JavaScript
   * que descargaba el navegador—. Ese era el hallazgo C1 y se cerro en el motor
   * nuevo, pero el cliente viejo seguia publicado y era el que veia cualquiera
   * que escribiera la direccion sin ruta. Ver PLAN.md §15, H-014 y H-029.
   *
   * Se resuelve por rol y no con un redirect fijo a /login porque mandar al
   * login a alguien con sesion abierta es un bucle: entra, se autentica, y
   * vuelve a caer donde estaba.
   */
  app.get(at("/"), (req, res) => {
    if (!req.session || !req.session.userId) return res.redirect(at("/login"));
    if (req.session.role === ROLES.STUDENT) return res.redirect(at("/estudiante"));
    return res.redirect(at("/docente"));
  });

  app.get(at("/login"), renderView("login.html"));
  app.get(at("/registro"), renderView("register.html"));
  app.get(at("/restablecer"), renderView("reset-password.html"));

  app.get(at("/docente"), requireStaffPage, renderView("teacher/dashboard.html"));
  app.get(at("/docente/materias/:courseId"), requireStaffPage, renderView("teacher/course.html"));
  app.get(at("/docente/grupos/:groupId"), requireStaffPage, renderView("teacher/group.html"));
  app.get(at("/docente/historico"), requireStaffPage, renderView("teacher/reconciliation.html"));
  app.get(at("/estilo"), requireStaffPage, renderView("styleguide.html"));
  app.get(at("/docente/bancos/:bankId"), requireStaffPage, renderView("teacher/bank.html"));
  app.get(at("/docente/evaluaciones/:assessmentId"), requireStaffPage, renderView("teacher/assessment.html"));
  app.get(at("/docente/monitor/:assessmentId"), requireStaffPage, renderView("teacher/monitor.html"));
  app.get(at("/docente/analitica/:assessmentId"), requireStaffPage, renderView("teacher/analytics.html"));
  app.get(at("/docente/sustentacion/:assessmentId"), requireStaffPage, renderView("teacher/defense.html"));
  app.get(at("/docente/calificar/:assessmentId"), requireStaffPage, renderView("teacher/grading.html"));
  app.get(at("/docente/rubricas/:courseId"), requireStaffPage, renderView("teacher/rubrics.html"));
  app.get(at("/docente/diagnostico/:courseId"), requireStaffPage, renderView("teacher/diagnostic.html"));
  app.get(at("/docente/diagnostico/revisar/:bankId"), requireStaffPage, renderView("teacher/diagnostic-review.html"));
  app.get(at("/docente/diagnostico/reporte/:assessmentId"), requireStaffPage, renderView("teacher/diagnostic-report.html"));
  app.get(at("/docente/libro/:courseId"), requireStaffPage, renderView("teacher/gradebook.html"));
  app.get(at("/notas"), requireAuthPage, renderView("student/grades.html"));

  app.get(at("/estudiante"), requireAuthPage, renderView("student/dashboard.html"));
  app.get(at("/evaluacion"), requireAuthPage, renderView("student/quiz.html"));
  app.get(at("/progreso"), requireAuthPage, renderView("student/progreso.html"));
  app.get(at("/practica"), requireAuthPage, renderView("student/practica.html"));

  // Compatibilidad con los enlaces del sistema anterior.
  app.get(at("/admin"), requireStaffPage, (_req, res) => res.redirect(at("/docente")));
  app.get(at("/admin/login"), (_req, res) => res.redirect(at("/login")));
  app.get(at("/admin/resultados"), requireStaffPage, renderView("admin.html"));

  /* ---------- API ---------- */

  const api = express.Router();
  api.use(apiLimiter({ max: config.isTest ? 100000 : 300 }));
  api.use(csrfToken);
  api.use(csrfProtection);

  // API v1: núcleo de la Fase 1
  const v1 = express.Router();
  v1.use(
    "/auth",
    createAuthRoutes({ authService, accountService, userRepo, auditRepo, mailerService, logger })
  );
  v1.use(createCourseRoutes({ courseRepo, userRepo, enrollmentRepo, auditRepo, guards }));
  v1.use(
    createStudentRoutes({
      userRepo,
      courseRepo,
      enrollmentRepo,
      rosterService,
      accountService,
      auditRepo,
      guards,
      attemptRepo
    })
  );
  v1.use(createBankRoutes({ questionRepo, auditRepo, guards }));
  v1.use(
    createAssessmentRoutes({
      assessmentRepo,
      questionRepo,
      attemptRepo,
      courseRepo,
      auditRepo,
      attemptService,
      guards,
      config
    })
  );
  v1.use(createAttemptRoutes({ attemptService, attemptRepo, assessmentRepo, userRepo, config }));
  v1.use(createAnalyticsRoutes({ analyticsRepo, assessmentRepo, auditRepo }));
  v1.use(
    createDefenseRoutes({ defenseRepo, assessmentRepo, attemptRepo, analyticsRepo, auditRepo })
  );
  v1.use(createGradebookRoutes({ gradebookRepo, auditRepo, guards }));
  v1.use(
    createDiagnosticRoutes({
      diagnosticService,
      diagnosticRepo,
      questionRepo,
      assessmentRepo,
      guards
    })
  );
  v1.use(
    createGradingRoutes({
      gradingRepo,
      assessmentRepo,
      courseRepo,
      gradingService,
      storage,
      auditRepo,
      guards
    })
  );
  v1.use(createReconciliationRoutes({ legacyRepo, userRepo, courseRepo, auditRepo }));
  api.use("/v1", v1);

  // Consulta del historico del quiz anterior. Solo lectura y solo docentes:
  // las tres vias de escritura sin autenticar se retiraron (H-029).
  api.use(createLegacyRoutes({ legacyRepo, auditRepo }));

  // Token CSRF también en la raíz de /api: lo usa el panel de /admin/resultados.
  api.get("/csrf", (req, res) => res.json({ csrfToken: req.session.csrfToken }));

  app.use(at("/api"), api);
  app.use(at("/api"), notFoundHandler);

  /* ---------- Estaticos ---------- */
  // Despues de las rutas: servir las vistas como estaticos saltaria la autenticacion.

  app.use(
    basePath || "/",
    express.static(publicDir, {
      // Sin index automatico: la raiz la resuelve la ruta de arriba. Dejarlo en
      // "index.html" haria que un archivo suelto en public/ volviera a
      // publicarse como portada sin pasar por ninguna autenticacion.
      index: false,
      dotfiles: "ignore",
      setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff")
    })
  );

  /* ---------- Errores ---------- */

  app.use(errorHandler(logger));

  return {
    app,
    sessionStore,
    repos: {
      userRepo,
      courseRepo,
      enrollmentRepo,
      tokenRepo,
      questionRepo,
      assessmentRepo,
      attemptRepo,
      legacyRepo,
      auditRepo
    },
    services: { authService, accountService, rosterService, attemptService },
    guards
  };
}

module.exports = { buildApp };
