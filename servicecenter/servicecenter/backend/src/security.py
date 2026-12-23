import logging
import os
import re
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, Request

from src.db import DEMO_MODE, transaction
from src.http import HttpError

SECRET = os.getenv("JWT_SECRET") or ""
if len(SECRET) < 32 or SECRET.startswith("change-me"):
    logging.warning("JWT_SECRET is missing, short or a placeholder. Using a temporary random "
                    "secret, so everyone is signed out whenever the server restarts.")
    SECRET = secrets.token_hex(32)


def _lifetime(value: str) -> timedelta:
    match = re.fullmatch(r"(\d+)\s*([smhd]?)", value.strip())
    if not match:
        raise SystemExit("JWT_EXPIRES_IN must look like 3600, 30m, 8h or 7d.")
    unit = {"": "seconds", "s": "seconds", "m": "minutes", "h": "hours", "d": "days"}[match[2]]
    return timedelta(**{unit: int(match[1])})


LIFETIME = _lifetime(os.getenv("JWT_EXPIRES_IN") or "8h")


def make_token(user_id: int) -> str:
    return jwt.encode({"sub": str(user_id), "exp": datetime.now(timezone.utc) + LIFETIME},
                      SECRET, algorithm="HS256")


def public_user(row) -> dict:
    user = {"id": str(row["id"]), "role": row["role"], "name": row["name"],
            "email": row["email"], "phone": row["phone"]}
    if row["role"] == "mechanic":
        user["skill"] = row["skill"]
    return user


def current_user(request: Request) -> dict:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HttpError(401, "Please sign in.")
    try:
        user_id = int(jwt.decode(token, SECRET, algorithms=["HS256"],
                                 options={"require": ["exp", "sub"]})["sub"])
    except (jwt.PyJWTError, ValueError):
        raise HttpError(401, "Your session has expired. Please sign in again.")
    with transaction() as db:
        row = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row or (row["is_demo"] and not DEMO_MODE):
        raise HttpError(401, "Please sign in.")
    return public_user(row)


def require(*roles: str):
    def check(user: dict = Depends(current_user)) -> dict:
        if user["role"] not in roles:
            raise HttpError(403, "You are not allowed to do that.")
        return user
    return check


def text(body: dict, key: str, limit: int = 100) -> str:
    """A trimmed string field from a JSON body; '' when absent."""
    value = body.get(key)
    if value is None:
        return ""
    if not isinstance(value, str) or len(value) > limit:
        raise HttpError(400, f"Invalid value for '{key}'.")
    return value.strip()
