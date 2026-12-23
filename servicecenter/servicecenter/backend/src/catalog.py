import math


def _service(id, icon, name, desc, hours, car, bike, only=None):
    item = {"id": id, "icon": icon, "name": name, "desc": desc, "hours": hours,
            "price": {"car": car, "bike": bike}}
    if only:
        item["only"] = only
    return item


SERVICES = [
    _service("oil", "🛢️", "Oil & Filter Change", "Engine oil, oil filter and top-up of fluids.", 1, 1800, 650),
    _service("gen", "🔧", "General Service", "40-point inspection, cleaning and adjustments.", 3, 3500, 1200),
    _service("brake", "🛑", "Brake Service", "Pads/shoes check, disc skimming, brake fluid.", 2, 2800, 900),
    _service("tyre", "🛞", "Tyre & Alignment", "Rotation, balancing, wheel alignment.", 1.5, 1500, 500),
    _service("batt", "🔋", "Battery Check/Replace", "Load test and replacement if required.", 1, 1200, 450),
    _service("ac", "❄️", "AC Service", "Gas top-up, filter and vent cleaning.", 2, 2400, 0, "car"),
    _service("chain", "⛓️", "Chain & Sprocket Kit", "Chain lube, adjustment or kit replacement.", 1, 0, 750, "bike"),
    _service("wash", "✨", "Wash & Detailing", "Foam wash, interior vacuum, polish.", 2, 1400, 500),
]
PAY_METHODS = [
    {"id": "upi", "icon": "📱", "name": "UPI", "hint": "GPay, PhonePe, Paytm, BHIM"},
    {"id": "card", "icon": "💳", "name": "Credit / Debit Card", "hint": "Visa, Mastercard, RuPay"},
    {"id": "netbanking", "icon": "🏦", "name": "Net Banking", "hint": "All major Indian banks"},
    {"id": "cash", "icon": "💵", "name": "Pay at workshop", "hint": "Cash / card / UPI on delivery"},
]
BANKS = ["State Bank of India", "HDFC Bank", "ICICI Bank", "Axis Bank",
         "Kotak Mahindra Bank", "Indian Bank", "Canara Bank", "Bank of Baroda"]
SLOTS = ["09:00", "10:00", "11:00", "12:00", "14:00", "15:00", "16:00", "17:00"]
STATUS_FLOW = ["Pending", "Confirmed", "In Progress", "Ready", "Completed"]
SLOT_CAPACITY, PICKUP_FEE, GST = 2, 299, 0.18
MAX_DAYS_AHEAD = 60


def quote(vehicle_type: str, service_ids: list, pickup: bool) -> dict:
    items = [s for i in service_ids for s in SERVICES if s["id"] == i]
    subtotal = sum(s["price"][vehicle_type] for s in items)
    pick = PICKUP_FEE if pickup else 0
    tax = math.floor((subtotal + pick) * GST + 0.5)  # same rounding as JavaScript
    return {"subtotal": subtotal, "pickup": pick, "tax": tax,
            "total": subtotal + pick + tax, "hours": sum(s["hours"] for s in items)}
