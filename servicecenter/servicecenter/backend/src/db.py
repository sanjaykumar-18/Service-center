import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

import bcrypt

DATABASE_URL = (os.getenv("DATABASE_URL") or "").strip()
USE_POSTGRES = bool(DATABASE_URL)
BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = (BASE_DIR / (os.getenv("DB_PATH") or "./data/servicecenter.db")).resolve()
DEMO_MODE = (os.getenv("DEMO_MODE") or "").strip().lower() == "true"

SQLITE_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer','mechanic','admin')),
  phone TEXT NOT NULL DEFAULT '',
  skill TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  mechanic_id INTEGER REFERENCES users(id),
  date TEXT NOT NULL,
  slot TEXT NOT NULL,
  status TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bookings_by_date ON bookings (date, slot);
"""

POSTGRES_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer','mechanic','admin')),
  phone TEXT NOT NULL DEFAULT '',
  skill TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id BIGSERIAL PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES users(id),
  mechanic_id BIGINT REFERENCES users(id),
  date TEXT NOT NULL,
  slot TEXT NOT NULL,
  status TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bookings_by_date ON bookings (date, slot);
"""

DEMO_USERS = [
    ("admin", "Admin", "admin@servicecenter.com", "admin123", "+91 90000 00001", ""),
    ("customer", "Arun Kumar", "arun@example.com", "customer123", "+91 98765 43210", ""),
    ("customer", "Meena Raj", "meena@example.com", "customer123", "+91 98450 11122", ""),
    ("mechanic", "Priya Natarajan", "priya@servicecenter.local", "mechanic123", "+91 90000 00004", "Engine & Electrical"),
    ("mechanic", "Ravi Shankar", "ravi@servicecenter.local", "mechanic123", "+91 90000 00005", "Two-wheelers"),
]


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class CompatRow(dict):
    """Mapping row that also supports SQLite-style numeric column access."""
    def __getitem__(self, key):
        if isinstance(key, int):
            return list(super().values())[key]
        return super().__getitem__(key)

    def __iter__(self):
        return iter(super().values())


def _pg_row(cursor):
    names = [column.name for column in cursor.description]
    def make(values):
        return CompatRow(zip(names, values))
    return make


class PostgresConnection:
    def __init__(self, connection):
        self.connection = connection

    def execute(self, sql, params=()):
        return self.connection.execute(sql.replace("?", "%s"), params)

    def close(self):
        self.connection.close()


@contextmanager
def transaction(write: bool = False):
    """One database connection per operation; write transactions serialize booking changes."""
    if USE_POSTGRES:
        import psycopg
        from psycopg.rows import tuple_row
        con = psycopg.connect(DATABASE_URL, row_factory=_pg_row)
        db = PostgresConnection(con)
        try:
            db.execute("BEGIN")
            if write:
                db.execute("SELECT pg_advisory_xact_lock(741852963)")
            yield db
            con.commit()
        except Exception:
            con.rollback()
            raise
        finally:
            con.close()
    else:
        con = sqlite3.connect(DB_PATH, timeout=10, isolation_level=None)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys = ON")
        try:
            con.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield con
            con.execute("COMMIT")
        finally:
            con.close()


def add_user(con, role, name, email, password, phone="", skill="", is_demo=False) -> int:
    hashed = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
    if USE_POSTGRES:
        row = con.execute(
            "INSERT INTO users (role, name, email, password_hash, phone, skill, is_demo, created_at) "
            "VALUES (?,?,?,?,?,?,?,?) RETURNING id",
            (role, name, email.strip().lower(), hashed, phone, skill, int(is_demo), now()),
        ).fetchone()
        return row["id"]
    return con.execute(
        "INSERT INTO users (role, name, email, password_hash, phone, skill, is_demo, created_at)"
        " VALUES (?,?,?,?,?,?,?,?)",
        (role, name, email, hashed, phone, skill, int(is_demo), now()),
    ).lastrowid


def init() -> None:
    if USE_POSTGRES:
        import psycopg
        from psycopg.rows import tuple_row
        con = psycopg.connect(DATABASE_URL, row_factory=tuple_row)
        try:
            con.execute(POSTGRES_SCHEMA)
            for table, needed in (("users", {"password_hash", "is_demo", "skill"}),
                                  ("bookings", {"customer_id", "mechanic_id", "data"})):
                rows = con.execute(
                    "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = %s",
                    (table,),
                ).fetchall()
                have = {r["column_name"] for r in rows}
                if not needed <= have:
                    raise SystemExit(f"PostgreSQL table '{table}' is missing required columns.")
            con.commit()
        finally:
            con.close()
    else:
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        con = sqlite3.connect(DB_PATH)
        try:
            con.executescript(SQLITE_SCHEMA)
            for table, needed in (("users", {"password_hash", "is_demo", "skill"}),
                                  ("bookings", {"customer_id", "mechanic_id", "data"})):
                have = {row[1] for row in con.execute(f"PRAGMA table_info({table})")}
                if not needed <= have:
                    raise SystemExit(
                        f"{DB_PATH} has a different '{table}' table (probably from the Node app). "
                        "Point DB_PATH at a new file, or migrate the old data first.")
        finally:
            con.close()

    if DEMO_MODE:
        with transaction(write=True) as db:
            if not db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
                for user in DEMO_USERS:
                    add_user(db, *user, is_demo=True)
                if USE_POSTGRES:
                    db.execute("SELECT setval(pg_get_serial_sequence('bookings','id'), 1003, true)")
                else:
                    db.execute("INSERT INTO sqlite_sequence (name, seq) VALUES ('bookings', 1003)")


init()
