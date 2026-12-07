from flask import Blueprint, render_template, request, jsonify, session, redirect, url_for
from db import get_connection
from audit import registrar_log

auth_bp = Blueprint('auth', __name__)

def evaluar_acceso_usuario(row):
    rol = row.nombre_rol
    if rol in ('ADMIN', 'CEO'):
        return True, 9999
    if row.vigente == 1:
        return True, max(0, int(row.dias_restantes or 0))
    return False, 0

@auth_bp.route('/')
def login_page():
    if 'user_id' in session:
        return redirect(url_for('api.dashboard_page'))
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT dias_free_default FROM Configuracion_Sistema WHERE id_config = 1")
    cfg = cursor.fetchone()
    conn.close()
    dias_free = cfg.dias_free_default if cfg else 7
    return render_template('login.html', dias_free=dias_free)

@auth_bp.route('/api/login', methods=['POST'])
def login_api():
    data = request.json
    username = data.get('username', '').strip()
    password = data.get('password', '').strip()

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT u.id_usuario, u.nombre_completo, u.matricula, u.servicio, r.nombre_rol,
               u.tipo_plan,
               CASE WHEN u.fecha_expiracion IS NULL OR u.fecha_expiracion >= GETDATE() THEN 1 ELSE 0 END AS vigente,
               DATEDIFF(DAY, GETDATE(), u.fecha_expiracion) AS dias_restantes
        FROM Usuarios u
        INNER JOIN Roles r ON u.id_rol = r.id_rol
        WHERE u.username = ? AND u.password_hash = ?
    """, (username, password))
    user = cursor.fetchone()
    conn.close()

    if user:
        acceso, dias = evaluar_acceso_usuario(user)
        session['user_id'] = user.id_usuario
        session['username'] = username
        session['nombre'] = user.nombre_completo
        session['matricula'] = user.matricula
        session['servicio'] = user.servicio
        session['rol'] = user.nombre_rol
        session['tipo_plan'] = user.tipo_plan
        session['dias_restantes'] = dias
        session['acceso_calculadoras'] = acceso

        registrar_log('AUTH', 'LOGIN_OK', f"Inicio de sesión exitoso de {user.nombre_completo}")
        return jsonify({"status": "ok"})

    registrar_log(
        'AUTH', 'LOGIN_FALLIDO',
        f"Intento fallido de inicio de sesión para el usuario '{username}'",
        nivel='ADVERTENCIA', username=username
    )
    return jsonify({"status": "error", "mensaje": "Usuario o contraseña incorrectos"}), 401

@auth_bp.route('/api/registro-free', methods=['POST'])
def registro_free():
    data = request.json
    username = data['username'].strip()
    nombre_completo = data['nombre_completo'].strip()

    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT 1 FROM Usuarios WHERE username = ?", (username,))
        if cursor.fetchone():
            return jsonify({"status": "error", "mensaje": "El nombre de usuario ya existe"}), 400

        cursor.execute("SELECT dias_free_default FROM Configuracion_Sistema WHERE id_config = 1")
        dias_free = cursor.fetchone().dias_free_default

        cursor.execute("SELECT id_rol FROM Roles WHERE nombre_rol = 'USUARIO_COMUN'")
        id_rol_comun = cursor.fetchone().id_rol

        cursor.execute("""
            INSERT INTO Usuarios (id_rol, username, password_hash, nombre_completo, matricula, servicio, tipo_plan, dias_prueba, fecha_expiracion)
            OUTPUT INSERTED.id_usuario
            VALUES (?, ?, ?, ?, ?, ?, 'FREE_TRIAL', ?, DATEADD(DAY, ?, GETDATE()))
        """, (
            id_rol_comun,
            username,
            data['password'].strip(),
            nombre_completo,
            data.get('matricula', 'REG-FREE').strip(),
            data.get('servicio', 'General').strip(),
            dias_free,
            dias_free
        ))
        new_id = cursor.fetchone()[0]
        conn.commit()

        session['user_id'] = new_id
        session['username'] = username
        session['nombre'] = nombre_completo
        session['matricula'] = data.get('matricula', 'REG-FREE').strip()
        session['servicio'] = data.get('servicio', 'General').strip()
        session['rol'] = 'USUARIO_COMUN'
        session['tipo_plan'] = 'FREE_TRIAL'
        session['dias_restantes'] = dias_free
        session['acceso_calculadoras'] = True

        registrar_log(
            'AUTH', 'REGISTRO_FREE',
            f"Nueva cuenta gratuita registrada: {nombre_completo} ({dias_free} días)",
            id_usuario=new_id, username=username, rol='USUARIO_COMUN'
        )
        return jsonify({"status": "ok", "dias_free": dias_free}), 201
    except Exception as e:
        conn.rollback()
        return jsonify({"status": "error", "mensaje": str(e)}), 400
    finally:
        conn.close()

@auth_bp.route('/logout')
def logout():
    if 'user_id' in session:
        registrar_log('AUTH', 'LOGOUT', "Cierre de sesión manual")
    session.clear()
    return redirect(url_for('auth.login_page'))