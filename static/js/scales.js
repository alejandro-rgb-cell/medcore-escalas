export const ESCALAS_CONFIG = {
    GLASGOW: {
        nombre: "Escala de Coma de Glasgow",
        criterios: [
            { nombre: "Apertura Ocular", opciones: [
                { texto: "Espontánea", pts: 4 }, { texto: "A la orden verbal", pts: 3 },
                { texto: "Al estímulo doloroso", pts: 2 }, { texto: "Ninguna", pts: 1 }
            ]},
            { nombre: "Respuesta Verbal", opciones: [
                { texto: "Orientado y conversando", pts: 5 }, { texto: "Desorientado / Confuso", pts: 4 },
                { texto: "Palabras inapropiadas", pts: 3 }, { texto: "Sonidos incomprensibles", pts: 2 },
                { texto: "Ninguna", pts: 1 }
            ]},
            { nombre: "Respuesta Motora", opciones: [
                { texto: "Obedece órdenes", pts: 6 }, { texto: "Localiza el dolor", pts: 5 },
                { texto: "Retirada al dolor", pts: 4 }, { texto: "Flexión anormal (decorticación)", pts: 3 },
                { texto: "Extensión anormal (descerebración)", pts: 2 }, { texto: "Ninguna", pts: 1 }
            ]}
        ],
        evaluar: (pts) => {
            if (pts >= 13) return { interpretacion: "Trauma Leve / Conciencia Normal", riesgo: "VERDE" };
            if (pts >= 9) return { interpretacion: "Trauma Craneal Moderado", riesgo: "AMARILLO" };
            return { interpretacion: "Trauma Grave / Estado de Coma", riesgo: "ROJO" };
        }
    },

    RAMSAY: {
        nombre: "Escala de Sedación de Ramsay",
        criterios: [
            { nombre: "Nivel de Respuesta / Sedación", opciones: [
                { texto: "Nivel 1 - Paciente ansioso, agitado o inquieto", pts: 1 },
                { texto: "Nivel 2 - Cooperador, orientado y tranquilo", pts: 2 },
                { texto: "Nivel 3 - Dormido, responde solo a órdenes verbales", pts: 3 },
                { texto: "Nivel 4 - Dormido, respuesta rápida a luz/sonido fuerte", pts: 4 },
                { texto: "Nivel 5 - Dormido, respuesta perezosa al estímulo doloroso", pts: 5 },
                { texto: "Nivel 6 - Sin respuesta a ningún estímulo (Sedación profunda)", pts: 6 }
            ]}
        ],
        evaluar: (pts) => {
            if (pts === 2 || pts === 3) return { interpretacion: "Sedación Óptima / Objetivo Clínico", riesgo: "VERDE" };
            if (pts === 1 || pts === 4) return { interpretacion: "Agitación Leve o Sedación Moderada", riesgo: "AMARILLO" };
            return { interpretacion: "Sobresedación Crítica / Sin Respuesta", riesgo: "ROJO" };
        }
    },

    RASS: {
        nombre: "Escala de Agitación y Sedación (RASS)",
        criterios: [
            { nombre: "Estado de Agitación / Sedación", opciones: [
                { texto: "+4 Combativo (Violento, peligro inmediato)", pts: 4 },
                { texto: "+3 Muy agitado (Se arranca tubos/catéteres)", pts: 3 },
                { texto: "+2 Agitado (Movimientos frecuentes sin propósito)", pts: 2 },
                { texto: "+1 Inquieto (Ansioso pero sin movimientos agresivos)", pts: 1 },
                { texto: "0 Alerta y tranquilo", pts: 0 },
                { texto: "-1 Somnoliento (Despierta a la voz > 10 seg)", pts: -1 },
                { texto: "-2 Sedación ligera (Contacto visual < 10 seg)", pts: -2 },
                { texto: "-3 Sedación moderada (Movimiento a la voz, sin contacto visual)", pts: -3 },
                { texto: "-4 Sedación profunda (Sin respuesta a voz, responde a estímulo físico)", pts: -4 },
                { texto: "-5 No despertable (Sin respuesta a voz ni estímulo físico)", pts: -5 }
            ]}
        ],
        evaluar: (pts) => {
            if (pts >= -2 && pts <= 0) return { interpretacion: "Rango Objetivo (Alerta o Sedación Ligera)", riesgo: "VERDE" };
            if (pts === 1 || pts === -3) return { interpretacion: "Inquietud o Sedación Moderada", riesgo: "AMARILLO" };
            return { interpretacion: "Agitación Peligrosa o Sedación Profunda", riesgo: "ROJO" };
        }
    },

    BRADEN: {
        nombre: "Escala de Braden (Riesgo de UPP)",
        criterios: [
            { nombre: "Percepción Sensorial", opciones: [
                { texto: "4 - Sin limitaciones", pts: 4 }, { texto: "3 - Ligeramente limitada", pts: 3 },
                { texto: "2 - Muy limitada", pts: 2 }, { texto: "1 - Completamente limitada", pts: 1 }
            ]},
            { nombre: "Exposición a la Humedad", opciones: [
                { texto: "4 - Raramente húmeda", pts: 4 }, { texto: "3 - Ocasionalmente húmeda", pts: 3 },
                { texto: "2 - A menudo húmeda", pts: 2 }, { texto: "1 - Constantemente húmeda", pts: 1 }
            ]},
            { nombre: "Actividad Física", opciones: [
                { texto: "4 - Deambula frecuentemente", pts: 4 }, { texto: "3 - Deambula ocasionalmente", pts: 3 },
                { texto: "2 - En silla", pts: 2 }, { texto: "1 - Encamado", pts: 1 }
            ]},
            { nombre: "Movilidad", opciones: [
                { texto: "4 - Sin limitaciones", pts: 4 }, { texto: "3 - Ligeramente limitada", pts: 3 },
                { texto: "2 - Muy limitada", pts: 2 }, { texto: "1 - Completamente inmóvil", pts: 1 }
            ]},
            { nombre: "Nutrición", opciones: [
                { texto: "4 - Excelente", pts: 4 }, { texto: "3 - Adecuada", pts: 3 },
                { texto: "2 - Probablemente inadecuada", pts: 2 }, { texto: "1 - Muy pobre", pts: 1 }
            ]},
            { nombre: "Roce y Peligro de Lesiones", opciones: [
                { texto: "3 - No existe problema aparente", pts: 3 }, { texto: "2 - Problema potencial", pts: 2 },
                { texto: "1 - Problema existente", pts: 1 }
            ]}
        ],
        evaluar: (pts) => {
            if (pts >= 15) return { interpretacion: "Riesgo Bajo de Úlceras por Presión", riesgo: "VERDE" };
            if (pts >= 13) return { interpretacion: "Riesgo Moderado de UPP", riesgo: "AMARILLO" };
            return { interpretacion: "Riesgo Alto de Úlceras por Presión", riesgo: "ROJO" };
        }
    },

    NORTON: {
        nombre: "Escala de Norton (Riesgo de Escaras)",
        criterios: [
            { nombre: "Estado Físico General", opciones: [
                { texto: "4 - Bueno", pts: 4 }, { texto: "3 - Mediano", pts: 3 },
                { texto: "2 - Regular", pts: 2 }, { texto: "1 - Muy malo", pts: 1 }
            ]},
            { nombre: "Estado Mental", opciones: [
                { texto: "4 - Alerta", pts: 4 }, { texto: "3 - Apático", pts: 3 },
                { texto: "2 - Confuso", pts: 2 }, { texto: "1 - Estuporoso / Comatoso", pts: 1 }
            ]},
            { nombre: "Actividad", opciones: [
                { texto: "4 - Ambulante", pts: 4 }, { texto: "3 - Camina con ayuda", pts: 3 },
                { texto: "2 - Sentado", pts: 2 }, { texto: "1 - Encamado", pts: 1 }
            ]},
            { nombre: "Movilidad", opciones: [
                { texto: "4 - Total", pts: 4 }, { texto: "3 - Disminuida", pts: 3 },
                { texto: "2 - Muy limitada", pts: 2 }, { texto: "1 - Inmóvil", pts: 1 }
            ]},
            { nombre: "Incontinencia", opciones: [
                { texto: "4 - Ninguna", pts: 4 }, { texto: "3 - Ocasional", pts: 3 },
                { texto: "2 - Urinaria o fecal", pts: 2 }, { texto: "1 - Urinaria y fecal", pts: 1 }
            ]}
        ],
        evaluar: (pts) => {
            if (pts > 14) return { interpretacion: "Riesgo Mínimo / Sin Riesgo", riesgo: "VERDE" };
            if (pts >= 12) return { interpretacion: "Riesgo Evidente de Escaras", riesgo: "AMARILLO" };
            return { interpretacion: "Riesgo Muy Alto de Escaras", riesgo: "ROJO" };
        }
    },

    MORSE: {
        nombre: "Escala de Riesgo de Caídas de Morse",
        criterios: [
            { nombre: "Antecedentes de caídas recientes", opciones: [{ texto: "No", pts: 0 }, { texto: "Sí", pts: 25 }] },
            { nombre: "Diagnóstico secundario", opciones: [{ texto: "No", pts: 0 }, { texto: "Sí", pts: 15 }] },
            { nombre: "Ayuda para deambular", opciones: [
                { texto: "Ninguna / Reposo en cama", pts: 0 },
                { texto: "Bastón / Muletas / Andador", pts: 15 },
                { texto: "Se apoya en los muebles", pts: 30 }
            ]},
            { nombre: "Vía venosa / Venoclisis", opciones: [{ texto: "No", pts: 0 }, { texto: "Sí", pts: 20 }] },
            { nombre: "Marcha", opciones: [
                { texto: "Normal / Inmóvil", pts: 0 }, { texto: "Débil", pts: 10 }, { texto: "Alterada / Tambaleante", pts: 20 }
            ]},
            { nombre: "Estado mental", opciones: [
                { texto: "Consciente de sus limitaciones", pts: 0 }, { texto: "Olvida sus limitaciones", pts: 15 }
            ]}
        ],
        evaluar: (pts) => {
            if (pts < 25) return { interpretacion: "Sin Riesgo / Cuidados Básicos", riesgo: "VERDE" };
            if (pts <= 50) return { interpretacion: "Riesgo Moderado de Caída", riesgo: "AMARILLO" };
            return { interpretacion: "Alto Riesgo de Caída (Protocolo Preventivo)", riesgo: "ROJO" };
        }
    },

    EVA: {
        nombre: "Escala Visual Analógica del Dolor (EVA)",
        criterios: [
            { nombre: "Intensidad del Dolor Referida", opciones: [
                { texto: "0 - Sin dolor", pts: 0 }, { texto: "2 - Dolor leve", pts: 2 },
                { texto: "4 - Dolor moderado", pts: 4 }, { texto: "6 - Dolor moderado-intenso", pts: 6 },
                { texto: "8 - Dolor muy intenso", pts: 8 }, { texto: "10 - Máximo dolor imaginable", pts: 10 }
            ]}
        ],
        evaluar: (pts) => {
            if (pts <= 3) return { interpretacion: "Dolor Leve / Controlado", riesgo: "VERDE" };
            if (pts <= 6) return { interpretacion: "Dolor Moderado (Requiere Analgesia)", riesgo: "AMARILLO" };
            return { interpretacion: "Dolor Severo / Urgencia Álgica", riesgo: "ROJO" };
        }
    }
};