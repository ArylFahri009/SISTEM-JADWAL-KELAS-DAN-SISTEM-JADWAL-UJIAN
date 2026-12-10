"""Backend API Sistem Akademik: Penjadwalan Kelas dan Ujian Skripsi.

Menjalankan:
    python backend/app.py

API berjalan pada http://127.0.0.1:5000 secara default.
Data disimpan permanen dalam SQLite di backend/akademik.db.
"""

from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

from flask import Flask, jsonify, request

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = BASE_DIR / "akademik.db"

MODULES = {
    "jadwal-kelas": "kelas",
    "jadwal-ujian-skripsi": "skripsi",
}

FIELDS = {
    "kelas": {
        "required": [
            "kode_mk", "mata_kuliah", "kelas", "dosen", "hari",
            "ruangan", "jam_mulai", "jam_selesai",
        ],
        "optional": ["semester"],
        "sort": ["hari", "mata_kuliah", "jam_mulai", "ruangan", "dosen"],
    },
    "skripsi": {
        "required": [
            "nama_mahasiswa", "nim", "judul_skripsi", "dosen_pembimbing",
            "penguji_1", "tanggal_ujian", "jam_mulai", "jam_selesai", "ruangan",
        ],
        "optional": ["program_studi", "penguji_2"],
        "sort": [
            "tanggal_ujian", "nama_mahasiswa", "jam_mulai",
            "ruangan", "dosen_pembimbing",
        ],
    },
}

DAY_ORDER = {
    "senin": 1,
    "selasa": 2,
    "rabu": 3,
    "kamis": 4,
    "jumat": 5,
    "jum'at": 5,
    "sabtu": 6,
    "minggu": 7,
}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def json_dump(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def json_load(value: str | None) -> Any:
    if not value:
        return None
    return json.loads(value)


def open_database(database_path: str) -> sqlite3.Connection:
    connection = sqlite3.connect(database_path, timeout=15)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 15000")
    return connection


@contextmanager
def database(app: Flask):
    connection = open_database(app.config["DATABASE_PATH"])
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def init_database(database_path: str) -> None:
    Path(database_path).parent.mkdir(parents=True, exist_ok=True)
    connection = open_database(database_path)
    try:
        connection.execute("PRAGMA journal_mode = WAL")
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS schedules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                module TEXT NOT NULL CHECK (module IN ('kelas', 'skripsi')),
                data_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_schedules_module
                ON schedules(module, id);

            CREATE TABLE IF NOT EXISTS queues (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                module TEXT NOT NULL CHECK (module IN ('kelas', 'skripsi')),
                payload_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_queues_fifo
                ON queues(module, id);

            CREATE TABLE IF NOT EXISTS history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                module TEXT NOT NULL CHECK (module IN ('kelas', 'skripsi')),
                action TEXT NOT NULL,
                record_id INTEGER,
                before_json TEXT,
                after_json TEXT,
                queue_id INTEGER,
                queue_payload_json TEXT,
                description TEXT NOT NULL,
                created_at TEXT NOT NULL,
                undone INTEGER NOT NULL DEFAULT 0
            );

            CREATE INDEX IF NOT EXISTS idx_history_stack
                ON history(module, undone, id DESC);
            """
        )
        connection.commit()
    finally:
        connection.close()


def api_error(message: str, status: int):
    return jsonify({"success": False, "message": message}), status


def get_module(slug: str) -> str | None:
    return MODULES.get(slug)


def normalize_payload(module: str, body: Any) -> tuple[dict[str, str] | None, str | None]:
    if not isinstance(body, dict):
        return None, "Body permintaan harus berupa objek JSON."

    definition = FIELDS[module]
    allowed = set(definition["required"] + definition["optional"])
    payload: dict[str, str] = {}
    for key in allowed:
        value = body.get(key)
        if value is None:
            continue
        cleaned = str(value).strip()
        if cleaned:
            payload[key] = cleaned

    missing = [key for key in definition["required"] if not payload.get(key)]
    if missing:
        return None, "Field wajib belum diisi: " + ", ".join(missing)

    if module == "kelas":
        valid_days = {"senin", "selasa", "rabu", "kamis", "jumat", "jum'at", "sabtu"}
        if payload["hari"].casefold() not in valid_days:
            return None, "Hari harus Senin sampai Sabtu."
        if payload.get("semester"):
            try:
                semester = int(payload["semester"])
                if not 1 <= semester <= 14:
                    raise ValueError
                payload["semester"] = str(semester)
            except ValueError:
                return None, "Semester harus berupa angka antara 1 sampai 14."

    if module == "skripsi":
        try:
            date.fromisoformat(payload["tanggal_ujian"])
        except ValueError:
            return None, "Tanggal ujian harus menggunakan format YYYY-MM-DD."

    for field in ("jam_mulai", "jam_selesai"):
        try:
            datetime.strptime(payload[field], "%H:%M")
        except ValueError:
            return None, f"{field} harus menggunakan format HH:MM."

    if payload["jam_selesai"] <= payload["jam_mulai"]:
        return None, "Jam selesai harus lebih besar daripada jam mulai."

    # Batasi panjang input dan simpan hanya field yang dikenal frontend.
    for key, value in payload.items():
        if len(value) > 1000:
            return None, f"Nilai field {key} terlalu panjang (maksimal 1000 karakter)."

    return payload, None


def insert_history(
    connection: sqlite3.Connection,
    module: str,
    action: str,
    description: str,
    *,
    record_id: int | None = None,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
    queue_id: int | None = None,
    queue_payload: dict[str, Any] | None = None,
) -> None:
    connection.execute(
        """INSERT INTO history
           (module, action, record_id, before_json, after_json,
            queue_id, queue_payload_json, description, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            module,
            action,
            record_id,
            json_dump(before) if before is not None else None,
            json_dump(after) if after is not None else None,
            queue_id,
            json_dump(queue_payload) if queue_payload is not None else None,
            description,
            utc_now(),
        ),
    )


def insert_schedule(
    connection: sqlite3.Connection,
    module: str,
    payload: dict[str, Any],
    record_id: int | None = None,
) -> int:
    now = utc_now()
    if record_id is None:
        cursor = connection.execute(
            "INSERT INTO schedules(module, data_json, created_at, updated_at) VALUES (?, ?, ?, ?)",
            (module, json_dump(payload), now, now),
        )
        return int(cursor.lastrowid)

    connection.execute(
        """INSERT INTO schedules(id, module, data_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)""",
        (record_id, module, json_dump(payload), now, now),
    )
    return record_id


def schedule_object(row: sqlite3.Row) -> dict[str, Any]:
    result = json_load(row["data_json"])
    result["id"] = row["id"]
    result["created_at"] = row["created_at"]
    result["updated_at"] = row["updated_at"]
    return result


def sort_key(item: dict[str, Any], field: str):
    value = str(item.get(field, "") or "").strip()
    if field == "hari":
        day = DAY_ORDER.get(value.casefold(), 99)
        return (day, value.casefold())
    return (value.casefold())


def create_app(test_config: dict[str, Any] | None = None) -> Flask:
    app = Flask(__name__)
    app.config.from_mapping(
        DATABASE_PATH=os.environ.get("DATABASE_PATH", str(DEFAULT_DB_PATH)),
        JSON_AS_ASCII=False,
    )
    if test_config:
        app.config.update(test_config)

    # Frontend statis dapat berjalan di localhost:5500 atau domain Vercel.
    # Tidak menggunakan cookie/session, sehingga origin wildcard dapat dipakai.
    @app.after_request
    def add_cors_headers(response):
        response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, Accept"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
        return response

    init_database(app.config["DATABASE_PATH"])

    @app.get("/api/health")
    def health():
        return jsonify({
            "success": True,
            "service": "Sistem Akademik API",
            "status": "ok",
            "modules": ["kelas", "skripsi"],
        })

    @app.get("/api/<slug>")
    def list_schedules(slug: str):
        module = get_module(slug)
        if not module:
            return api_error("Modul tidak ditemukan.", 404)

        search = request.args.get("q", "").strip().casefold()
        sort_by = request.args.get("sort_by", "")
        order = request.args.get("order", "asc").casefold()
        if sort_by and sort_by not in FIELDS[module]["sort"]:
            return api_error("Kolom pengurutan tidak diizinkan.", 400)
        if order not in {"asc", "desc"}:
            return api_error("Parameter order harus asc atau desc.", 400)

        with database(app) as connection:
            rows = connection.execute(
                "SELECT * FROM schedules WHERE module = ? ORDER BY id DESC", (module,)
            ).fetchall()
            items = [schedule_object(row) for row in rows]

        if search:
            items = [
                item for item in items
                if search in " ".join(str(value) for value in item.values()).casefold()
            ]
        if sort_by:
            items.sort(key=lambda item: sort_key(item, sort_by), reverse=(order == "desc"))

        return jsonify({"success": True, "items": items, "total": len(items)})

    @app.post("/api/<slug>")
    def create_schedule(slug: str):
        module = get_module(slug)
        if not module:
            return api_error("Modul tidak ditemukan.", 404)
        payload, error = normalize_payload(module, request.get_json(silent=True))
        if error:
            return api_error(error, 400)

        with database(app) as connection:
            record_id = insert_schedule(connection, module, payload)
            insert_history(
                connection, module, "create", f"Menambahkan jadwal: {primary_label(module, payload)}",
                record_id=record_id, after=payload,
            )
            row = connection.execute("SELECT * FROM schedules WHERE id = ?", (record_id,)).fetchone()
        return jsonify({"success": True, "message": "Jadwal berhasil disimpan.", "item": schedule_object(row)}), 201

    @app.delete("/api/<slug>/<int:record_id>")
    def delete_schedule(slug: str, record_id: int):
        module = get_module(slug)
        if not module:
            return api_error("Modul tidak ditemukan.", 404)

        with database(app) as connection:
            row = connection.execute(
                "SELECT * FROM schedules WHERE id = ? AND module = ?", (record_id, module)
            ).fetchone()
            if row is None:
                return api_error("Jadwal tidak ditemukan.", 404)
            before = json_load(row["data_json"])
            connection.execute("DELETE FROM schedules WHERE id = ? AND module = ?", (record_id, module))
            insert_history(
                connection, module, "delete", f"Menghapus jadwal: {primary_label(module, before)}",
                record_id=record_id, before=before,
            )
        return jsonify({"success": True, "message": "Jadwal berhasil dihapus.", "id": record_id})

    @app.get("/api/<slug>/antrian")
    def get_queue(slug: str):
        module = get_module(slug)
        if not module:
            return api_error("Modul tidak ditemukan.", 404)
        with database(app) as connection:
            rows = connection.execute(
                "SELECT * FROM queues WHERE module = ? ORDER BY id ASC", (module,)
            ).fetchall()
        items = []
        for row in rows:
            payload = json_load(row["payload_json"])
            payload.update({"id": row["id"], "created_at": row["created_at"]})
            items.append(payload)
        return jsonify({"success": True, "items": items, "total": len(items)})

    @app.post("/api/<slug>/antrian")
    def enqueue_schedule(slug: str):
        module = get_module(slug)
        if not module:
            return api_error("Modul tidak ditemukan.", 404)
        payload, error = normalize_payload(module, request.get_json(silent=True))
        if error:
            return api_error(error, 400)

        with database(app) as connection:
            cursor = connection.execute(
                "INSERT INTO queues(module, payload_json, created_at) VALUES (?, ?, ?)",
                (module, json_dump(payload), utc_now()),
            )
            queue_id = int(cursor.lastrowid)
            insert_history(
                connection, module, "enqueue", f"Menambahkan antrean: {primary_label(module, payload)}",
                queue_id=queue_id, queue_payload=payload,
            )
        return jsonify({"success": True, "message": "Permintaan berhasil dimasukkan ke antrean.", "queue_id": queue_id}), 201

    @app.post("/api/<slug>/antrian/proses")
    def process_queue(slug: str):
        module = get_module(slug)
        if not module:
            return api_error("Modul tidak ditemukan.", 404)

        with database(app) as connection:
            connection.execute("BEGIN IMMEDIATE")
            queue_row = connection.execute(
                "SELECT * FROM queues WHERE module = ? ORDER BY id ASC LIMIT 1", (module,)
            ).fetchone()
            if queue_row is None:
                return api_error("Antrean masih kosong.", 409)

            payload = json_load(queue_row["payload_json"])
            queue_id = int(queue_row["id"])
            connection.execute("DELETE FROM queues WHERE id = ?", (queue_id,))
            record_id = insert_schedule(connection, module, payload)
            insert_history(
                connection, module, "process_queue",
                f"Memproses antrean: {primary_label(module, payload)}",
                record_id=record_id, after=payload, queue_id=queue_id, queue_payload=payload,
            )
            row = connection.execute("SELECT * FROM schedules WHERE id = ?", (record_id,)).fetchone()

        return jsonify({"success": True, "message": "Antrean terdepan berhasil diproses.", "item": schedule_object(row)})

    @app.get("/api/<slug>/riwayat")
    def get_history(slug: str):
        module = get_module(slug)
        if not module:
            return api_error("Modul tidak ditemukan.", 404)
        with database(app) as connection:
            rows = connection.execute(
                """SELECT * FROM history
                   WHERE module = ? AND undone = 0
                   ORDER BY id DESC LIMIT 100""",
                (module,),
            ).fetchall()
        items = [
            {
                "id": row["id"],
                "aksi": action_label(row["action"]),
                "action": row["action"],
                "deskripsi": row["description"],
                "description": row["description"],
                "created_at": row["created_at"],
            }
            for row in rows
        ]
        return jsonify({"success": True, "items": items, "total": len(items)})

    @app.post("/api/<slug>/undo")
    def undo_last_action(slug: str):
        module = get_module(slug)
        if not module:
            return api_error("Modul tidak ditemukan.", 404)

        with database(app) as connection:
            connection.execute("BEGIN IMMEDIATE")
            history_row = connection.execute(
                """SELECT * FROM history
                   WHERE module = ? AND undone = 0
                   ORDER BY id DESC LIMIT 1""",
                (module,),
            ).fetchone()
            if history_row is None:
                return api_error("Belum ada perubahan yang bisa di-Undo.", 409)

            action = history_row["action"]
            record_id = history_row["record_id"]
            queue_id = history_row["queue_id"]
            before = json_load(history_row["before_json"])
            after = json_load(history_row["after_json"])
            queue_payload = json_load(history_row["queue_payload_json"])

            try:
                if action == "create":
                    connection.execute(
                        "DELETE FROM schedules WHERE id = ? AND module = ?", (record_id, module)
                    )
                elif action == "delete":
                    if before is None:
                        raise ValueError("Data asli untuk pemulihan tidak tersedia.")
                    insert_schedule(connection, module, before, record_id=record_id)
                elif action == "process_queue":
                    connection.execute(
                        "DELETE FROM schedules WHERE id = ? AND module = ?", (record_id, module)
                    )
                    if queue_id is None or queue_payload is None:
                        raise ValueError("Data antrean untuk pemulihan tidak tersedia.")
                    connection.execute(
                        """INSERT INTO queues(id, module, payload_json, created_at)
                           VALUES (?, ?, ?, ?)""",
                        (queue_id, module, json_dump(queue_payload), history_row["created_at"]),
                    )
                elif action == "enqueue":
                    connection.execute(
                        "DELETE FROM queues WHERE id = ? AND module = ?", (queue_id, module)
                    )
                else:
                    raise ValueError("Jenis perubahan ini belum mendukung Undo.")
            except sqlite3.IntegrityError:
                return api_error("Undo tidak dapat dilakukan karena ID data sudah digunakan.", 409)
            except ValueError as error:
                return api_error(str(error), 409)

            connection.execute("UPDATE history SET undone = 1 WHERE id = ?", (history_row["id"],))

        return jsonify({
            "success": True,
            "message": "Perubahan terakhir berhasil dibatalkan.",
            "action": action,
            "undone_history_id": history_row["id"],
        })

    @app.errorhandler(404)
    def not_found(_error):
        if request.path.startswith("/api/"):
            return api_error("Endpoint API tidak ditemukan.", 404)
        return jsonify({"message": "Not found"}), 404

    @app.errorhandler(500)
    def internal_error(_error):
        app.logger.exception("Terjadi kesalahan internal pada API")
        return api_error("Terjadi kesalahan internal pada server.", 500)

    return app


def primary_label(module: str, payload: dict[str, Any]) -> str:
    if module == "kelas":
        return str(payload.get("mata_kuliah") or payload.get("kode_mk") or "jadwal kelas")
    return str(payload.get("nama_mahasiswa") or payload.get("nim") or "ujian skripsi")


def action_label(action: str) -> str:
    return {
        "create": "Tambah jadwal",
        "delete": "Hapus jadwal",
        "enqueue": "Tambah antrean",
        "process_queue": "Proses antrean",
    }.get(action, action.replace("_", " ").title())


app = create_app()


if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    print("Sistem Akademik API aktif:")
    print(f"  http://{host}:{port}/api/health")
    print(f"  Database: {app.config['DATABASE_PATH']}")
    app.run(host=host, port=port, debug=debug)
