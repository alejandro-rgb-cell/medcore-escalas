export const API = {
    async obtenerCatalogoEscalas() {
        const res = await fetch('/api/catalogo-escalas');
        return res.json();
    },
    async buscarPaciente(ci) {
        const res = await fetch(`/api/pacientes/buscar/${encodeURIComponent(ci)}`);
        return res.json();
    },
    async obtenerPacientePorId(idPac) {
        const res = await fetch(`/api/pacientes/${idPac}`);
        return res.json();
    },
    async actualizarPaciente(idPac, payload) {
        return fetch(`/api/pacientes/${idPac}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
    },
    async obtenerEvaluaciones(q = '', escala = 'TODAS', riesgo = 'TODOS') {
        const res = await fetch(`/api/evaluaciones?q=${encodeURIComponent(q)}&escala=${escala}&riesgo=${riesgo}`);
        return res.json();
    },
    async obtenerDetalles(idEval) {
        const res = await fetch(`/api/evaluaciones/${idEval}/detalles`);
        return res.json();
    },
    async registrarImpresionPdf(idEval) {
        return fetch(`/api/auditoria/pdf/${idEval}`, { method: 'POST' });
    },
    async registrarActividad(modulo, accion, detalle) {
    const res = await fetch('/api/auditoria/actividad', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modulo, accion, detalle })
    });
    if (!res.ok) {
        console.error('Fallo /api/auditoria/actividad:', res.status, await res.text());
    }
    return res;
    },
    async guardarEvaluacion(payload) {
        return fetch('/api/evaluaciones', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
    },
    async eliminarEvaluacion(idEval) {
        return fetch(`/api/evaluaciones/${idEval}`, { method: 'DELETE' });
    },
    async obtenerPacientes() {
        const res = await fetch('/api/pacientes');
        return res.json();
    },
    async eliminarPaciente(idPac) {
        return fetch(`/api/pacientes/${idPac}`, { method: 'DELETE' });
    },
    async pagarPlan(payload) {
        return fetch('/api/suscripciones/pagar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
    },
    async obtenerMisPagos() {
        const res = await fetch('/api/suscripciones/mis-pagos');
        return res.json();
    },
    async obtenerUsuariosAdmin() {
        const res = await fetch('/api/admin/usuarios');
        return res.json();
    },
    async crearUsuarioAdmin(payload) {
        return fetch('/api/admin/usuarios', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
    },
    async actualizarPlanUsuario(idUsr, accion, dias = 7) {
        return fetch(`/api/admin/usuarios/${idUsr}/plan`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ accion, dias })
        });
    },
    async obtenerLogsTxt(archivo = '', nivel = 'TODOS', q = '') {
        const res = await fetch(`/api/auditoria/archivos?archivo=${encodeURIComponent(archivo)}&nivel=${nivel}&q=${encodeURIComponent(q)}`);
        return res.json();
    },
    async obtenerResumenCeo() {
        const res = await fetch('/api/ceo/resumen');
        return res.json();
    },
    async guardarConfigCeo(payload) {
        return fetch('/api/ceo/configuracion', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
    }
};