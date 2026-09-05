"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createTestApp, ADMIN, STUDENT_PASSWORD } = require("../helpers/testApp");
const { createClient } = require("../helpers/client");

/**
 * ITEMS PARAMETRIZADOS — la defensa contra compartir respuestas.
 *
 * La propiedad que estas pruebas verifican: dos estudiantes que reciben la
 * MISMA pregunta del banco ven NUMEROS DISTINTOS. Por eso decir "la B" a un
 * companero no sirve de nada, y por eso la retroalimentacion en vivo es segura
 * aunque alguien mire la pantalla del vecino.
 *
 * Ver EVALUACION_ANTITRAMPAS.md §7.2 (perfiles A1, A4 y A5).
 */
describe("items parametrizados", () => {
  let ctx;
  let teacher;
  let group;
  let assessment;
  let students = [];

  before(async () => {
    ctx = await createTestApp();
    teacher = ctx.repos.userRepo.findByEmail(ADMIN.email);

    const created = ctx.factory.createCourseWithGroup({ teacherId: teacher.id });
    group = created.group;

    // Un banco con UNA sola pregunta paramétrica: así queda claro que la
    // variación viene del generador y no de la selección aleatoria.
    const bank = ctx.repos.questionRepo.createBank({
      courseId: created.course.id,
      name: "Paramétricas"
    });

    const question = ctx.repos.questionRepo.createQuestion({
      bankId: bank.id,
      type: "parametric",
      generatorKey: "fund.negativos",
      difficulty: "medio",
      points: 1
    });

    assessment = ctx.repos.assessmentRepo.create({
      courseId: created.course.id,
      title: "Quiz paramétrico",
      status: "open",
      durationMinutes: 30,
      showFeedback: "immediate",
      createdBy: teacher.id
    });

    ctx.repos.assessmentRepo.setQuestions(assessment.id, [
      { questionId: question.id, points: null }
    ]);

    for (const name of ["Ana Perez", "Luis Diaz", "Carla Soto", "Diego Ruiz"]) {
      const email = `${name.toLowerCase().replace(" ", ".")}@param.co`;
      const student = await ctx.factory.createStudent({ email, fullName: name });
      ctx.factory.enroll(group.id, student.id);
      students.push(student);
    }
  });

  after(() => ctx.close());

  /** Inicia el intento de un estudiante y devuelve su primer item. */
  async function firstItemFor(student) {
    const client = createClient(ctx.app);
    await client.login({ email: student.email, password: STUDENT_PASSWORD });
    const started = await client.startAttempt(assessment.id);
    return { client, attemptId: started.body.attempt.id, item: started.body.attempt.item };
  }

  test("dos estudiantes reciben enunciados con números distintos", async () => {
    const a = await firstItemFor(students[0]);
    const b = await firstItemFor(students[1]);

    assert.notEqual(
      a.item.stem,
      b.item.stem,
      "compartir la respuesta debe ser inútil: los enunciados tienen que diferir"
    );
  });

  test("las opciones tampoco coinciden", async () => {
    const a = await firstItemFor(students[2]);
    const b = await firstItemFor(students[3]);

    const labelsA = a.item.options.map((o) => o.label).sort();
    const labelsB = b.item.options.map((o) => o.label).sort();

    assert.notDeepEqual(labelsA, labelsB);
  });

  test("copiar la respuesta de un companero casi nunca sirve", async () => {
    /**
     * La afirmacion que sostiene la parametrizacion es ESTADISTICA, no
     * absoluta: con un generador de rango finito, dos estudiantes pueden
     * recibir por azar el mismo ejercicio, y entonces copiar si funciona.
     *
     * La version anterior de esta prueba comparaba UN par y exigia que copiar
     * fallara siempre. Fallaba una vez de cada varias corridas —legitimamente—
     * y ese es el peor tipo de prueba: la que enseña a ignorar los fallos.
     * Ver PLAN.md §15, H-050.
     *
     * Se mide sobre muchos pares y se exige que la tasa de exito al copiar
     * quede muy por debajo del azar (1/4 con cuatro opciones).
     */
    const muestras = [];

    for (let i = 0; i < 24; i += 1) {
      const student = await ctx.factory.createStudent({
        email: `copion${i}@prueba.co`,
        fullName: `Estudiante Copion ${i}`
      });
      ctx.factory.enroll(group.id, student.id);
      muestras.push(await firstItemFor(student));
    }

    const claveDe = (entry) => {
      const stored = ctx.repos.attemptRepo
        .listItemsWithAnswers(entry.attemptId)
        .find((i) => i.question_id === entry.item.questionId);
      const options = JSON.parse(stored.options_json);
      return {
        correctKey: stored.correct_key,
        correctLabel: options.find((o) => o.key === stored.correct_key).label
      };
    };

    let pares = 0;
    let copiarFunciona = 0;

    for (let a = 0; a < muestras.length; a += 1) {
      for (let b = a + 1; b < muestras.length; b += 1) {
        pares += 1;

        const claveA = claveDe(muestras[a]);
        const claveB = claveDe(muestras[b]);

        // B marca la etiqueta que era correcta para A, si la tiene.
        const enB = muestras[b].item.options.find((o) => o.label === claveA.correctLabel);
        if (enB && enB.key === claveB.correctKey) copiarFunciona += 1;
      }
    }

    const tasa = copiarFunciona / pares;

    // Se imprime el numero real: la afirmacion "la parametrizacion sirve"
    // tiene que poder comprobarse, no solo pasar.
    console.log(
      `    copiar acierta en ${(tasa * 100).toFixed(1)} % de ${pares} pares ` +
        `(azar con 4 opciones: 25 %)`
    );

    assert.ok(
      tasa < 0.15,
      `copiar acierta en el ${(tasa * 100).toFixed(1)} % de los pares ` +
        `(${copiarFunciona}/${pares}); el azar con 4 opciones seria 25 %`
    );
  });

  test("el enunciado generado nunca sale con la respuesta pegada", async () => {
    const { item, attemptId } = await firstItemFor(students[2]);

    const stored = ctx.repos.attemptRepo
      .listItemsWithAnswers(attemptId)
      .find((i) => i.question_id === item.questionId);

    // Se sirve el item, no debe filtrarse la clave (mismo contrato que C1).
    const payload = JSON.stringify(item);
    assert.ok(!payload.includes("correct_key"));
    assert.ok(!payload.includes(stored.correct_key) || item.options.some((o) => o.key === stored.correct_key));
  });

  test("el item queda persistido con su semilla, para poder reproducirlo", async () => {
    const { item, attemptId } = await firstItemFor(students[3]);

    const stored = ctx.repos.attemptRepo
      .listItemsWithAnswers(attemptId)
      .find((i) => i.question_id === item.questionId);

    assert.ok(stored.seed, "debe guardarse la semilla");
    assert.equal(stored.stem, item.stem, "el enunciado servido es el persistido");

    // Reproducción: el mismo generador con la misma semilla devuelve lo mismo.
    const { generateItem } = require("../../src/services/items/registry");
    const regenerated = generateItem("fund.negativos", stored.seed);
    assert.equal(regenerated.stem, stored.stem, "el item debe ser reproducible meses después");
  });

  test("la calificación funciona sobre items generados", async () => {
    const { client, attemptId, item } = await firstItemFor(students[0]);

    const stored = ctx.repos.attemptRepo
      .listItemsWithAnswers(attemptId)
      .find((i) => i.question_id === item.questionId);

    await client.post(`/api/v1/attempts/${attemptId}/answers`, {
      questionId: item.questionId,
      answerKey: stored.correct_key
    });

    await client.post(`/api/v1/attempts/${attemptId}/submit`);

    const finished = ctx.repos.attemptRepo.findById(attemptId);
    assert.equal(finished.raw_score, 1, "responder bien un item generado debe puntuar");
    assert.equal(finished.answer_grade, 5);
  });

  test("la retroalimentación en vivo no revela la clave de otros", async () => {
    const { client, attemptId, item } = await firstItemFor(students[1]);

    const response = await client.post(`/api/v1/attempts/${attemptId}/answers`, {
      questionId: item.questionId,
      answerKey: item.options[0].key
    });

    // Con show_feedback = immediate sí llega la clave DE ESTE item...
    assert.ok(response.body.feedback, "debe haber retroalimentación inmediata");

    // ...pero es una clave posicional del intento propio (o0, o1...), inútil
    // para otro estudiante porque sus opciones están en otro orden y con
    // otros valores.
    assert.match(String(response.body.feedback.correctKey), /^o\d+$/);
  });
});
