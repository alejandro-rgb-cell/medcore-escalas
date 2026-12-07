let chartRiesgosInstance = null;
let chartEscalasInstance = null;

export function mostrarToast(mensaje) {
    const t = document.getElementById('toast');
    t.innerText = mensaje;
    t.style.display = 'block';
    setTimeout(() => { t.style.display = 'none'; }, 3000);
}

export function renderizarGraficos(datos) {
    const verdes = datos.filter(d => d.nivel_riesgo === 'VERDE').length;
    const amarillos = datos.filter(d => d.nivel_riesgo === 'AMARILLO').length;
    const rojos = datos.filter(d => d.nivel_riesgo === 'ROJO').length;

    const ctxRiesgo = document.getElementById('chart-riesgos');
    if (ctxRiesgo) {
        if (chartRiesgosInstance) chartRiesgosInstance.destroy();
        chartRiesgosInstance = new Chart(ctxRiesgo, {
            type: 'doughnut',
            data: {
                labels: ['Normal / Leve (Verde)', 'Moderado (Amarillo)', 'Crítico / Alto (Rojo)'],
                datasets: [{
                    data: [verdes, amarillos, rojos],
                    backgroundColor: ['#16a34a', '#d97706', '#dc2626'],
                    borderWidth: 2
                }]
            },
            options: { responsive: true, maintainAspectRatio: false }
        });
    }

    const codigos = ['GLASGOW', 'RAMSAY', 'RASS', 'BRADEN', 'NORTON', 'MORSE', 'EVA'];
    const conteos = codigos.map(c => datos.filter(d => d.escala_codigo === c).length);

    const ctxEscalas = document.getElementById('chart-escalas');
    if (ctxEscalas) {
        if (chartEscalasInstance) chartEscalasInstance.destroy();
        chartEscalasInstance = new Chart(ctxEscalas, {
            type: 'bar',
            data: {
                labels: codigos,
                datasets: [{
                    label: 'Evaluaciones realizadas',
                    data: conteos,
                    backgroundColor: '#0f766e',
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
            }
        });
    }
}

export function renderizarTablasHistorial(datos) {
    document.getElementById('kpi-eval').innerText = datos.length;
    document.getElementById('kpi-rojo').innerText = datos.filter(d => d.nivel_riesgo === 'ROJO').length;
    document.getElementById('kpi-amarillo').innerText = datos.filter(d => d.nivel_riesgo === 'AMARILLO').length;

    document.getElementById('tbody-historial').innerHTML = datos.map(d => `
        <tr>
            <td>#${d.id_evaluacion}</td>
            <td>${d.fecha}</td>
            <td>${d.ci_documento}</td>
            <td><strong>${d.paciente}</strong><br><small style="color:#64748b">${d.cama_sala}</small></td>
            <td><strong>${d.escala_codigo}</strong></td>
            <td><strong>${d.puntaje_total}</strong></td>
            <td><span class="badge ${d.nivel_riesgo}">${d.interpretacion}</span></td>
            <td>
                <button class="btn-sm btn-hist" onclick="window.verFicha(${d.id_evaluacion})">Ver / PDF</button>
                <button class="btn-sm btn-del" onclick="window.borrarEval(${d.id_evaluacion})">✖</button>
            </td>
        </tr>
    `).join('');

    document.getElementById('tbody-recientes').innerHTML = datos.slice(0, 5).map(d => `
        <tr>
            <td>${d.fecha}</td>
            <td>${d.cama_sala}</td>
            <td><strong>${d.paciente}</strong></td>
            <td>${d.escala_codigo}</td>
            <td><strong>${d.puntaje_total}</strong></td>
            <td><span class="badge ${d.nivel_riesgo}">${d.interpretacion}</span></td>
        </tr>
    `).join('');
}

export function renderizarPacientes(lista) {
    document.getElementById('kpi-pac').innerText = lista.length;
    document.getElementById('tbody-pacientes').innerHTML = lista.map(p => `
        <tr>
            <td>#${p.id_paciente}</td>
            <td>${p.ci_documento}</td>
            <td><strong>${p.nombre_completo}</strong></td>
            <td>${p.edad} años (${p.sexo})</td>
            <td>${p.cama_sala}</td>
            <td>${p.diagnostico_ingreso || '-'}</td>
            <td><strong>${p.total_eval}</strong></td>
            <td>
                <button class="btn-sm btn-hist" onclick="window.verHistorialPaciente('${p.ci_documento}')">Historial</button>
                <button class="btn-sm btn-edit" onclick="window.abrirEditarPaciente(${p.id_paciente})">Editar</button>
                <button class="btn-sm btn-del" onclick="window.borrarPaciente(${p.id_paciente})">✖</button>
            </td>
        </tr>
    `).join('');
}

export function renderizarCatalogoEscalas(catalogo) {
    document.getElementById('grid-catalogo-escalas').innerHTML = catalogo.map(c => `
        <div class="card">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.5rem;">
                <h3 style="color:#0f766e;">${c.nombre_oficial}</h3>
                <span class="badge VERDE">${c.rango_texto}</span>
            </div>
            <small style="color:#0284c7; font-weight:600;">Área: ${c.area_clinica} (${c.codigo})</small>
            <p style="margin-top:0.65rem; color:#475569; font-size:0.9rem; line-height:1.5;">${c.descripcion}</p>
        </div>
    `).join('');
}