import pyodbc
from config import Config

def get_connection():
    instalados = pyodbc.drivers()
    preferidos = [
        'ODBC Driver 18 for SQL Server',
        'ODBC Driver 17 for SQL Server',
        'SQL Server'
    ]
    driver = next((d for d in preferidos if d in instalados), 'ODBC Driver 18 for SQL Server')

    if Config.SQL_USER:
        conn_str = (
            f"DRIVER={{{driver}}};"
            f"SERVER={Config.SQL_SERVER};"
            f"DATABASE={Config.SQL_DATABASE};"
            f"UID={Config.SQL_USER};"
            f"PWD={Config.SQL_PASSWORD};"
            f"Encrypt=yes;"
            f"TrustServerCertificate=yes;"
        )
    else:
        conn_str = (
            f"DRIVER={{{driver}}};"
            f"SERVER={Config.SQL_SERVER};"
            f"DATABASE={Config.SQL_DATABASE};"
            f"Trusted_Connection=yes;"
            f"TrustServerCertificate=yes;"
        )
    return pyodbc.connect(conn_str)