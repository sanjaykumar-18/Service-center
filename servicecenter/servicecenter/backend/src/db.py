import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

import bcrypt

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = (BASE_DIR / (os.getenv("DB_PATH") or "./data/servicecenter.db")).resolve()
DEMO_MODE = (os.getenv("DEMO_MODE") or "").strip().lower() == "true"

SCHEMA = """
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
  data TEXT NOT NULL  -- JSON: vehicle, services, quote, payment, history, ...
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


@contextmanager
def transaction(write: bool = False):
    """One connection per request. write=True takes the write lock up front,
    so two people cannot grab the same slot or job at once."""
    con = sqlite3.connect(DB_PATH, timeout=10, isolation_level=None)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    try:
        con.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield con
        con.execute("COMMIT")
    finally:
        con.close()  # closing rolls back anything uncommitted


def add_user(con, role, name, email, password, phone="", skill="", is_demo=False) -> int:
    hashed = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
    return con.execute(
        "INSERT INTO users (role, name, email, password_hash, phone, skill, is_demo, created_at)"
        " VALUES (?,?,?,?,?,?,?,?)",
        (role, name, email, hashed, phone, skill, int(is_demo), now()),
    ).lastrowid


def init() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    try:
        con.executescript(SCHEMA)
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
                # first booking number is SC-1004, as in the local demo
                db.execute("INSERT INTO sqlite_sequence (name, seq) VALUES ('bookings', 1003)")


init()
