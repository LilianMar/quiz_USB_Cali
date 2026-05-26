const QUESTION_BANK_BY_LEVEL = {
  facil: [
  // ============================================
  // QUIZ NIVEL FACIL - VERSION B (Preguntas 1-15)
  // ============================================
  {
    question: "En la palabra 'trigonometria', el termino 'trigon' proviene del griego y significa:",
    options: ["Circulo", "Angulo", "Triangulo", "Medida"],
    answerIndex: 2,
    explanation: "La palabra trigonometria proviene del griego 'trigonon' (triangulo) y 'metron' (medida)."
  },
  {
    question: "¿Cuantos grados hay en media vuelta (semicircunferencia)?",
    options: ["90°", "180°", "270°", "360°"],
    answerIndex: 1,
    explanation: "Media vuelta corresponde a 180°, que en radianes equivale a π."
  },
  {
    question: "El angulo de 60° expresado en radianes es:",
    options: ["π/6", "π/4", "π/3", "π/2"],
    answerIndex: 2,
    explanation: "Aplicando la conversion 60° × (π/180) = π/3 radianes."
  },
  {
    question: "El valor de cos(0°) es:",
    options: ["0", "1/2", "√2/2", "1"],
    answerIndex: 3,
    explanation: "En el circulo unitario, el punto para 0° es (1,0), y la coordenada x es el coseno."
  },
  {
    question: "En un triangulo rectangulo, la razon coseno se define como:",
    options: ["opuesto / hipotenusa", "adyacente / hipotenusa", "opuesto / adyacente", "adyacente / opuesto"],
    answerIndex: 1,
    explanation: "Por definicion, cos = cateto adyacente dividido entre hipotenusa (regla CAH)."
  },
  {
    question: "El valor de sen(90°) es:",
    options: ["0", "1/2", "1", "√3/2"],
    answerIndex: 2,
    explanation: "En el circulo unitario, 90° corresponde al punto (0,1), por lo que la coordenada y es 1."
  },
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
  },
  {
    question: "El cuadrante IV del plano cartesiano contiene los angulos entre:",
    options: ["0° y 90°", "90° y 180°", "180° y 270°", "270° y 360°"],
    answerIndex: 3,
    explanation: "Por convencion, el cuadrante IV esta entre 270° y 360°."
  },
  {
    question: "Un triangulo rectangulo tiene:",
    options: ["1 cateto y 2 hipotenusas", "2 catetos y 1 hipotenusa", "3 catetos", "2 hipotenusas y 1 cateto"],
    answerIndex: 1,
    explanation: "Un triangulo rectangulo tiene 2 catetos (lados que forman el angulo recto) y 1 hipotenusa."
  },
  {
    question: "¿Cual es el radio del circulo unitario?",
    options: ["0", "1", "π", "2"],
    answerIndex: 1,
    explanation: "El circulo unitario, por definicion, tiene radio igual a 1."
  },
  {
    question: "El valor de tan(0°) es:",
    options: ["0", "1", "Indefinida", "-1"],
    answerIndex: 0,
    explanation: "tan(0°) = sen(0°)/cos(0°) = 0/1 = 0."
  },
  {
    question: "La funcion tangente se puede expresar como:",
    options: ["cos θ / sen θ", "sen θ · cos θ", "sen θ / cos θ", "1 / sen θ"],
    answerIndex: 2,
    explanation: "La identidad de cociente establece que tan θ = sen θ / cos θ."
  },
  {
    question: "La funcion secante (sec) es:",
    options: ["El reciproco del seno", "El reciproco del coseno", "El reciproco de la tangente", "Igual al coseno"],
    answerIndex: 1,
    explanation: "sec θ se define como 1/cos θ."
  },
  {
    question: "Un angulo llano mide:",
    options: ["45°", "90°", "180°", "360°"],
    answerIndex: 2,
    explanation: "Un angulo llano es exactamente 180°, equivalente a media vuelta."
  },
  {
    question: "Si cos θ = 1/2 y θ esta en el primer cuadrante, entonces θ es:",
    options: ["30°", "45°", "60°", "90°"],
    answerIndex: 2,
    explanation: "En el primer cuadrante, cos 60° = 1/2, por eso θ = 60°."
  },
  {
    question: "El angulo de 2π radianes equivale a:",
    options: ["90°", "180°", "270°", "360°"],
    answerIndex: 3,
    explanation: "2π radianes equivalen a una vuelta completa, es decir 360°."
  }
  ],

  medio_alto: [
  // ============================================
  // QUIZ NIVEL MEDIO-ALTO - VERSION B (Preguntas 16-30)
  // ============================================
  {
    question: "¿Cual de los siguientes angulos NO es coterminal con 2π/3?",
    options: ["8π/3", "-4π/3", "14π/3", "5π/3"],
    answerIndex: 3,
    explanation: "Los coterminales difieren por multiplos de 2π. Pero 5π/3 - 2π/3 = π, que NO es multiplo de 2π."
  },
  {
    question: "Si cos θ < 0 y tan θ > 0, entonces θ se encuentra en el:",
    options: ["Cuadrante I", "Cuadrante II", "Cuadrante III", "Cuadrante IV"],
    answerIndex: 2,
    explanation: "Si tan es positivo, sen y cos tienen el mismo signo; si cos es negativo, sen tambien lo es: cuadrante III."
  },
  {
    question: "Si cos θ = 5/13 y θ esta en el primer cuadrante, el valor exacto de sen θ - cos θ es:",
    options: ["7/13", "17/13", "5/12", "1"],
    answerIndex: 0,
    explanation: "Con catetos 5 y 12 e hipotenusa 13 (triangulo 5-12-13): sen = 12/13, cos = 5/13. Resta: 7/13."
  },
  {
    question: "La identidad pitagorica derivada 1 + cot²θ = csc²θ se obtiene a partir de sen²θ + cos²θ = 1 al:",
    options: ["Sumar cot²θ a ambos lados", "Dividir ambos lados entre cos²θ", "Dividir ambos lados entre sen²θ", "Restar 1 a ambos lados"],
    answerIndex: 2,
    explanation: "Al dividir toda la identidad entre sen²θ se obtiene 1 + cot²θ = csc²θ."
  },
  {
    question: "El valor exacto de cos(7π/6) es:",
    options: ["√3/2", "-√3/2", "1/2", "-1/2"],
    answerIndex: 1,
    explanation: "7π/6 esta en el tercer cuadrante con angulo de referencia π/6, donde el coseno es negativo."
  },
  {
    question: "El conjunto de TODAS las soluciones de la ecuacion cos θ = 0 es:",
    options: ["θ = π/2 + 2kπ, k ∈ ℤ", "θ = π/2 + kπ, k ∈ ℤ", "θ = π/2, 3π/2 unicamente", "θ = kπ, k ∈ ℤ"],
    answerIndex: 1,
    explanation: "El coseno se anula cada π unidades (en π/2, 3π/2, 5π/2, ...), por eso θ = π/2 + kπ."
  },
  {
    question: "Si en un triangulo rectangulo se conocen los DOS CATETOS, se puede:",
    options: ["Calcular solo la hipotenusa", "Calcular solo los angulos", "Resolver completamente el triangulo (lados y angulos)", "No se puede determinar nada mas"],
    answerIndex: 2,
    explanation: "Con los dos catetos se halla la hipotenusa por Pitagoras y los angulos agudos con arctan."
  },
  {
    question: "Si cos θ = -1/4, el valor exacto de sen²θ es:",
    options: ["3/4", "15/16", "1/16", "√15/4"],
    answerIndex: 1,
    explanation: "Usando sen²θ + cos²θ = 1, se obtiene sen²θ = 1 - 1/16 = 15/16."
  },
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
  },
  {
    question: "La identidad de angulo doble para el seno establece que sen(2θ) es igual a:",
    options: ["2 sen θ", "sen²θ - cos²θ", "2 sen θ cos θ", "sen θ + cos θ"],
    answerIndex: 2,
    explanation: "La identidad de angulo doble del seno es sen(2θ) = 2 sen θ cos θ."
  },
  {
    question: "Si cos θ = 0 y θ pertenece al intervalo [0, 2π), ¿cuantas soluciones tiene la ecuacion?",
    options: ["1", "2", "3", "4"],
    answerIndex: 1,
    explanation: "En [0, 2π), el coseno se anula en θ = π/2 y θ = 3π/2, asi que hay 2 soluciones."
  },
  {
    question: "Un punto P(x, y) esta en el circulo unitario con y = -√7/4 y x < 0. El valor exacto de x es:",
    options: ["-3/4", "3/4", "-√9/4", "-9/16"],
    answerIndex: 0,
    explanation: "En el circulo unitario, x² = 1 - y² = 1 - 7/16 = 9/16, y como x < 0 entonces x = -3/4."
  },
  {
    question: "Sobre el angulo de depresion, la afirmacion CORRECTA es:",
    options: ["Se mide siempre desde la vertical", "Se mide desde la horizontal hacia abajo", "Es siempre mayor que 90°", "Solo existe para objetos bajo tierra"],
    answerIndex: 1,
    explanation: "El angulo de depresion se mide desde la linea horizontal del observador hacia abajo, hacia el objeto."
  },
  {
    question: "La ecuacion cos²θ + cos θ = 0 tiene en [0, 2π) un total de:",
    options: ["1 solucion", "2 soluciones", "3 soluciones", "4 soluciones"],
    answerIndex: 2,
    explanation: "Factorizando cos θ (cos θ + 1) = 0: cos θ = 0 da π/2 y 3π/2; cos θ = -1 da π. Total: 3 soluciones."
  },
  {
    question: "La expresion (1 - sen θ)(1 + sen θ) se simplifica a:",
    options: ["1", "cos²θ", "sen²θ", "2 cos θ"],
    answerIndex: 1,
    explanation: "Es una diferencia de cuadrados: 1 - sen²θ = cos²θ por la identidad pitagorica."
  },
  {
    question: "El angulo de 300° expresado en radianes es:",
    options: ["3π/4", "5π/3", "7π/6", "5π/4"],
    answerIndex: 1,
    explanation: "Aplicando la conversion: 300° × (π/180) = 300π/180 = 5π/3 radianes."
  }
  ]
};