"""Shortcut agar backend dapat dijalankan dengan: python app.py"""
import os
from backend.app import app


if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    print("Sistem Akademik API aktif:")
    print(f"  http://{host}:{port}/api/health")
    print(f"  Database: {app.config['DATABASE_PATH']}")
    app.run(host=host, port=port, debug=debug)
