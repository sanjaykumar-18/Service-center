import os
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

os.environ.update(DB_PATH=str(Path(tempfile.mkdtemp()) / "test.db"), DEMO_MODE="true",
                  JWT_SECRET="t" * 40, CORS_ORIGIN="")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient  # noqa: E402

from server import app  # noqa: E402

client = TestClient(app)


def sign_in(role, email):
    r = client.post("/api/auth/login",
                    json={"role": role, "email": email, "password": f"{role}123"})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


class Flow(unittest.TestCase):
    def test_booking_lifecycle_and_permissions(self):
        customer = sign_in("customer", "arun@example.com")
        other = sign_in("customer", "meena@example.com")
        mechanic = sign_in("mechanic", "priya@servicecenter.local")
        admin = sign_in("admin", "admin@servicecenter.com")
        draft = {"vehicleType": "car", "make": "Hyundai", "model": "Creta", "reg": "tn01ab1234",
                 "services": ["oil", "tyre"], "date": str(date.today() + timedelta(days=2)),
                 "slot": "10:00", "pickup": True, "address": "12 Anna Salai, Chennai",
                 "payMethod": "card", "payRef": "4111111111111111"}

        booking = client.post("/api/bookings", json=draft, headers=customer).json()["booking"]
        self.assertEqual(booking["id"], "SC-1004")
        self.assertEqual(booking["quote"]["total"], 4247)  # (1800+1500+299) * 1.18
        self.assertEqual(booking["payment"]["ref"], "")  # a full card number is never stored
        url = "/api/bookings/" + booking["id"]

        self.assertEqual(client.get(url, headers=other).status_code, 404)
        self.assertEqual(client.post(url + "/assign", json={}, headers=customer).status_code, 403)
        self.assertEqual(client.post(url + "/accept", headers=mechanic).status_code, 200)
        self.assertEqual(client.post(url + "/accept", headers=mechanic).status_code, 409)
        skip = client.post(url + "/status", json={"status": "Completed"}, headers=mechanic)
        self.assertEqual(skip.status_code, 403)
        step = client.post(url + "/status", json={"status": "In Progress"}, headers=mechanic)
        self.assertEqual(step.status_code, 200)
        self.assertEqual(client.post(url + "/cancel", headers=customer).status_code, 409)
        self.assertEqual(client.get("/api/bookings/stats", headers=admin).json()["collected"], 4247)

    def test_slot_capacity_and_auth(self):
        customer = sign_in("customer", "meena@example.com")
        draft = {"vehicleType": "bike", "make": "Honda", "model": "Activa", "reg": "TN02CD5678",
                 "services": ["wash"], "date": str(date.today() + timedelta(days=3)), "slot": "09:00"}
        codes = [client.post("/api/bookings", json=draft, headers=customer).status_code for _ in range(3)]
        self.assertEqual(codes, [201, 201, 409])
        self.assertEqual(client.get("/api/bookings").status_code, 401)
        bad = {"role": "admin", "email": "admin@servicecenter.com", "password": "nope"}
        self.assertEqual(client.post("/api/auth/login", json=bad).status_code, 401)


if __name__ == "__main__":
    unittest.main()
