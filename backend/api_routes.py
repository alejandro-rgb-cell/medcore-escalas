import os
import uuid
from datetime import datetime
from flask import Blueprint, render_template, request, jsonify, session, redirect, url_for, send_from_directory
from db import get_connection
from audit import LOGS_DIR, registrar_log, sincronizar_txt_desde_bd

api_bp = Blueprint('api', __name__)

def refrescar_sesion_usuario(cursor, user_id):
    cursor.execute("""
        SELECT r.nombre_rol, u.tipo_plan,
               CASE WHEN u.fecha_expiracion IS NULL OR u.fecha_expiracion >= GETDATE() THEN 1 ELSE 0 END AS vigente,
               DATEDIFF(DAY, GETDATE(), u.fecha_expiracion) AS dias_restantes
        FROM Usuarios u
        INNER JOIN Roles r ON u.id_rol = r.id_rol
        WHERE u.id_usuario = ?
    """, (user_id,))
    row = cursor.fetchone()
    if row:
        acceso = True if row.nombre_rol in ('ADMIN', 'CEO') else (row.vigente == 1)
        dias = 9999 if row.nombre_rol in ('ADMIN', 'CEO') else max(0, int(row.dias_restantes or 0))
        session['rol'] = row.nombre_rol
        session['tipo_plan'] = row.tipo_plan
        session['dias_restantes'] = dias
        session['acceso_calculadoras'] = acceso

@api_bp.route('/dashboard')
def dashboard_page():
    if 'user_id' not in session:
        return redirect(url_for('auth.login_page'))

    conn = get_connection()
    cursor = conn.cursor()
    refrescar_sesion_usuario(cursor, session['user_id'])
    cursor.execute("SELECT * FROM Configuracion_Sistema WHERE id_config = 1")
    cfg = cursor.fetchone()
    conn.close()

    return render_template(
        'dashboard.html',
        usuario=session['nombre'],
        matricula=session['matricula'],
        servicio=session['servicio'],
        rol=session['rol'],
        tipo_plan=session['tipo_plan'],
        dias_restantes=session['dias_restantes'],
        acceso_calculadoras=session['acceso_calculadoras'],
        precio_mensual=float(cfg.precio_mensual) if cfg else 50.0,
        precio_anual=float(cfg.precio_anual) if cfg else 450.0,
        dias_free_default=cfg.dias_free_default if cfg else 7
    )

# ============================================================================
# SUSCRIPCIONES Y PAGOS SANDBOX CON RECIBO
# ============================================================================

@api_bp.route('/api/suscripciones/pagar', methods=['POST'])
def procesar_pago_plan():
    if 'user_id' not in session:
        return jsonify({"status": "error", "mensaje": "Sesión expirada"}), 401

    data = request.json or {}
    plan = data.get('plan', 'PLAN_MENSUAL')
    metodo = data.get('metodo_pago', 'QR_SIMPLE')
    titular = (data.get('titular_factura') or session.get('nombre') or '').strip()
    nit_ci = (data.get('nit_ci_factura') or 'S/N').strip()
    referencia = (data.get('referencia_pago') or '').strip()

    if metodo == 'TARJETA':
        ultimos4 = (data.get('ultimos4') or '').strip()
        if len(ultimos4) != 4 or not ultimos4.isdigit():
            return jsonify({"status": "error", "mensaje": "Número de tarjeta inválido"}), 400
        referencia = f"TARJETA **** {ultimos4}"
    elif metodo == 'TRANSFERENCIA' and not referencia:
        return jsonify({"status": "error", "mensaje": "Ingresa el número de comprobante"}), 400
    elif metodo == 'QR_SIMPLE' and not referencia:
        referencia = f"QR-{uuid.uuid4().hex[:8].upper()}"

    codigo_tx = f"MC-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"

    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT precio_mensual, precio_anual FROM Configuracion_Sistema WHERE id_config = 1")
        cfg = cursor.fetchone()
        if plan == 'PLAN_ANUAL':
            monto = float(cfg.precio_anual)
            dias = 365
        else:
            plan = 'PLAN_MENSUAL'
            monto = float(cfg.precio_mensual)
            dias = 30

        cursor.execute("""
            UPDATE Usuarios
            SET tipo_plan = ?,
                fecha_expiracion = CASE
                    WHEN fecha_expiracion IS NOT NULL AND fecha_expiracion > GETDATE()
                    THEN DATEADD(DAY, ?, fecha_expiracion)
                    ELSE DATEADD(DAY, ?, GETDATE())
                END
            WHERE id_usuario = ?
        """, (plan, dias, dias, session['user_id']))

        cursor.execute("SELECT fecha_expiracion FROM Usuarios WHERE id_usuario = ?", (session['user_id'],))
        nueva_exp_dt = cursor.fetchone()[0]
        nueva_exp_str = nueva_exp_dt.strftime('%Y-%m-%d %H:%M')

        cursor.execute("""
            INSERT INTO Suscripciones_Pagos
                (id_usuario, plan_adquirido, monto_pagado, metodo_pago, nueva_expiracion,
                 codigo_transaccion, estado_pago, referencia_pago, titular_factura, nit_ci_factura)
            OUTPUT INSERTED.id_pago
            VALUES (?, ?, ?, ?, ?, ?, 'COMPLETADO', ?, ?, ?)
        """, (session['user_id'], plan, monto, metodo, nueva_exp_dt, codigo_tx, referencia, titular, nit_ci))
        id_pago = cursor.fetchone()[0]

        refrescar_sesion_usuario(cursor, session['user_id'])
        conn.commit()

        registrar_log(
            'PAGOS', 'PAGO_EXITOSO',
            f"Plan {plan} ({monto:.2f} Bs) | Método: {metodo} | Ref: {referencia} | Tx: {codigo_tx}",
            entidad_id=id_pago
        )

        return jsonify({
            "status": "ok",
            "recibo": {
                "codigo_transaccion": codigo_tx,
                "fecha": datetime.now().strftime('%Y-%m-%d %H:%M'),
                "plan": plan,
                "monto": monto,
                "metodo_pago": metodo,
                "referencia": referencia,
                "titular": titular,
                "nit_ci": nit_ci,
                "vigente_hasta": nueva_exp_str
            }
        })
    except Exception as e:
        conn.rollback()
        registrar_log('PAGOS', 'PAGO_ERROR', f"Error al procesar pago {plan}: {str(e)}", nivel='CRITICO')
        return jsonify({"status": "error", "mensaje": str(e)}), 400
    finally:
        conn.close()

@api_bp.route('/api/suscripciones/mis-pagos', methods=['GET'])
def mis_pagos():
    if 'user_id' not in session:
        return jsonify([]), 401
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT id_pago,
               ISNULL(codigo_transaccion, CONCAT('MC-', id_pago)) AS codigo_transaccion,
               FORMAT(fecha_pago, 'yyyy-MM-dd HH:mm') AS fecha,
               plan_adquirido,
               CAST(monto_pagado AS FLOAT) AS monto,
               metodo_pago,
               ISNULL(referencia_pago, '-') AS referencia_pago,
               ISNULL(titular_factura, '-') AS titular_factura,
               ISNULL(nit_ci_factura, 'S/N') AS nit_ci_factura,
               ISNULL(estado_pago, 'COMPLETADO') AS estado_pago,
               FORMAT(nueva_expiracion, 'yyyy-MM-dd') AS vigente_hasta
        FROM Suscripciones_Pagos
        WHERE id_usuario = ?
        ORDER BY id_pago DESC
    """, (session['user_id'],))
    cols = [c[0] for c in cursor.description]
    rows = [dict(zip(cols, r)) for r in cursor.fetchall()]
    conn.close()
    return jsonify(rows)

# ============================================================================
# AUDITORÍA EN ARCHIVOS .TXT (ADMIN Y CEO)
# ============================================================================

@api_bp.route('/api/auditoria/archivos', methods=['GET'])
def listar_archivos_txt():
    if session.get('rol') not in ('ADMIN', 'CEO'):
        registrar_log('AUDITORIA', 'ACCESO_DENEGADO', 'Intento sin permiso de ver archivos .txt', nivel='CRITICO')
        return jsonify({"status": "error", "mensaje": "Acceso denegado"}), 403

    sincronizar_txt_desde_bd()
    archivos = sorted([f for f in os.listdir(LOGS_DIR) if f.endswith('.txt')], reverse=True)

    archivo_sel = request.args.get('archivo') or (archivos[0] if archivos else None)
    filtro_q = request.args.get('q', '').strip().lower()
    filtro_nivel = request.args.get('nivel', 'TODOS')

    lineas = []
    if archivo_sel and archivo_sel in archivos:
        ruta = os.path.join(LOGS_DIR, archivo_sel)
        with open(ruta, 'r', encoding='utf-8') as f:
            todas = f.readlines()
        for l in reversed(todas):
            if filtro_nivel != 'TODOS' and f"[{filtro_nivel}" not in l:
                continue
            if filtro_q and filtro_q not in l.lower():
                continue
            lineas.append(l.rstrip('\n'))

    return jsonify({
        "archivos": archivos,
        "seleccionado": archivo_sel,
        "total_lineas": len(lineas),
        "lineas": lineas[:500]
    })

@api_bp.route('/api/auditoria/descargar/<nombre_archivo>', methods=['GET'])
def descargar_archivo_txt(nombre_archivo):
    if session.get('rol') not in ('ADMIN', 'CEO'):
        return jsonify({"status": "error"}), 403

    sincronizar_txt_desde_bd()
    nombre_seguro = os.path.basename(nombre_archivo)
    if not nombre_seguro.endswith('.txt') or not os.path.exists(os.path.join(LOGS_DIR, nombre_seguro)):
        return jsonify({"status": "error", "mensaje": "Archivo no encontrado"}), 404

    registrar_log('AUDITORIA', 'DESCARGAR_TXT', f"Descarga del archivo de auditoría {nombre_seguro}")
    return send_from_directory(LOGS_DIR, nombre_seguro, as_attachment=True, mimetype='text/plain')

# ============================================================================
# ADMINISTRACIÓN DE USUARIOS (ADMIN Y CEO)
# ============================================================================

@api_bp.route('/api/admin/usuarios', methods=['GET'])
def listar_usuarios_admin():
    if session.get('rol') not in ('ADMIN', 'CEO'):
        return jsonify({"status": "error"}), 403

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT u.id_usuario, u.username, u.nombre_completo, u.matricula, u.servicio,
               r.nombre_rol AS rol, u.tipo_plan,
               FORMAT(u.fecha_expiracion, 'yyyy-MM-dd HH:mm') AS fecha_expiracion,
               CASE 
                   WHEN r.nombre_rol IN ('ADMIN', 'CEO') THEN 'ACTIVO'
                   WHEN u.fecha_expiracion >= GETDATE() THEN 'ACTIVO'
                   ELSE 'EXPIRADO'
               END AS estado,
               CASE 
                   WHEN r.nombre_rol IN ('ADMIN', 'CEO') THEN 9999
                   ELSE ISNULL(DATEDIFF(DAY, GETDATE(), u.fecha_expiracion), 0)
               END AS dias_restantes
        FROM Usuarios u
        INNER JOIN Roles r ON u.id_rol = r.id_rol
        ORDER BY u.id_usuario DESC
    """)
    cols = [c[0] for c in cursor.description]
    rows = [dict(zip(cols, r)) for r in cursor.fetchall()]
    conn.close()
    return jsonify(rows)

@api_bp.route('/api/admin/usuarios', methods=['POST'])
def crear_usuario_admin():
    if session.get('rol') not in ('ADMIN', 'CEO'):
        return jsonify({"status": "error"}), 403

    data = request.json
    rol_nombre = data.get('rol', 'USUARIO_COMUN')
    dias_free = int(data.get('dias_prueba', 7))

    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT id_rol FROM Roles WHERE nombre_rol = ?", (rol_nombre,))
        id_rol = cursor.fetchone().id_rol

        if rol_nombre in ('ADMIN', 'CEO'):
            cursor.execute("""
                INSERT INTO Usuarios (id_rol, username, password_hash, nombre_completo, matricula, servicio, tipo_plan)
                OUTPUT INSERTED.id_usuario
                VALUES (?, ?, ?, ?, ?, ?, 'ILIMITADO')
            """, (id_rol, data['username'], data['password'], data['nombre_completo'], data['matricula'], data['servicio']))
        else:
            cursor.execute("""
                INSERT INTO Usuarios (id_rol, username, password_hash, nombre_completo, matricula, servicio, tipo_plan, dias_prueba, fecha_expiracion)
                OUTPUT INSERTED.id_usuario
                VALUES (?, ?, ?, ?, ?, ?, 'FREE_TRIAL', ?, DATEADD(DAY, ?, GETDATE()))
            """, (id_rol, data['username'], data['password'], data['nombre_completo'], data['matricula'], data['servicio'], dias_free, dias_free))

        nuevo_id = cursor.fetchone()[0]
        conn.commit()

        registrar_log(
            'ADMIN', 'CREAR_USUARIO',
            f"Usuario '{data['username']}' creado con rol {rol_nombre}",
            nivel='ADVERTENCIA', entidad_id=nuevo_id
        )
        return jsonify({"status": "ok"}), 201
    except Exception as e:
        conn.rollback()
        return jsonify({"status": "error", "mensaje": str(e)}), 400
    finally:
        conn.close()

@api_bp.route('/api/admin/usuarios/<int:id_usr>/plan', methods=['PUT'])
def gestionar_plan_usuario(id_usr):
    if session.get('rol') not in ('ADMIN', 'CEO'):
        return jsonify({"status": "error"}), 403

    data = request.json
    accion = data.get('accion')
    dias = int(data.get('dias', 7))

    conn = get_connection()
    cursor = conn.cursor()
    if accion == 'EXTENDER_FREE':
        cursor.execute("""
            UPDATE Usuarios SET tipo_plan = 'FREE_TRIAL', fecha_expiracion = DATEADD(DAY, ?, GETDATE())
            WHERE id_usuario = ?
        """, (dias, id_usr))
    elif accion == 'ACTIVAR_PAGO':
        cursor.execute("""
            UPDATE Usuarios SET tipo_plan = 'PLAN_MENSUAL', fecha_expiracion = DATEADD(DAY, 30, GETDATE())
            WHERE id_usuario = ?
        """, (id_usr,))
    elif accion == 'EXPIRAR_AHORA':
        cursor.execute("""
            UPDATE Usuarios SET tipo_plan = 'FREE_TRIAL', fecha_expiracion = DATEADD(DAY, -1, GETDATE())
            WHERE id_usuario = ?
        """, (id_usr,))

    conn.commit()
    conn.close()
    registrar_log('ADMIN', 'GESTION_PLAN', f"Acción '{accion}' aplicada al usuario #{id_usr}", nivel='ADVERTENCIA', entidad_id=id_usr)
    return jsonify({"status": "ok"})

# ============================================================================
# PANEL EJECUTIVO CEO
# ============================================================================

@api_bp.route('/api/ceo/resumen', methods=['GET'])
def resumen_ceo():
    if session.get('rol') != 'CEO':
        return jsonify({"status": "error"}), 403

    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("SELECT ISNULL(SUM(monto_pagado), 0) AS ingresos FROM Suscripciones_Pagos")
    ingresos = float(cursor.fetchone().ingresos)

    cursor.execute("""
        SELECT 
            SUM(CASE WHEN r.nombre_rol = 'USUARIO_COMUN' AND u.tipo_plan = 'FREE_TRIAL' AND u.fecha_expiracion >= GETDATE() THEN 1 ELSE 0 END) AS free_activos,
            SUM(CASE WHEN r.nombre_rol = 'USUARIO_COMUN' AND u.fecha_expiracion < GETDATE() THEN 1 ELSE 0 END) AS free_vencidos,
            SUM(CASE WHEN r.nombre_rol = 'USUARIO_COMUN' AND u.tipo_plan IN ('PLAN_MENSUAL', 'PLAN_ANUAL') AND u.fecha_expiracion >= GETDATE() THEN 1 ELSE 0 END) AS planes_pago
        FROM Usuarios u INNER JOIN Roles r ON u.id_rol = r.id_rol
    """)
    stats = cursor.fetchone()

    cursor.execute("SELECT * FROM Configuracion_Sistema WHERE id_config = 1")
    cfg = cursor.fetchone()

    cursor.execute("""
        SELECT p.id_pago, FORMAT(p.fecha_pago, 'yyyy-MM-dd HH:mm') AS fecha,
               u.nombre_completo, u.username, p.plan_adquirido,
               CAST(p.monto_pagado AS FLOAT) AS monto, p.metodo_pago,
               ISNULL(p.codigo_transaccion, '-') AS codigo_transaccion
        FROM Suscripciones_Pagos p
        INNER JOIN Usuarios u ON p.id_usuario = u.id_usuario
        ORDER BY p.id_pago DESC
    """)
    cols = [c[0] for c in cursor.description]
    pagos = [dict(zip(cols, r)) for r in cursor.fetchall()]
    conn.close()

    return jsonify({
        "ingresos_totales": ingresos,
        "free_activos": stats.free_activos or 0,
        "free_vencidos": stats.free_vencidos or 0,
        "planes_pago": stats.planes_pago or 0,
        "config": {
            "dias_free_default": cfg.dias_free_default,
            "precio_mensual": float(cfg.precio_mensual),
            "precio_anual": float(cfg.precio_anual)
        },
        "pagos": pagos
    })

@api_bp.route('/api/ceo/configuracion', methods=['PUT'])
def actualizar_config_ceo():
    if session.get('rol') != 'CEO':
        return jsonify({"status": "error"}), 403

    data = request.json
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        UPDATE Configuracion_Sistema
        SET dias_free_default = ?, precio_mensual = ?, precio_anual = ?
        WHERE id_config = 1
    """, (int(data['dias_free_default']), float(data['precio_mensual']), float(data['precio_anual'])))
    conn.commit()
    conn.close()

    registrar_log(
        'CEO', 'CAMBIO_TARIFAS',
        f"Días Free: {data['dias_free_default']} | Mensual: {data['precio_mensual']} Bs | Anual: {data['precio_anual']} Bs",
        nivel='CRITICO'
    )
    return jsonify({"status": "ok"})

# ============================================================================
# RUTAS CLÍNICAS (CON AISLAMIENTO POR USUARIO Y AUDITORÍA DE FICHA/PDF)
# ============================================================================

@api_bp.route('/api/catalogo-escalas', methods=['GET'])
def obtener_catalogo_escalas():
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM Catalogo_Escalas ORDER BY id_escala ASC")
    cols = [c[0] for c in cursor.description]
    rows = [dict(zip(cols, r)) for r in cursor.fetchall()]
    conn.close()
    return jsonify(rows)

@api_bp.route('/api/pacientes/buscar/<ci>', methods=['GET'])
def buscar_paciente_ci(ci):
    if 'user_id' not in session:
        return jsonify({"encontrado": False}), 401

    conn = get_connection()
    cursor = conn.cursor()
    if session.get('rol') in ('ADMIN', 'CEO'):
        cursor.execute("""
            SELECT id_paciente, ci_documento, nombre_completo, 
                   FORMAT(fecha_nacimiento, 'yyyy-MM-dd') AS fecha_nacimiento,
                   sexo, cama_sala, diagnostico_ingreso
            FROM Pacientes WHERE ci_documento = ?
        """, (ci.strip(),))
    else:
        uid = session['user_id']
        cursor.execute("""
            SELECT DISTINCT p.id_paciente, p.ci_documento, p.nombre_completo, 
                   FORMAT(p.fecha_nacimiento, 'yyyy-MM-dd') AS fecha_nacimiento,
                   p.sexo, p.cama_sala, p.diagnostico_ingreso
            FROM Pacientes p
            LEFT JOIN Evaluaciones e ON p.id_paciente = e.id_paciente
            WHERE p.ci_documento = ? AND (p.id_usuario = ? OR e.id_usuario = ?)
        """, (ci.strip(), uid, uid))

    row = cursor.fetchone()
    if not row:
        conn.close()
        return jsonify({"encontrado": False})
    cols = [c[0] for c in cursor.description]
    data = dict(zip(cols, row))
    data["encontrado"] = True
    conn.close()
    return jsonify(data)

@api_bp.route('/api/pacientes/<int:id_pac>', methods=['GET'])
def obtener_paciente_id(id_pac):
    if 'user_id' not in session:
        return jsonify({}), 401

    conn = get_connection()
    cursor = conn.cursor()
    if session.get('rol') in ('ADMIN', 'CEO'):
        cursor.execute("""
            SELECT id_paciente, ci_documento, nombre_completo, 
                   FORMAT(fecha_nacimiento, 'yyyy-MM-dd') AS fecha_nacimiento,
                   sexo, cama_sala, diagnostico_ingreso
            FROM Pacientes WHERE id_paciente = ?
        """, (id_pac,))
    else:
        cursor.execute("""
            SELECT id_paciente, ci_documento, nombre_completo, 
                   FORMAT(fecha_nacimiento, 'yyyy-MM-dd') AS fecha_nacimiento,
                   sexo, cama_sala, diagnostico_ingreso
            FROM Pacientes WHERE id_paciente = ? AND id_usuario = ?
        """, (id_pac, session['user_id']))

    row = cursor.fetchone()
    cols = [c[0] for c in cursor.description]
    data = dict(zip(cols, row)) if row else {}
    conn.close()
    return jsonify(data)

@api_bp.route('/api/pacientes/<int:id_pac>', methods=['PUT'])
def actualizar_paciente(id_pac):
    if 'user_id' not in session:
        return jsonify({"status": "error"}), 401

    data = request.json
    conn = get_connection()
    cursor = conn.cursor()
    try:
        if session.get('rol') in ('ADMIN', 'CEO'):
            cursor.execute("""
                UPDATE Pacientes
                SET ci_documento = ?, nombre_completo = ?, fecha_nacimiento = ?,
                    sexo = ?, cama_sala = ?, diagnostico_ingreso = ?
                WHERE id_paciente = ?
            """, (
                data['ci_documento'], data['nombre_completo'], data['fecha_nacimiento'],
                data['sexo'], data['cama_sala'], data['diagnostico_ingreso'], id_pac
            ))
        else:
            cursor.execute("""
                UPDATE Pacientes
                SET ci_documento = ?, nombre_completo = ?, fecha_nacimiento = ?,
                    sexo = ?, cama_sala = ?, diagnostico_ingreso = ?
                WHERE id_paciente = ? AND id_usuario = ?
            """, (
                data['ci_documento'], data['nombre_completo'], data['fecha_nacimiento'],
                data['sexo'], data['cama_sala'], data['diagnostico_ingreso'], id_pac, session['user_id']
            ))
        conn.commit()
        registrar_log(
            'PACIENTES', 'EDITAR_PACIENTE',
            f"Paciente actualizado: {data['nombre_completo']} (CI {data['ci_documento']})",
            entidad_id=id_pac
        )
        return jsonify({"status": "ok"})
    except Exception as e:
        conn.rollback()
        return jsonify({"status": "error", "mensaje": str(e)}), 400
    finally:
        conn.close()

@api_bp.route('/api/evaluaciones', methods=['GET'])
def obtener_evaluaciones():
    if 'user_id' not in session:
        return jsonify([]), 401

    q = request.args.get('q', '').strip()
    escala = request.args.get('escala', 'TODAS')
    riesgo = request.args.get('riesgo', 'TODOS')

    conn = get_connection()
    cursor = conn.cursor()
    sql = "SELECT * FROM vw_HistorialEvaluaciones WHERE 1=1"
    params = []

    if session.get('rol') not in ('ADMIN', 'CEO'):
        sql += " AND id_evaluacion IN (SELECT id_evaluacion FROM Evaluaciones WHERE id_usuario = ?)"
        params.append(session['user_id'])

    if q:
        sql += " AND (paciente LIKE ? OR ci_documento LIKE ? OR cama_sala LIKE ?)"
        params.extend([f"%{q}%", f"%{q}%", f"%{q}%"])
    if escala != 'TODAS':
        sql += " AND escala_codigo = ?"
        params.append(escala)
    if riesgo != 'TODOS':
        sql += " AND nivel_riesgo = ?"
        params.append(riesgo)

    sql += " ORDER BY id_evaluacion DESC"
    cursor.execute(sql, params)
    cols = [c[0] for c in cursor.description]
    rows = [dict(zip(cols, r)) for r in cursor.fetchall()]
    conn.close()
    return jsonify(rows)

@api_bp.route('/api/evaluaciones/<int:id_eval>/detalles', methods=['GET'])
def obtener_detalle_evaluacion(id_eval):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT criterio, opcion_elegida, valor_puntos
        FROM Detalle_Evaluacion WHERE id_evaluacion = ?
    """, (id_eval,))
    cols = [c[0] for c in cursor.description]
    detalles = [dict(zip(cols, r)) for r in cursor.fetchall()]
    conn.close()

    registrar_log('EVALUACIONES', 'VER_FICHA_CLINICA', f"Apertura de ficha clínica de evaluación #{id_eval}", entidad_id=id_eval)
    return jsonify(detalles)

@api_bp.route('/api/auditoria/pdf/<int:id_eval>', methods=['POST'])
def auditar_impresion_pdf(id_eval):
    if 'user_id' not in session:
        return jsonify({"status": "error"}), 401
    registrar_log(
        'EVALUACIONES', 'IMPRIMIR_FICHA_PDF',
        f"Generación / impresión de reporte clínico PDF de evaluación #{id_eval}",
        entidad_id=id_eval
    )
    return jsonify({"status": "ok"})

@api_bp.route('/api/auditoria/actividad', methods=['POST'])
def auditar_actividad_usuario():
    if 'user_id' not in session:
        return jsonify({"status": "error"}), 401

    data = request.json or {}
    modulo = (data.get('modulo') or 'NAVEGACION')[:50]
    accion = (data.get('accion') or 'ACCION_USUARIO')[:60]
    detalle = (data.get('detalle') or '').strip()
    entidad_id = data.get('entidad_id')

    if detalle:
        registrar_log(modulo, accion, detalle, nivel='INFO', entidad_id=entidad_id)
    return jsonify({"status": "ok"})

@api_bp.route('/api/evaluaciones', methods=['POST'])
def guardar_evaluacion():
    if 'user_id' not in session:
        return jsonify({"status": "error", "mensaje": "Sesión expirada"}), 401

    conn = get_connection()
    cursor = conn.cursor()
    refrescar_sesion_usuario(cursor, session['user_id'])

    if not session.get('acceso_calculadoras'):
        conn.close()
        registrar_log('EVALUACIONES', 'ACCESO_BLOQUEADO', 'Intento de usar calculadora con periodo Free vencido', nivel='ADVERTENCIA')
        return jsonify({"status": "error", "mensaje": "Tu periodo gratuito ha expirado. Adquiere un Plan de Pago para usar las calculadoras."}), 403

    data = request.json
    try:
        cursor.execute("SELECT id_paciente, id_usuario FROM Pacientes WHERE ci_documento = ?", (data['ci'],))
        pac = cursor.fetchone()
        if pac:
            id_paciente = pac.id_paciente
            if session.get('rol') in ('ADMIN', 'CEO') or pac.id_usuario == session['user_id']:
                cursor.execute("""
                    UPDATE Pacientes 
                    SET nombre_completo=?, fecha_nacimiento=?, sexo=?, cama_sala=?, diagnostico_ingreso=?
                    WHERE id_paciente=?
                """, (data['nombre'], data['fecha_nacimiento'], data['sexo'], data['cama_sala'], data['diagnostico_ingreso'], id_paciente))
        else:
            cursor.execute("""
                INSERT INTO Pacientes (ci_documento, nombre_completo, fecha_nacimiento, sexo, cama_sala, diagnostico_ingreso, id_usuario)
                OUTPUT INSERTED.id_paciente VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (data['ci'], data['nombre'], data['fecha_nacimiento'], data['sexo'], data['cama_sala'], data['diagnostico_ingreso'], session['user_id']))
            id_paciente = cursor.fetchone()[0]

        cursor.execute("SELECT id_escala FROM Catalogo_Escalas WHERE codigo = ?", (data['escala'],))
        id_escala = cursor.fetchone().id_escala

        cursor.execute("""
            INSERT INTO Evaluaciones (id_paciente, id_usuario, id_escala, puntaje_total, interpretacion, nivel_riesgo, observaciones)
            OUTPUT INSERTED.id_evaluacion VALUES (?, ?, ?, ?, ?, ?, ?)
        """, (id_paciente, session['user_id'], id_escala, data['puntaje'], data['interpretacion'], data['riesgo'], data['observaciones']))
        id_evaluacion = cursor.fetchone()[0]

        for item in data['detalles']:
            cursor.execute("""
                INSERT INTO Detalle_Evaluacion (id_evaluacion, criterio, opcion_elegida, valor_puntos)
                VALUES (?, ?, ?, ?)
            """, (id_evaluacion, item['criterio'], item['opcion'], item['puntos']))

        conn.commit()
        registrar_log(
            'EVALUACIONES', 'CREAR_EVALUACION',
            f"Escala {data['escala']} ({data['puntaje']} pts - {data['riesgo']}) aplicada a {data['nombre']} (CI {data['ci']})",
            entidad_id=id_evaluacion
        )
        return jsonify({"status": "ok", "id_evaluacion": id_evaluacion}), 201
    except Exception as e:
        conn.rollback()
        return jsonify({"status": "error", "mensaje": str(e)}), 400
    finally:
        conn.close()

@api_bp.route('/api/evaluaciones/<int:id_eval>', methods=['DELETE'])
def eliminar_evaluacion(id_eval):
    if 'user_id' not in session:
        return jsonify({"status": "error"}), 401

    conn = get_connection()
    cursor = conn.cursor()
    if session.get('rol') in ('ADMIN', 'CEO'):
        cursor.execute("DELETE FROM Evaluaciones WHERE id_evaluacion = ?", (id_eval,))
    else:
        cursor.execute("DELETE FROM Evaluaciones WHERE id_evaluacion = ? AND id_usuario = ?", (id_eval, session['user_id']))
    conn.commit()
    conn.close()
    registrar_log('EVALUACIONES', 'ELIMINAR_EVALUACION', f"Se eliminó la evaluación clínica #{id_eval}", nivel='CRITICO', entidad_id=id_eval)
    return jsonify({"status": "ok"})

@api_bp.route('/api/pacientes', methods=['GET'])
def listar_pacientes():
    if 'user_id' not in session:
        return jsonify([]), 401

    conn = get_connection()
    cursor = conn.cursor()
    if session.get('rol') in ('ADMIN', 'CEO'):
        cursor.execute("""
            SELECT p.id_paciente, p.ci_documento, p.nombre_completo,
                   DATEDIFF(YEAR, p.fecha_nacimiento, GETDATE()) AS edad,
                   p.sexo, p.cama_sala, p.diagnostico_ingreso,
                   COUNT(e.id_evaluacion) AS total_eval
            FROM Pacientes p
            LEFT JOIN Evaluaciones e ON p.id_paciente = e.id_paciente
            GROUP BY p.id_paciente, p.ci_documento, p.nombre_completo, p.fecha_nacimiento, p.sexo, p.cama_sala, p.diagnostico_ingreso
            ORDER BY p.id_paciente DESC
        """)
    else:
        uid = session['user_id']
        cursor.execute("""
            SELECT p.id_paciente, p.ci_documento, p.nombre_completo,
                   DATEDIFF(YEAR, p.fecha_nacimiento, GETDATE()) AS edad,
                   p.sexo, p.cama_sala, p.diagnostico_ingreso,
                   COUNT(e.id_evaluacion) AS total_eval
            FROM Pacientes p
            LEFT JOIN Evaluaciones e ON p.id_paciente = e.id_paciente AND e.id_usuario = ?
            WHERE p.id_usuario = ? OR e.id_usuario = ?
            GROUP BY p.id_paciente, p.ci_documento, p.nombre_completo, p.fecha_nacimiento, p.sexo, p.cama_sala, p.diagnostico_ingreso
            ORDER BY p.id_paciente DESC
        """, (uid, uid, uid))

    cols = [c[0] for c in cursor.description]
    rows = [dict(zip(cols, r)) for r in cursor.fetchall()]
    conn.close()
    return jsonify(rows)

@api_bp.route('/api/pacientes/<int:id_pac>', methods=['DELETE'])
def eliminar_paciente(id_pac):
    if 'user_id' not in session:
        return jsonify({"status": "error"}), 401

    conn = get_connection()
    cursor = conn.cursor()
    if session.get('rol') in ('ADMIN', 'CEO'):
        cursor.execute("DELETE FROM Pacientes WHERE id_paciente = ?", (id_pac,))
    else:
        cursor.execute("DELETE FROM Pacientes WHERE id_paciente = ? AND id_usuario = ?", (id_pac, session['user_id']))
    conn.commit()
    conn.close()
    registrar_log('PACIENTES', 'ELIMINAR_PACIENTE', f"Se eliminó el paciente #{id_pac} y todo su historial", nivel='CRITICO', entidad_id=id_pac)
    return jsonify({"status": "ok"})