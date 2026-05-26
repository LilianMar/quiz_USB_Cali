const QUESTION_BANK_BY_LEVEL = {
  facil: [
  // ============================================
  // QUIZ NIVEL FACIL (Preguntas 1-15)
  // ============================================
  {
    question: "¿Que significa la palabra 'trigonometria'?",
    options: ["Medida del tiempo", "Medida de triangulos", "Medida de circulos", "Medida de angulos"],
    answerIndex: 1,
    explanation: "La trigonometria estudia las relaciones entre los lados y angulos de los triangulos."
  },
  {
    question: "¿Cuantos radianes hay en una circunferencia completa?",
    options: ["π", "180", "2π", "360"],
    answerIndex: 2,
    explanation: "Una vuelta completa equivale a 360°, y en radianes eso corresponde a 2π."
  },
  {
    question: "El angulo de 90° expresado en radianes es:",
    options: ["π", "π/2", "π/3", "2π"],
    answerIndex: 1,
    explanation: "Si 180° = π, entonces 90° es la mitad, es decir π/2."
  },
  {
    question: "El valor de sen(0°) es:",
    options: ["0", "1", "1/2", "√2/2"],
    answerIndex: 0,
    explanation: "En el circulo unitario, el punto para 0° es (1,0), y la coordenada y es el seno."
  },
  {
    question: "En un triangulo rectangulo, la razon seno se define como:",
    options: ["adyacente / hipotenusa", "opuesto / hipotenusa", "opuesto / adyacente", "hipotenusa / opuesto"],
    answerIndex: 1,
    explanation: "Por definicion, sen = cateto opuesto dividido entre hipotenusa."
  },
  {
    question: "El valor de cos(90°) es:",
    options: ["1", "0", "-1", "1/2"],
    answerIndex: 1,
    explanation: "En el circulo unitario, 90° apunta al eje y, por lo que la coordenada x es 0."
  },
  {
    question: "El cuadrante II del plano cartesiano contiene los angulos entre:",
    options: ["0° y 90°", "90° y 180°", "180° y 270°", "270° y 360°"],
    answerIndex: 1,
    explanation: "Por convencion, el cuadrante II esta entre 90° y 180°."
  },
  {
    question: "En un triangulo rectangulo, la HIPOTENUSA es:",
    options: ["Cualquiera de los catetos", "El lado mas corto", "El lado opuesto al angulo recto", "El lado adyacente al angulo recto"],
    answerIndex: 2,
    explanation: "La hipotenusa siempre es el lado opuesto al angulo recto y el mas largo del triangulo."
  },
  {
    question: "La ecuacion del circulo unitario es:",
    options: ["x + y = 1", "x² + y² = 1", "x² - y² = 1", "x² + y² = 2"],
    answerIndex: 1,
    explanation: "En el circulo unitario, cualquier punto cumple x² + y² = 1."
  },
  {
    question: "El valor de tan(45°) es:",
    options: ["0", "1/2", "1", "√3"],
    answerIndex: 2,
    explanation: "En un triangulo 45°-45°-90°, los catetos son iguales, asi que tan = opuesto/adyacente = 1."
  },
  {
    question: "¿Cual de las siguientes es la identidad pitagorica fundamental?",
    options: ["sen θ + cos θ = 1", "sen²θ + cos²θ = 1", "sen²θ - cos²θ = 1", "tan²θ + 1 = 1"],
    answerIndex: 1,
    explanation: "La identidad basica del circulo unitario es sen²θ + cos²θ = 1."
  },
  {
    question: "La funcion cosecante (csc) es:",
    options: ["El reciproco del coseno", "El reciproco del seno", "El reciproco de la tangente", "Igual al seno"],
    answerIndex: 1,
    explanation: "csc θ se define como 1/sen θ."
  },
  {
    question: "Un angulo recto mide:",
    options: ["45°", "60°", "90°", "180°"],
    answerIndex: 2,
    explanation: "Un angulo recto es exactamente 90°."
  },
  {
    question: "Si sen θ = 1/2 y θ esta en el primer cuadrante, entonces θ es:",
    options: ["30°", "45°", "60°", "90°"],
    answerIndex: 0,
    explanation: "En el primer cuadrante, sen 30° = 1/2, por eso θ = 30°."
  },
  {
    question: "El angulo de π radianes equivale a:",
    options: ["90°", "180°", "270°", "360°"],
    answerIndex: 1,
    explanation: "π radianes equivalen a media vuelta, es decir 180°."
  }
  ],

  medio_alto: [
  // ============================================
  // QUIZ NIVEL MEDIO-ALTO (Preguntas 16-30)
  // ============================================
  {
    question: "¿Cual de los siguientes angulos NO es coterminal con 7π/4?",
    options: ["-π/4", "15π/4", "-9π/4", "5π/4"],
    answerIndex: 3,
    explanation: "Los angulos coterminales difieren por multiples de 2π; 5π/4 no coincide con 7π/4 al sumar o restar 2π."
  },
  {
    question: "Si sen θ > 0 y tan θ < 0, entonces θ se encuentra en el:",
    options: ["Cuadrante I", "Cuadrante II", "Cuadrante III", "Cuadrante IV"],
    answerIndex: 1,
    explanation: "Si sen es positivo y tan es negativo, cos debe ser negativo, lo que ubica al angulo en el cuadrante II."
  },
  {
    question: "Si tan θ = 3/4 y θ esta en el primer cuadrante, el valor exacto de sen θ + cos θ es:",
    options: ["1", "5/7", "7/5", "7/12"],
    answerIndex: 2,
    explanation: "Con catetos 3 y 4, la hipotenusa es 5; entonces sen = 3/5 y cos = 4/5, por eso la suma es 7/5."
  },
  {
    question: "La identidad pitagorica derivada 1 + tan²θ = sec²θ se obtiene a partir de sen²θ + cos²θ = 1 al:",
    options: ["Sumar 1 a ambos lados", "Dividir ambos lados entre sen²θ", "Dividir ambos lados entre cos²θ", "Multiplicar ambos lados por sec²θ"],
    answerIndex: 2,
    explanation: "Al dividir toda la identidad entre cos²θ se obtiene 1 + tan²θ = sec²θ."
  },
  {
    question: "El valor exacto de sen(5π/3) es:",
    options: ["√3/2", "-√3/2", "1/2", "-1/2"],
    answerIndex: 1,
    explanation: "5π/3 esta en el cuarto cuadrante y su angulo de referencia es π/3, donde el seno es negativo."
  },
  {
    question: "El conjunto de TODAS las soluciones de la ecuacion tan θ = 1 es:",
    options: ["θ = π/4 + 2kπ, k ∈ ℤ", "θ = π/4 + kπ, k ∈ ℤ", "θ = π/4, 5π/4 unicamente", "θ = π/4 + k(π/2), k ∈ ℤ"],
    answerIndex: 1,
    explanation: "La tangente se repite cada π, por eso todas las soluciones son π/4 + kπ."
  },
  {
    question: "Para resolver completamente un triangulo rectangulo, los datos MINIMOS que se deben conocer son:",
    options: ["Solo los tres angulos", "Solo un lado y el angulo recto", "Un angulo agudo y un lado, o dos lados", "Solo dos angulos agudos"],
    answerIndex: 2,
    explanation: "Con un angulo agudo y un lado, o con dos lados, se puede determinar todo el triangulo."
  },
  {
    question: "Si sen θ = 1/3, el valor exacto de cos²θ es:",
    options: ["2/3", "1/9", "8/9", "√8/9"],
    answerIndex: 2,
    explanation: "Usando sen²θ + cos²θ = 1, se obtiene cos²θ = 1 - 1/9 = 8/9."
  },
  {
    question: "La expresion cos²θ - sen²θ es equivalente a:",
    options: ["Una identidad fundamental", "1 - 2 sen²θ", "2 cos²θ - 2", "-1"],
    answerIndex: 1,
    explanation: "Como sen²θ = 1 - cos²θ, al reemplazar se obtiene cos²θ - sen²θ = 1 - 2 sen²θ."
  },
  {
    question: "¿Cual de las siguientes igualdades NO es una identidad trigonometrica?",
    options: ["sen²θ + cos²θ = 1", "sec θ = 1/cos θ", "sen θ = 1/2", "tan θ = sen θ/cos θ"],
    answerIndex: 2,
    explanation: "Las otras son identidades validas para todo θ; sen θ = 1/2 solo es cierto para algunos angulos."
  },
  {
    question: "Un punto P(x, y) esta en el circulo unitario con x = -2/3 e y > 0. El valor exacto de y es:",
    options: ["√5/3", "5/9", "√3/2", "1/3"],
    answerIndex: 0,
    explanation: "En el circulo unitario, y² = 1 - x² = 1 - 4/9 = 5/9, y como y > 0 entonces y = √5/3."
  },
  {
    question: "La afirmacion CORRECTA sobre los angulos de elevacion y depresion es:",
    options: ["Ambos se miden desde la vertical", "El de elevacion se mide desde el suelo, el de depresion desde el techo", "Ambos se miden desde la horizontal", "El de elevacion es siempre mayor que el de depresion"],
    answerIndex: 2,
    explanation: "Ambos angulos se miden respecto a una linea horizontal de referencia."
  },
  {
    question: "La ecuacion sen²θ - sen θ = 0 tiene en [0, 2π) un total de:",
    options: ["1 solucion", "2 soluciones", "3 soluciones", "4 soluciones"],
    answerIndex: 2,
    explanation: "Factorizando sen θ (sen θ - 1) = 0 salen sen θ = 0 y sen θ = 1; en [0, 2π) hay 3 soluciones."
  },
  {
    question: "La expresion (sec θ + tan θ)(sec θ - tan θ) se simplifica a:",
    options: ["0", "1", "sec²θ + tan²θ", "2 sec θ"],
    answerIndex: 1,
    explanation: "Es una diferencia de cuadrados: sec²θ - tan²θ = 1 por la identidad sec²θ = 1 + tan²θ."
  },
  {
    question: "El angulo de 225° expresado en radianes es:",
    options: ["3π/4", "5π/4", "7π/4", "4π/5"],
    answerIndex: 1,
    explanation: "225° = 180° + 45°; en radianes eso es π + π/4 = 5π/4."
  }
  ]
};
