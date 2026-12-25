import json
import os
import re
import secrets
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Body, Depends

from src import catalog
from src.db import now, transaction
from src.http import HttpError
from src.routes.meta import availability
from src.security import current_user, require, text

router = APIRouter()
TZ = ZoneInfo(os.getenv("TZ_NAME") or "Asia/Kolkata")
METHODS = {m["id"]: m["name"] for m in catalog.PAY_METHODS}
CLOSED = ("Completed", "Cancelled")


def rupees(n: int) -> str:
    head, tail = str(n)[:-3], str(n)[-3:]
    head = re.sub(r"(?<=\d)(?=(\d\d)+$)", ",", head)  # Indian grouping: 1,23,456
    return f"₹{head},{tail}" if head else f"₹{tail}"


def serialize(row) -> dict:
    return {**json.loads(row["data"]), "id": f"SC-{row['id']}", "customerId": str(row["customer_id"]),
            "mechanicId": str(row["mechanic_id"]) if row["mechanic_id"] else None,
            "date": row["date"], "slot": row["slot"], "status": row["status"]}


def note(booking: dict, message: str) -> None:
    booking["history"].append({"status": booking["status"], "at": now(), "note": message})


def payment(method: str, ref: str, collector=None) -> dict:
    if method == "card":  # keep at most the last four digits
        digits = re.fullmatch(r"•••• (\d{4})", ref)
        ref = f"•••• {digits[1]}" if digits else ""
    return {"method": method, "status": "Paid", "txnId": "TXN" + secrets.token_hex(5).upper(),
            "paidAt": now(), "ref": ref, "collectedBy": collector, "verified": collector is None}


def find(db, booking_id: str) -> dict:
    match = re.fullmatch(r"SC-(\d{1,12})", booking_id)
    row = match and db.execute("SELECT * FROM bookings WHERE id = ?", (int(match[1]),)).fetchone()
    if not row:
        raise HttpError(404, "Booking not found.")
    return serialize(row)


def save(db, b: dict) -> dict:
    extra = {k: v for k, v in b.items()
             if k not in ("id", "customerId", "mechanicId", "date", "slot", "status")}
    db.execute("UPDATE bookings SET mechanic_id = ?, status = ?, data = ? WHERE id = ?",
               (int(b["mechanicId"]) if b["mechanicId"] else None, b["status"],
                json.dumps(extra), int(b["id"][3:])))
    return {"booking": b}


def can_see(user: dict, b: dict) -> bool:
    if user["role"] == "admin":
        return True
    if user["role"] == "customer":
        return b["customerId"] == user["id"]
    return b["mechanicId"] == user["id"] or (b["mechanicId"] is None and b["status"] == "Pending")


def find_visible(db, booking_id: str, user: dict) -> dict:
    b = find(db, booking_id)
    if not can_see(user, b):
        raise HttpError(404, "Booking not found.")
    return b


def mine(db, user: dict) -> list:
    sql, args = "SELECT * FROM bookings", ()
    if user["role"] != "admin":
        column = "customer_id" if user["role"] == "customer" else "mechanic_id"
        sql, args = f"{sql} WHERE {column} = ?", (int(user["id"]),)
    return [serialize(r) for r in db.execute(sql + " ORDER BY id DESC", args)]


def validate_draft(body: dict) -> dict:
    kind = body.get("vehicleType")
    if kind not in ("car", "bike"):
        raise HttpError(400, "Choose car or bike.")
    make, model = text(body, "make", 40), text(body, "model", 40)
    if not make or not model:
        raise HttpError(400, "Please enter the vehicle make and model.")
    reg = text(body, "reg", 14)
    if not re.fullmatch(r"[A-Za-z0-9 -]{5,14}", reg):
        raise HttpError(400, "Please enter a valid registration number.")
    try:
        odo = int(float(body.get("odo") or 0))
    except (TypeError, ValueError, OverflowError):
        raise HttpError(400, "Invalid odometer reading.")
    if not 0 <= odo <= 10_000_000:
        raise HttpError(400, "Invalid odometer reading.")

    chosen = body.get("services")
    allowed = {s["id"] for s in catalog.SERVICES if s.get("only", kind) == kind}
    if not isinstance(chosen, list) or not chosen:
        raise HttpError(400, "Select at least one service.")
    if not all(isinstance(s, str) and s in allowed for s in chosen):
        raise HttpError(400, "Invalid service selection.")

    day, slot = text(body, "date", 10), text(body, "slot", 5)
    today = datetime.now(TZ).date()
    try:
        chosen_day = date.fromisoformat(day)
    except ValueError:
        raise HttpError(400, "Choose a valid date.")
    if not today <= chosen_day <= today + timedelta(days=catalog.MAX_DAYS_AHEAD):
        raise HttpError(400, "Choose a valid date.")
    if slot not in catalog.SLOTS:
        raise HttpError(400, "Choose a time slot.")

    pickup = body.get("pickup") is True
    address = text(body, "address", 300) if pickup else ""
    if pickup and len(address) < 8:
        raise HttpError(400, "Enter your pick-up address.")
    method = text(body, "payMethod", 20) or "cash"
    if method not in METHODS:
        raise HttpError(400, "Choose a payment method.")

    return {"vehicle": {"type": kind, "make": make, "model": model, "reg": reg.upper(), "odo": odo},
            "services": list(dict.fromkeys(chosen)), "date": chosen_day.isoformat(), "slot": slot,
            "pickup": pickup, "address": address, "notes": text(body, "notes", 500),
            "method": method, "ref": text(body, "payRef", 60)}


@router.post("", status_code=201)
def create(body: dict = Body(default={}), user: dict = Depends(require("customer"))):
    d = validate_draft(body)
    method, ref, day, slot = d.pop("method"), d.pop("ref"), d.pop("date"), d.pop("slot")
    total = catalog.quote(d["vehicle"]["type"], d["services"], d["pickup"])
    data = {**d, "customerName": user["name"], "customerPhone": user["phone"], "quote": total,
            "createdAt": now(), "payment": {"method": "cash", "status": "Unpaid"},
            "history": [{"status": "Pending", "at": now(), "note": "Booking received"}]}
    if method != "cash":  # demo payment: no gateway is called
        data["payment"] = payment(method, ref)
        data["history"].append({"status": "Pending", "at": now(),
                                "note": f"Payment of {rupees(total['total'])} received via {METHODS[method]}"})
    with transaction(write=True) as db:
        if not any(s["slot"] == slot and s["left"] for s in availability(db, day)):
            raise HttpError(409, "That time slot was just taken. Please choose another.")
        if getattr(db, "connection", None) is not None:  # PostgreSQL adapter
            new_id = db.execute(
                "INSERT INTO bookings (customer_id, date, slot, status, data) "
                "VALUES (?,?,?,'Pending',?) RETURNING id",
                (int(user["id"]), day, slot, json.dumps(data))).fetchone()["id"]
        else:
            new_id = db.execute(
                "INSERT INTO bookings (customer_id, date, slot, status, data) VALUES (?,?,?,'Pending',?)",
                (int(user["id"]), day, slot, json.dumps(data))).lastrowid
        return {"booking": find(db, f"SC-{new_id}")}


@router.get("")
def list_bookings(user: dict = Depends(current_user)):
    with transaction() as db:
        return {"bookings": mine(db, user)}


# /open and /stats must be declared before /{booking_id}
@router.get("/open")
def open_jobs(_user: dict = Depends(require("mechanic", "admin"))):
    with transaction() as db:
        rows = db.execute("SELECT * FROM bookings WHERE status = 'Pending' AND mechanic_id IS NULL"
                          " ORDER BY date, slot, id")
        return {"bookings": [serialize(r) for r in rows]}


@router.get("/stats")
def stats(user: dict = Depends(current_user)):
    with transaction() as db:
        items = mine(db, user)

    def count(*statuses):
        return sum(b["status"] in statuses for b in items)

    def money(keep):
        return sum(b["quote"]["total"] for b in items if keep(b))

    return {
        "total": len(items), "pending": count("Pending"), "confirmed": count("Confirmed"),
        "active": count("In Progress", "Ready"), "completed": count("Completed"),
        "cancelled": count("Cancelled"),
        "toVerify": sum(b["payment"]["status"] == "Paid" and b["payment"].get("verified") is False
                        for b in items),
        "collected": money(lambda b: b["payment"]["status"] == "Paid"),
        "outstanding": money(lambda b: b["payment"]["status"] == "Unpaid" and b["status"] != "Cancelled"),
        "revenue": money(lambda b: b["status"] == "Completed"),
        "pipeline": money(lambda b: b["status"] not in CLOSED),
    }


@router.get("/{booking_id}")
def get_one(booking_id: str, user: dict = Depends(current_user)):
    with transaction() as db:
        return {"booking": find_visible(db, booking_id, user)}


@router.post("/{booking_id}/accept")
def accept(booking_id: str, user: dict = Depends(require("mechanic"))):
    with transaction(write=True) as db:
        b = find(db, booking_id)
        if b["mechanicId"] or b["status"] != "Pending":
            raise HttpError(409, "Sorry, this job was already taken.")
        b["mechanicId"], b["status"] = user["id"], "Confirmed"
        note(b, f"Accepted by {user['name']}")
        return save(db, b)


@router.post("/{booking_id}/assign")
def assign(booking_id: str, body: dict = Body(default={}), _user: dict = Depends(require("admin"))):
    wanted = text(body, "mechanicId", 12)
    with transaction(write=True) as db:
        b = find(db, booking_id)
        if b["status"] in CLOSED:
            raise HttpError(409, "This booking can no longer be changed.")
        if not wanted:
            b["mechanicId"] = None
            if b["status"] == "Confirmed":
                b["status"] = "Pending"  # so it shows up in Open Jobs again
            note(b, "Mechanic unassigned")
        else:
            row = wanted.isdecimal() and db.execute(
                "SELECT name FROM users WHERE id = ? AND role = 'mechanic'", (int(wanted),)).fetchone()
            if not row:
                raise HttpError(400, "Unknown mechanic.")
            b["mechanicId"] = str(int(wanted))
            first = b["status"] == "Pending"
            if first:
                b["status"] = "Confirmed"
            note(b, f"{'Assigned' if first else 'Reassigned'} to {row['name']}")
        return save(db, b)


@router.post("/{booking_id}/status")
def set_status(booking_id: str, body: dict = Body(default={}),
               user: dict = Depends(require("mechanic", "admin"))):
    status, message = text(body, "status", 20), text(body, "note", 200)
    if status not in catalog.STATUS_FLOW:
        raise HttpError(400, "Unknown status.")
    with transaction(write=True) as db:
        b = find_visible(db, booking_id, user)
        if b["status"] == "Cancelled":
            raise HttpError(409, "Cancelled bookings cannot be updated.")
        if user["role"] == "mechanic":
            step = catalog.STATUS_FLOW.index(b["status"]) + 1
            if b["mechanicId"] != user["id"] or catalog.STATUS_FLOW[step:step + 1] != [status]:
                raise HttpError(403, "You can only move your own job to the next step.")
        b["status"] = status
        note(b, message or f"Status updated to {status}")
        return save(db, b)


@router.post("/{booking_id}/cancel")
def cancel(booking_id: str, user: dict = Depends(require("customer"))):
    with transaction(write=True) as db:
        b = find_visible(db, booking_id, user)
        if b["status"] not in ("Pending", "Confirmed"):
            raise HttpError(409, "Work has started — please contact support to cancel.")
        b["status"] = "Cancelled"
        note(b, "Cancelled by customer")
        if b["payment"]["status"] == "Paid":
            b["payment"]["status"] = "Refunded"
            note(b, f"Refund of {rupees(b['quote']['total'])} initiated to "
                    f"{METHODS[b['payment']['method']]} (3–5 working days)")
        return save(db, b)


@router.post("/{booking_id}/payment")
def pay(booking_id: str, body: dict = Body(default={}), user: dict = Depends(current_user)):
    method, ref = text(body, "method", 20) or "cash", text(body, "ref", 100)
    if method not in METHODS:
        raise HttpError(400, "Choose a payment method.")
    if user["role"] == "customer" and method == "cash":
        raise HttpError(400, "Choose an online payment method, or pay at the workshop.")
    with transaction(write=True) as db:
        b = find_visible(db, booking_id, user)
        if user["role"] == "mechanic" and b["mechanicId"] != user["id"]:
            raise HttpError(403, "You can only record payment for your own jobs.")
        if b["status"] == "Cancelled":
            raise HttpError(409, "This booking is cancelled.")
        if b["payment"]["status"] == "Paid":
            raise HttpError(409, "This booking is already paid.")
        collector = user["id"] if user["role"] == "mechanic" else None
        b["payment"] = payment(method, ref, collector)
        suffix = f" — collected by {user['name']} (awaiting admin verification)" if collector else ""
        note(b, f"Payment of {rupees(b['quote']['total'])} received via {METHODS[method]}{suffix}")
        return save(db, b)


@router.post("/{booking_id}/payment/verify")
def verify(booking_id: str, _user: dict = Depends(require("admin"))):
    with transaction(write=True) as db:
        b = find(db, booking_id)
        if b["payment"]["status"] != "Paid":
            raise HttpError(409, "No payment to verify.")
        b["payment"]["verified"] = True
        note(b, "Payment verified by admin")
        return save(db, b)
