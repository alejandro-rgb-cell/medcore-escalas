import { ESCALAS_CONFIG } from './scales.js';
import { API } from './api.js';
import {
    mostrarToast,
    renderizarTablasHistorial,
    renderizarPacientes,
    renderizarGraficos,
    renderizarCatalogoEscalas
} from './ui.js';

let escalaSeleccionada = 'GLASGOW';
let resultadoCalculado = { puntaje: 0, interpretacion: '', riesgo: 'VERDE', detalles: [] };
let cacheEvaluaciones = [];
let fichaActualId = null;
let timerFiltroLog = null;

let metodoPagoActual = 'QR_SIMPLE';
let qrReferenciaActual = '';
let debeRecargarAlCerrarRecibo = false;

window.cambiarSeccion = async (id, btn) => {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    const sec = document.getElementById(`sec-${id}`);
    if (sec) sec.classList.add('active');
    if (btn) btn.classList.add('active');

    const titulos = {
        panel: 'Panel General',
        calculadora: 'Calculadora de Escalas Clínicas',
        historial: 'Historial y Filtros',
        pacientes: 'Gestión de Pacientes (CRUD)',
        guia: 'Catálogo Oficial de Escalas Clínicas',
        suscripcion: 'Mi Suscripción y Comprobantes',
        usuarios: 'Administración de Usuarios y Planes',
        auditoria: 'Logs de Auditoría del Sistema (.txt)',
        ceo: 'Panel Ejecutivo y Financiero (CEO)'
    };
    const tituloActual = titulos[id] || 'MedCore';
    document.getElementById('titulo-vista').innerText = tituloActual;

    try {
        await API.registrarActividad('NAVEGACION', 'ABRIR_SECCION', `Ingresó a la sección: ${tituloActual}`);
    } catch (err) {
        console.error('Error registrando navegación:', err);
    }

    window.refrescarHistorial();
    cargarListaPacientes();
    if (id === 'guia') cargarGuiaEscalas();
    if (id === 'suscripcion') cargarMisPagos();
    if (id === 'usuarios') cargarTablaUsuariosAdmin();
    if (id === 'auditoria') window.cargarLogsTxt();
    if (id === 'ceo') cargarPanelCeo();
};

// ============================================================================
// CALCULADORA DE ESCALAS
// ============================================================================

window.seleccionarEscala = (codigo, btn) => {
    escalaSeleccionada = codigo;
    document.querySelectorAll('.pill-btn').forEach(p => p.classList.remove('active'));
    if (btn) btn.classList.add('active');
    construirFormularioEscala(codigo);
};

function construirFormularioEscala(codigo) {
    const cont = document.getElementById('contenedor-criterios');
    if (!cont) return;
    const config = ESCALAS_CONFIG[codigo];
    cont.innerHTML = config.criterios.map(crit => `
        <div class="form-group">
            <label>${crit.nombre}</label>
            <select class="select-criterio" data-criterio="${crit.nombre}" onchange="window.recalcular()">
                ${crit.opciones.map(op => `<option value="${op.pts}" data-texto="${op.texto}">${op.texto} (${op.pts} pts)</option>`).join('')}
            </select>
        </div>
    `).join('');
    window.recalcular();
}

window.recalcular = () => {
    const config = ESCALAS_CONFIG[escalaSeleccionada];
    const selects = document.querySelectorAll('.select-criterio');
    if (!selects.length) return;
    let suma = 0;
    let detalles = [];

    selects.forEach(sel => {
        const pts = parseInt(sel.value);
        const opcion = sel.options[sel.selectedIndex].dataset.texto;
        suma += pts;
        detalles.push({ criterio: sel.dataset.criterio, opcion, puntos: pts });
    });

    const evalRes = config.evaluar(suma);
    resultadoCalculado = { puntaje: suma, ...evalRes, detalles };

    document.getElementById('lbl-escala').innerText = config.nombre;
    document.getElementById('lbl-puntaje').innerText = suma;
    document.getElementById('lbl-interpretacion').innerText = evalRes.interpretacion;
    document.getElementById('lbl-resumen-criterios').innerText = detalles.map(d => `${d.criterio}: ${d.puntos} pts`).join(' | ');
    document.getElementById('box-alerta').className = `score-banner ${evalRes.riesgo}`;
};

window.autocompletarPaciente = async () => {
    const ci = document.getElementById('in-ci').value.trim();
    if (!ci) return;
    const pac = await API.buscarPaciente(ci);
    if (pac.encontrado) {
        document.getElementById('in-nombre').value = pac.nombre_completo;
        document.getElementById('in-fnac').value = pac.fecha_nacimiento;
        document.getElementById('in-sexo').value = pac.sexo;
        document.getElementById('in-cama').value = pac.cama_sala;
        document.getElementById('in-diag').value = pac.diagnostico_ingreso || '';
        mostrarToast("Paciente encontrado en SQL Server");
        API.registrarActividad('PACIENTES', 'CONSULTAR_CI', `Consultó paciente existente CI: ${ci} (${pac.nombre_completo})`);
    } else {
        API.registrarActividad('PACIENTES', 'CONSULTAR_CI', `Buscó CI ${ci} (Paciente nuevo)`);
    }
};

window.registrarEvaluacion = async () => {
    const ci = document.getElementById('in-ci').value.trim();
    const nombre = document.getElementById('in-nombre').value.trim();
    if (!ci || !nombre) { alert("Ingrese CI y Nombre del paciente."); return; }

    const payload = {
        ci, nombre,
        fecha_nacimiento: document.getElementById('in-fnac').value,
        sexo: document.getElementById('in-sexo').value,
        cama_sala: document.getElementById('in-cama').value,
        diagnostico_ingreso: document.getElementById('in-diag').value,
        observaciones: document.getElementById('in-obs').value,
        escala: escalaSeleccionada,
        ...resultadoCalculado
    };

    const res = await API.guardarEvaluacion(payload);
    if (res.ok) {
        document.getElementById('in-obs').value = '';
        mostrarToast("Evaluación guardada y auditada");
        window.cambiarSeccion('historial', document.querySelectorAll('.nav-btn')[2]);
    } else {
        const err = await res.json();
        alert(err.mensaje || "Error al guardar");
        if (res.status === 403) window.location.reload();
    }
};

// ============================================================================
// PASARELA DE PAGO SANDBOX (QR SIMPLE / TARJETA / TRANSFERENCIA) Y RECIBO
// ============================================================================

window.abrirModalPago = (planCodigo, precio) => {
    document.getElementById('pago-plan-codigo').value = planCodigo;
    const nombrePlan = planCodigo === 'PLAN_ANUAL' ? 'Plan Institucional Anual (365 días)' : 'Plan Profesional Mensual (30 días)';
    document.getElementById('pago-subtitulo').innerText = `${nombrePlan} — Total: Bs. ${Number(precio).toFixed(2)}`;
    document.getElementById('btn-confirmar-pago').innerText = `Confirmar Pago (Bs. ${Number(precio).toFixed(2)})`;

    qrReferenciaActual = 'QR-' + Math.random().toString(36).substring(2, 10).toUpperCase();
    document.getElementById('lbl-qr-ref').innerText = `Referencia QR: ${qrReferenciaActual}`;
    const qrData = encodeURIComponent(`MEDCORE|${planCodigo}|BS:${precio}|REF:${qrReferenciaActual}`);
    document.getElementById('img-qr-pago').src = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${qrData}`;

    document.getElementById('modal-pago').style.display = 'flex';
};

window.cambiarMetodoPago = (metodo, btn) => {
    metodoPagoActual = metodo;
    document.querySelectorAll('.pay-tab').forEach(t => t.classList.remove('active'));
    if (btn) btn.classList.add('active');

    ['QR_SIMPLE', 'TARJETA', 'TRANSFERENCIA'].forEach(m => {
        document.getElementById(`panel-metodo-${m}`).style.display = m === metodo ? 'block' : 'none';
    });
};

window.confirmarPagoModal = async (e) => {
    e.preventDefault();
    const plan = document.getElementById('pago-plan-codigo').value;
    const titular_factura = document.getElementById('pago-titular').value.trim();
    const nit_ci_factura = document.getElementById('pago-nit').value.trim();

    let payload = {
        plan,
        metodo_pago: metodoPagoActual,
        titular_factura,
        nit_ci_factura
    };

    if (metodoPagoActual === 'QR_SIMPLE') {
        payload.referencia_pago = qrReferenciaActual;
    } else if (metodoPagoActual === 'TARJETA') {
        const num = document.getElementById('pago-tarjeta-num').value.replace(/\s+/g, '');
        const exp = document.getElementById('pago-tarjeta-exp').value.trim();
        const cvv = document.getElementById('pago-tarjeta-cvv').value.trim();
        if (num.length < 13 || !exp || cvv.length < 3) {
            alert("Completa correctamente los datos de la tarjeta.");
            return;
        }
        payload.ultimos4 = num.slice(-4);
    } else if (metodoPagoActual === 'TRANSFERENCIA') {
        const ref = document.getElementById('pago-trans-ref').value.trim();
        if (!ref) {
            alert("Ingresa el número de comprobante de la transferencia.");
            return;
        }
        payload.referencia_pago = ref;
    }

    const res = await API.pagarPlan(payload);
    const data = await res.json();
    if (res.ok) {
        document.getElementById('modal-pago').style.display = 'none';
        debeRecargarAlCerrarRecibo = true;
        mostrarModalRecibo(data.recibo);
    } else {
        alert(data.mensaje || "No se pudo procesar el pago.");
    }
};

function mostrarModalRecibo(r) {
    document.getElementById('contenido-recibo').innerHTML = `
        <p><strong>Código Transacción:</strong> ${r.codigo_transaccion}</p>
        <p><strong>Fecha y Hora:</strong> ${r.fecha}</p>
        <p><strong>Titular / Razón Social:</strong> ${r.titular}</p>
        <p><strong>NIT / CI:</strong> ${r.nit_ci}</p>
        <hr style="margin:0.65rem 0; border:none; border-top:1px solid #e2e8f0;">
        <p><strong>Plan Adquirido:</strong> ${r.plan}</p>
        <p><strong>Método de Pago:</strong> ${r.metodo_pago} (${r.referencia})</p>
        <p><strong>Vigente hasta:</strong> ${r.vigente_hasta}</p>
        <div style="margin-top:0.85rem; padding:0.75rem; background:#dcfce7; color:#15803d; border-radius:8px; display:flex; justify-content:space-between;">
            <strong>TOTAL PAGADO:</strong>
            <strong style="font-size:1.15rem;">Bs. ${Number(r.monto).toFixed(2)}</strong>
        </div>
    `;
    document.getElementById('modal-recibo').style.display = 'flex';
}

window.imprimirReciboPago = () => {
    const contenido = document.getElementById('contenido-recibo')?.innerHTML;
    if (!contenido) return;

    Promise.resolve(
        API.registrarActividad('PAGOS', 'IMPRIMIR_RECIBO', 'Imprimió o guardó en PDF su comprobante de suscripción')
    ).catch(() => {});

    let iframe = document.getElementById('iframe-print-recibo');
    if (iframe) iframe.remove();

    iframe = document.createElement('iframe');
    iframe.id = 'iframe-print-recibo';
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '0';
    iframe.style.width = '800px';
    iframe.style.height = '600px';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(`
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="UTF-8">
            <title>Comprobante de Pago - MedCore</title>
            <style>
                @page { margin: 18mm; }
                * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                body {
                    font-family: 'Segoe UI', Arial, sans-serif;
                    color: #0f172a;
                    margin: 0;
                    padding: 0;
                }
                .recibo-box {
                    max-width: 650px;
                    margin: 0 auto;
                    border: 1px solid #cbd5e1;
                    border-radius: 10px;
                    padding: 28px;
                }
                .recibo-header {
                    border-bottom: 2px solid #0284c7;
                    padding-bottom: 12px;
                    margin-bottom: 18px;
                }
                .recibo-header h2 {
                    margin: 0 0 4px 0;
                    color: #0284c7;
                    font-size: 20px;
                }
                .recibo-header p {
                    margin: 0;
                    color: #64748b;
                    font-size: 13px;
                }
                .recibo-body p {
                    margin: 8px 0;
                    font-size: 14px;
                    line-height: 1.45;
                }
                .recibo-footer {
                    margin-top: 22px;
                    padding-top: 12px;
                    border-top: 1px dashed #cbd5e1;
                    text-align: center;
                    font-size: 12px;
                    color: #64748b;
                }
            </style>
        </head>
        <body>
            <div class="recibo-box">
                <div class="recibo-header">
                    <h2>MedCore — Comprobante de Suscripción</h2>
                    <p>Documento generado electrónicamente</p>
                </div>
                <div class="recibo-body">
                    ${contenido}
                </div>
                <div class="recibo-footer">
                    Gracias por confiar en MedCore. Conserve este comprobante como respaldo de su pago.
                </div>
            </div>
        </body>
        </html>
    `);
    doc.close();

    setTimeout(() => {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
    }, 250);
};

window.cerrarReciboYRecargar = () => {
    document.getElementById('modal-recibo').style.display = 'none';
    if (debeRecargarAlCerrarRecibo) {
        window.location.reload();
    }
};

async function cargarMisPagos() {
    const tbody = document.getElementById('tbody-mis-pagos');
    if (!tbody) return;
    const pagos = await API.obtenerMisPagos();
    tbody.innerHTML = pagos.length ? pagos.map(p => `
        <tr>
            <td><strong>${p.codigo_transaccion}</strong></td>
            <td>${p.fecha}</td>
            <td>${p.plan_adquirido}</td>
            <td><strong>Bs. ${p.monto.toFixed(2)}</strong></td>
            <td>${p.metodo_pago}<br><small style="color:#64748b">${p.referencia_pago}</small></td>
            <td>${p.vigente_hasta}</td>
            <td><button class="btn-sm btn-hist" onclick='window.verReciboGuardado(${JSON.stringify(p)})'>Ver Recibo</button></td>
        </tr>
    `).join('') : '<tr><td colspan="7" style="text-align:center; color:#64748b;">Aún no tienes pagos registrados.</td></tr>';
}

window.verReciboGuardado = (p) => {
    debeRecargarAlCerrarRecibo = false;
    mostrarModalRecibo({
        codigo_transaccion: p.codigo_transaccion,
        fecha: p.fecha,
        titular: p.titular_factura,
        nit_ci: p.nit_ci_factura,
        plan: p.plan_adquirido,
        metodo_pago: p.metodo_pago,
        referencia: p.referencia_pago,
        vigente_hasta: p.vigente_hasta,
        monto: p.monto
    });
};

// ============================================================================
// VISOR Y DESCARGA DE AUDITORÍA .TXT (ADMIN Y CEO)
// ============================================================================

window.cargarLogsTxt = async () => {
    const selArchivo = document.getElementById('log-archivo');
    if (!selArchivo) return;

    const archivoActual = selArchivo.value;
    const nivel = document.getElementById('log-nivel').value;
    const q = document.getElementById('log-q').value;

    const data = await API.obtenerLogsTxt(archivoActual, nivel, q);

    if (data.archivos && data.archivos.length) {
        selArchivo.innerHTML = data.archivos.map(a =>
            `<option value="${a}" ${a === data.seleccionado ? 'selected' : ''}>${a}</option>`
        ).join('');
    }

    const visor = document.getElementById('visor-log-txt');
    if (!data.lineas || !data.lineas.length) {
        visor.innerHTML = '<div style="color:#94a3b8;">No hay registros que coincidan con el filtro.</div>';
        return;
    }

    visor.innerHTML = data.lineas.map(linea => {
        let clase = 'log-INFO';
        if (linea.includes('[CRITICO')) clase = 'log-CRITICO';
        else if (linea.includes('[ADVERTENCIA')) clase = 'log-ADVERTENCIA';
        return `<div class="log-line ${clase}">${linea}</div>`;
    }).join('');
};

window.descargarTxtActual = () => {
    const archivo = document.getElementById('log-archivo')?.value;
    if (!archivo) { alert("No hay archivo .txt disponible todavía."); return; }
    window.location.href = `/api/auditoria/descargar/${encodeURIComponent(archivo)}`;
};

// ============================================================================
// GESTIÓN DE USUARIOS (ADMIN / CEO) Y PANEL CEO
// ============================================================================

async function cargarTablaUsuariosAdmin() {
    const tbody = document.getElementById('tbody-usuarios-admin');
    if (!tbody) return;
    const usuarios = await API.obtenerUsuariosAdmin();
    tbody.innerHTML = usuarios.map(u => `
        <tr>
            <td><strong>${u.username}</strong></td>
            <td>${u.nombre_completo}<br><small style="color:#64748b">${u.servicio}</small></td>
            <td><span class="badge ${u.rol === 'CEO' ? 'VERDE' : (u.rol === 'ADMIN' ? 'AMARILLO' : '')}">${u.rol}</span></td>
            <td><strong>${u.tipo_plan}</strong></td>
            <td>${u.rol === 'USUARIO_COMUN' ? (u.dias_restantes > 0 ? u.dias_restantes + ' días (' + u.fecha_expiracion + ')' : 'Vencido') : 'Ilimitado'}</td>
            <td><span class="badge ${u.estado === 'ACTIVO' ? 'VERDE' : 'ROJO'}">${u.estado}</span></td>
            <td>
                ${u.rol === 'USUARIO_COMUN' ? `
                    <button class="btn-sm btn-hist" onclick="window.cambiarPlanUsuario(${u.id_usuario}, 'EXTENDER_FREE')">+7d Free</button>
                    <button class="btn-sm btn-edit" onclick="window.cambiarPlanUsuario(${u.id_usuario}, 'ACTIVAR_PAGO')">Plan Pago</button>
                    <button class="btn-sm btn-del" onclick="window.cambiarPlanUsuario(${u.id_usuario}, 'EXPIRAR_AHORA')">Expirar</button>
                ` : '<small style="color:#64748b">Sin restricción</small>'}
            </td>
        </tr>
    `).join('');
}

window.crearUsuarioAdmin = async (e) => {
    e.preventDefault();
    const res = await API.crearUsuarioAdmin({
        nombre_completo: document.getElementById('new-u-nombre').value.trim(),
        username: document.getElementById('new-u-user').value.trim(),
        password: document.getElementById('new-u-pass').value.trim(),
        rol: document.getElementById('new-u-rol').value,
        matricula: document.getElementById('new-u-mat').value.trim(),
        servicio: document.getElementById('new-u-serv').value.trim(),
        dias_prueba: document.getElementById('new-u-dias').value
    });
    if (res.ok) {
        mostrarToast("Usuario creado y auditado");
        e.target.reset();
        cargarTablaUsuariosAdmin();
    } else {
        const err = await res.json();
        alert("Error: " + err.mensaje);
    }
};

window.cambiarPlanUsuario = async (idUsr, accion) => {
    await API.actualizarPlanUsuario(idUsr, accion, 7);
    mostrarToast("Estado de plan actualizado");
    cargarTablaUsuariosAdmin();
};

async function cargarPanelCeo() {
    const el = document.getElementById('ceo-ingresos');
    if (!el) return;
    const data = await API.obtenerResumenCeo();
    document.getElementById('ceo-ingresos').innerText = `Bs. ${data.ingresos_totales.toFixed(2)}`;
    document.getElementById('ceo-pagos').innerText = data.planes_pago;
    document.getElementById('ceo-free').innerText = data.free_activos;
    document.getElementById('ceo-vencidos').innerText = data.free_vencidos;

    document.getElementById('cfg-dias').value = data.config.dias_free_default;
    document.getElementById('cfg-mensual').value = data.config.precio_mensual;
    document.getElementById('cfg-anual').value = data.config.precio_anual;

    document.getElementById('tbody-ceo-pagos').innerHTML = data.pagos.map(p => `
        <tr>
            <td><strong>${p.codigo_transaccion}</strong></td>
            <td>${p.fecha}</td>
            <td><strong>${p.nombre_completo}</strong> (${p.username})</td>
            <td><span class="badge VERDE">${p.plan_adquirido}</span></td>
            <td><strong>Bs. ${p.monto.toFixed(2)}</strong></td>
            <td>${p.metodo_pago}</td>
        </tr>
    `).join('');
}

window.guardarConfigCeo = async (e) => {
    e.preventDefault();
    const res = await API.guardarConfigCeo({
        dias_free_default: document.getElementById('cfg-dias').value,
        precio_mensual: document.getElementById('cfg-mensual').value,
        precio_anual: document.getElementById('cfg-anual').value
    });
    if (res.ok) mostrarToast("Tarifas y días gratuitos actualizados");
};

// ============================================================================
// HISTORIAL, PACIENTES Y FICHA PDF AUDITADA
// ============================================================================

window.refrescarHistorial = async () => {
    const q = document.getElementById('busq-q')?.value || '';
    const escala = document.getElementById('busq-escala')?.value || 'TODAS';
    const riesgo = document.getElementById('busq-riesgo')?.value || 'TODOS';
    cacheEvaluaciones = await API.obtenerEvaluaciones(q, escala, riesgo);
    renderizarTablasHistorial(cacheEvaluaciones);
    if (!q && escala === 'TODAS' && riesgo === 'TODOS') {
        renderizarGraficos(cacheEvaluaciones);
    } else {
        clearTimeout(timerFiltroLog);
        timerFiltroLog = setTimeout(() => {
            API.registrarActividad(
                'HISTORIAL', 'FILTRAR_HISTORIAL',
                `Filtro aplicado -> Texto: "${q || 'ninguno'}", Escala: ${escala}, Riesgo: ${riesgo}`
            );
        }, 900);
    }
};

window.limpiarFiltros = () => {
    document.getElementById('busq-q').value = '';
    document.getElementById('busq-escala').value = 'TODAS';
    document.getElementById('busq-riesgo').value = 'TODOS';
    window.refrescarHistorial();
};

window.verHistorialPaciente = (ci) => {
    window.cambiarSeccion('historial', document.querySelectorAll('.nav-btn')[2]);
    document.getElementById('busq-q').value = ci;
    window.refrescarHistorial();
};

async function cargarListaPacientes() {
    const lista = await API.obtenerPacientes();
    renderizarPacientes(lista);
}

async function cargarGuiaEscalas() {
    const catalogo = await API.obtenerCatalogoEscalas();
    renderizarCatalogoEscalas(catalogo);
}

window.abrirEditarPaciente = async (idPac) => {
    const pac = await API.obtenerPacientePorId(idPac);
    document.getElementById('edit-pac-id').value = pac.id_paciente;
    document.getElementById('edit-pac-ci').value = pac.ci_documento;
    document.getElementById('edit-pac-nombre').value = pac.nombre_completo;
    document.getElementById('edit-pac-fnac').value = pac.fecha_nacimiento;
    document.getElementById('edit-pac-sexo').value = pac.sexo;
    document.getElementById('edit-pac-cama').value = pac.cama_sala;
    document.getElementById('edit-pac-diag').value = pac.diagnostico_ingreso || '';
    document.getElementById('modal-editar-paciente').style.display = 'flex';
};

window.guardarEdicionPaciente = async (e) => {
    e.preventDefault();
    const idPac = document.getElementById('edit-pac-id').value;
    const res = await API.actualizarPaciente(idPac, {
        ci_documento: document.getElementById('edit-pac-ci').value.trim(),
        nombre_completo: document.getElementById('edit-pac-nombre').value.trim(),
        fecha_nacimiento: document.getElementById('edit-pac-fnac').value,
        sexo: document.getElementById('edit-pac-sexo').value,
        cama_sala: document.getElementById('edit-pac-cama').value.trim(),
        diagnostico_ingreso: document.getElementById('edit-pac-diag').value.trim()
    });
    if (res.ok) {
        document.getElementById('modal-editar-paciente').style.display = 'none';
        mostrarToast("Datos del paciente actualizados");
        cargarListaPacientes();
        window.refrescarHistorial();
    }
};

window.verFicha = async (idEval) => {
    fichaActualId = idEval;
    const reg = cacheEvaluaciones.find(e => e.id_evaluacion === idEval);
    const detalles = await API.obtenerDetalles(idEval);
    document.getElementById('contenido-modal').innerHTML = `
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.5rem; margin-bottom:1rem; font-size:0.9rem;">
            <p><strong>Paciente:</strong> ${reg ? reg.paciente : ''}</p>
            <p><strong>CI / Doc:</strong> ${reg ? reg.ci_documento : ''}</p>
            <p><strong>Edad / Sexo:</strong> ${reg ? reg.edad : ''} años (${reg ? reg.sexo : ''})</p>
            <p><strong>Sala / Cama:</strong> ${reg ? reg.cama_sala : ''}</p>
            <p><strong>Escala:</strong> ${reg ? reg.escala_nombre : ''}</p>
            <p><strong>Fecha Eval.:</strong> ${reg ? reg.fecha : ''}</p>
        </div>
        <table>
            <thead><tr><th>Criterio Evaluado</th><th>Opción Seleccionada</th><th>Puntos</th></tr></thead>
            <tbody>
                ${detalles.map(d => `<tr><td>${d.criterio}</td><td>${d.opcion_elegida}</td><td><strong>${d.valor_puntos}</strong></td></tr>`).join('')}
            </tbody>
        </table>
        <div style="margin-top:1rem; padding:0.85rem; border-radius:8px; display:flex; justify-content:space-between; align-items:center;" class="${reg ? reg.nivel_riesgo : ''}">
            <strong>Resultado Final: ${reg ? reg.interpretacion : ''}</strong>
            <strong style="font-size:1.2rem;">Total: ${reg ? reg.puntaje_total : ''} pts</strong>
        </div>
        <p style="margin-top:0.85rem; background:#f8fafc; padding:0.75rem; border-radius:8px; font-size:0.88rem;">
            <strong>Observaciones Clínicas:</strong> ${reg && reg.observaciones ? reg.observaciones : 'Sin observaciones registradas.'}
        </p>
        <p style="margin-top:1.25rem; font-size:0.82rem; color:#64748b; text-align:right;">
            Evaluado por: <strong>${reg ? reg.evaluador : ''}</strong> (${reg ? reg.servicio : ''})
        </p>
    `;
    document.getElementById('modal-ficha').style.display = 'flex';
};

window.imprimirFichaClinica = async () => {
    if (fichaActualId) {
        await API.registrarImpresionPdf(fichaActualId);
    }
    window.print();
};

window.borrarEval = async (id) => {
    if (!confirm("¿Eliminar esta evaluación?")) return;
    await API.eliminarEvaluacion(id);
    mostrarToast("Evaluación eliminada");
    window.refrescarHistorial();
};

window.borrarPaciente = async (id) => {
    if (!confirm("¿Eliminar paciente y todo su historial?")) return;
    await API.eliminarPaciente(id);
    mostrarToast("Paciente eliminado");
    cargarListaPacientes();
    window.refrescarHistorial();
};

construirFormularioEscala('GLASGOW');
window.refrescarHistorial();
cargarListaPacientes();