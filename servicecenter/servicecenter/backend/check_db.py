import os
import sqlite3
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

db_path = (BASE_DIR / (os.getenv("DB_PATH") or "./data/servicecenter.db")).resolve()
# Read-only: fails if the database is missing instead of creating an empty one.
db = sqlite3.connect(f"{db_path.as_uri()}?mode=ro", uri=True)

cursor = db.execute(
    "SELECT id, name, email, role, created_at FROM users ORDER BY id DESC"
)
headers = [c[0] for c in cursor.description]
rows = [["" if v is None else str(v) for v in row] for row in cursor]
widths = [max(len(x) for x in column) for column in zip(headers, *rows)]

for row in [headers, ["-" * w for w in widths], *rows]:
    print("  ".join(value.ljust(w) for value, w in zip(row, widths)))

total = db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
print("Total registered users:", total)

db.close()
