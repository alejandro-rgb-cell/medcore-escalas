import os

class Config:
    SECRET_KEY = os.environ.get('SECRET_KEY', 'medcore_secret_key_prog3_2026')
    SQL_SERVER = os.environ.get('SQL_SERVER', 'DAACBV')
    SQL_DATABASE = os.environ.get('SQL_DATABASE', 'MedCoreDB')
    SQL_USER = os.environ.get('SQL_USER', '')
    SQL_PASSWORD = os.environ.get('SQL_PASSWORD', '')