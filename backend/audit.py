import os
import threading
from datetime import datetime
from flask import request, session
from db import get_connection

_log_lock = threading.Lock()

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
LOGS_DIR = os.path.join(BASE_DIR, 'logs')


def _formatear_linea(timestamp, nivel, modulo, accion, usr, rol, ip, entidad_id, detalle):
    ent_txt = f" | ID_Ref: #{entidad_id}" if entidad_id else ""
    return (
        f"[{timestamp}] [{nivel:<11}] [{modulo:<12}] [{accion:<22}] "
        f"Usuario: {usr} ({rol}) | IP: {ip}{ent_txt} | Detalle: {detalle}\n"
    )


def registrar_log(modulo, accion, detalle, nivel='INFO', entidad_id=None, id_usuario=None, username=None, rol=None):
    """Guarda el evento en logs/auditoria_YYYY-MM-DD.txt y lo respalda en SQL Server."""
    try:
        uid = id_usuario if id_usuario is not None else session.get('user_id')
        usr = username or session.get('username') or session.get('nombre') or 'ANONIMO'
        r = rol or session.get('rol') or 'SIN_ROL'

        try:
            ip = request.headers.get('X-Forwarded-For', request.remote_addr or '0.0.0.0').split(',')[0].strip()
            ua = (request.headers.get('User-Agent') or '')[:200]
        except RuntimeError:
            ip, ua = 'SYSTEM', ''

        ahora = datetime.now()
        timestamp = ahora.strftime('%Y-%m-%d %H:%M:%S')
        fecha_hoy = ahora.strftime('%Y-%m-%d')

        linea = _formatear_linea(timestamp, nivel, modulo, accion, usr, r, ip, entidad_id, detalle)

        # 1. Escritura en archivo .txt diario
        os.makedirs(LOGS_DIR, exist_ok=True)
        ruta_txt = os.path.join(LOGS_DIR, f"auditoria_{fecha_hoy}.txt")
        with _log_lock:
            with open(ruta_txt, 'a', encoding='utf-8') as f:
                f.write(linea)

        # 2. Respaldo en SQL Server
        try:
            conn = get_connection()
            cursor = conn.cursor()
            cursor.execute("""
                INSERT INTO Logs_Auditoria
                    (id_usuario, username, rol, modulo, accion, nivel, entidad_id, detalle, ip_origen, user_agent)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (uid, usr, r, modulo, accion, nivel, str(entidad_id) if entidad_id else None, detalle, ip, ua))
            conn.commit()
            conn.close()
        except Exception:
            pass
    except Exception as e:
        print(f"[AUDIT ERROR] {e}")


def sincronizar_txt_desde_bd():
    """
    Si el servidor en la nube reinició su disco temporal, reconstruye los archivos .txt
    a partir de la tabla Logs_Auditoria para que nunca se pierdan.
    """
    os.makedirs(LOGS_DIR, exist_ok=True)
    existentes = [f for f in os.listdir(LOGS_DIR) if f.endswith('.txt')]
    if existentes:
        return

    try:
        conn = get_connection()
        cursor = conn.cursor()
        cursor.execute("""
            SELECT fecha_hora, nivel, modulo, accion, username, rol, ip_origen, entidad_id, detalle
            FROM Logs_Auditoria
            ORDER BY id_log ASC
        """)
        filas = cursor.fetchall()
        conn.close()

        por_fecha = {}
        for row in filas:
            dt = row.fecha_hora
            fecha = dt.strftime('%Y-%m-%d')
            ts = dt.strftime('%Y-%m-%d %H:%M:%S')
            linea = _formatear_linea(
                ts, row.nivel or 'INFO', row.modulo, row.accion,
                row.username or 'ANONIMO', row.rol or 'SIN_ROL',
                row.ip_origen or '0.0.0.0', row.entidad_id, row.detalle
            )
            por_fecha.setdefault(fecha, []).append(linea)

        with _log_lock:
            for fecha, lineas in por_fecha.items():
                ruta = os.path.join(LOGS_DIR, f"auditoria_{fecha}.txt")
                with open(ruta, 'w', encoding='utf-8') as f:
                    f.writelines(lineas)
    except Exception as e:
        print(f"[SYNC LOGS ERROR] {e}")