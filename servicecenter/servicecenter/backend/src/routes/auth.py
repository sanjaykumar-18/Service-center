import re
import time

import bcrypt
from fastapi import APIRouter, Body, Depends, Request

from src.db import DEMO_MODE, DEMO_USERS, add_user, transaction
from src.http import HttpError
from src.security import current_user, make_token, public_user, text

router = APIRouter()

WINDOW, MAX_FAILURES = 15 * 60, 10
failures: dict[str, list[float]] = {}  # per client IP; in memory, one server process


@router.post("/login")
def login(request: Request, body: dict = Body(default={})):
    ip = request.client.host if request.client else "?"
    recent = [t for t in failures.get(ip, []) if time.monotonic() - t < WINDOW]
    if len(recent) >= MAX_FAILURES:
        raise HttpError(429, "Too many failed attempts. Please try again later.")

    role, email = text(body, "role", 20), text(body, "email", 200).lower()
    password = body.get("password")
    password = password.encode() if isinstance(password, str) else b""
    with transaction() as db:
        row = db.execute("SELECT * FROM users WHERE email = ? AND role = ?", (email, role)).fetchone()

    if (not row or (row["is_demo"] and not DEMO_MODE) or len(password) > 72
            or not bcrypt.checkpw(password, row["password_hash"].encode())):
        failures[ip] = recent + [time.monotonic()]
        raise HttpError(401, "Invalid email or password for this role.")
    failures.pop(ip, None)
    return {"token": make_token(row["id"]), "user": public_user(row)}


@router.post("/register", status_code=201)
def register(body: dict = Body(default={})):
    name, email, phone = text(body, "name", 80), text(body, "email", 200).lower(), text(body, "phone", 20)
    password = body.get("password")
    if not name:
        raise HttpError(400, "Please enter your full name.")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HttpError(400, "Please enter a valid email address.")
    if not isinstance(password, str) or len(password) < 8 or len(password.encode()) > 72:
        raise HttpError(400, "Password must be 8 to 72 characters.")
    with transaction(write=True) as db:
        if db.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
            raise HttpError(409, "An account with this email already exists.")
        user_id = add_user(db, "customer", name, email, password, phone)  # role is never client-chosen
        row = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return {"token": make_token(user_id), "user": public_user(row)}


@router.get("/me")
def me(user: dict = Depends(current_user)):
    return {"user": user}


@router.get("/demo-users")
def demo_users(role: str = ""):
    if not DEMO_MODE:
        raise HttpError(404, "Unknown API route.")
    passwords = {u[2]: u[3] for u in DEMO_USERS}  # only the seeded accounts, never real ones
    with transaction() as db:
        rows = db.execute("SELECT * FROM users WHERE is_demo = 1 AND role = ? ORDER BY id", (role,)).fetchall()
    return {"users": [{**public_user(r), "password": passwords.get(r["email"], "")} for r in rows]}
