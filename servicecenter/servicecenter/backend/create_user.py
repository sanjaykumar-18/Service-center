"""Create a real account:  python create_user.py admin "Full Name" you@example.com"""
import argparse
import getpass
import sqlite3

try:
    import psycopg
except ImportError:
    psycopg = None
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")

from src.db import add_user, transaction  # noqa: E402

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("role", choices=["admin", "mechanic", "customer"])
p.add_argument("name")
p.add_argument("email")
p.add_argument("--phone", default="")
p.add_argument("--skill", default="")
a = p.parse_args()

password = getpass.getpass("Password (8 to 72 characters): ")
if not 8 <= len(password) or len(password.encode()) > 72:
    raise SystemExit("Password must be 8 to 72 characters.")
try:
    with transaction(write=True) as db:
        add_user(db, a.role, a.name, a.email, password, a.phone, a.skill)
except (sqlite3.IntegrityError, psycopg.errors.UniqueViolation if psycopg else sqlite3.IntegrityError):
    raise SystemExit("An account with this email already exists.")
print(f"Created {a.role}: {a.email}")
