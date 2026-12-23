# ServiceCenter (Python backend)

Needs Python 3.10 or newer.

## Run

    cd backend
    python -m venv .venv
    source .venv/bin/activate        # Windows: .venv\Scripts\activate
    pip install -r requirements.txt
    python server.py                 # http://localhost:3000

## Signing in

- To try it with demo accounts, set `DEMO_MODE=true` in `backend/.env` before the first run.
  The accounts are listed on the sign-in page.
- With `DEMO_MODE=false` there are no accounts yet. Create them:

      python create_user.py admin "Your Name" you@example.com
      python create_user.py mechanic "Mechanic Name" mech@example.com --skill "Two-wheelers"

## Test

    python -m unittest discover -s tests

## Before going live

- Set `DEMO_MODE=false` and a long random `JWT_SECRET`.
- Remove the demo-account line from `frontend/index.html`.
- Payments are simulated. No gateway is connected, so "Paid" does not mean money arrived.
- Serve over HTTPS.
