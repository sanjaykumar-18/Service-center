from datetime import date

from fastapi import APIRouter, Depends, Query

from src import catalog
from src.db import transaction
from src.http import HttpError
from src.security import current_user, public_user, require

router = APIRouter()


def availability(db, day: str) -> list:
    taken = {
        row["slot"]: row["count"]
        for row in db.execute(
            "SELECT slot, COUNT(*) AS count FROM bookings "
            "WHERE date = ? AND status != 'Cancelled' GROUP BY slot",
            (day,),
        ).fetchall()
    }
    return [{"slot": s, "left": max(0, catalog.SLOT_CAPACITY - taken.get(s, 0))} for s in catalog.SLOTS]


@router.get("/meta")
def meta():
    return {"services": catalog.SERVICES, "slots": catalog.SLOTS, "statusFlow": catalog.STATUS_FLOW,
            "payMethods": catalog.PAY_METHODS, "banks": catalog.BANKS,
            "pickupFee": catalog.PICKUP_FEE, "gst": catalog.GST}


@router.get("/slots")
def slots(day: str = Query("", alias="date"), _user: dict = Depends(current_user)):
    try:
        date.fromisoformat(day)
    except ValueError:
        raise HttpError(400, "Choose a valid date.")
    with transaction() as db:
        return {"slots": availability(db, day)}


@router.get("/mechanics")
def mechanics(_user: dict = Depends(require("admin"))):
    with transaction() as db:
        rows = db.execute("SELECT * FROM users WHERE role = 'mechanic' ORDER BY id").fetchall()
    return {"mechanics": [public_user(r) for r in rows]}


@router.get("/users/names")
def names(user: dict = Depends(current_user)):
    # Staff see everyone; customers only need mechanic names (and their own).
    sql, args = "SELECT id, name FROM users", ()
    if user["role"] == "customer":
        sql, args = sql + " WHERE role = 'mechanic' OR id = ?", (int(user["id"]),)
    with transaction() as db:
        return {"names": {str(r["id"]): r["name"] for r in db.execute(sql, args)}}
