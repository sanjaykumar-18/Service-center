import logging
import os
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")  # before the src imports, which read the environment

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from src import db  # noqa: F401  (creates tables + demo data)
from src.http import HttpError
from src.routes import auth, bookings, meta

MAX_BODY = 20 * 1024

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


def error(status: int, message: str) -> JSONResponse:
    return JSONResponse({"error": message}, status_code=status)


@app.middleware("http")
async def limits_and_headers(request: Request, call_next):
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BODY:
            break

    if len(body) > MAX_BODY:
        response = error(413, "Request too large.")
    else:
        request._body = bytes(body)  # hand the consumed body on to the route
        try:
            response = await call_next(request)
        except Exception:
            logging.exception("Unhandled error")
            response = error(500, "Something went wrong on our side. Please try again.")

    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers.setdefault("Cache-Control", "no-store")
    return response


if os.getenv("CORS_ORIGIN"):
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[s.strip() for s in os.environ["CORS_ORIGIN"].split(",")],
        allow_methods=["*"],
        allow_headers=["*"],
        allow_credentials=False,
    )


@app.exception_handler(HttpError)
async def handle_http_error(_request: Request, exc: HttpError):
    return error(exc.status, exc.message)


@app.exception_handler(HTTPException)
async def handle_framework_error(_request: Request, exc: HTTPException):
    return error(exc.status_code, str(exc.detail))


@app.exception_handler(RequestValidationError)
async def handle_validation_error(_request: Request, exc: RequestValidationError):
    if any(e["type"] == "json_invalid" for e in exc.errors()):
        return error(400, "Invalid JSON.")
    return error(400, "Invalid request.")


@app.get("/api/health")
def health():
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    return {"ok": True, "time": now.replace("+00:00", "Z")}


app.include_router(auth.router, prefix="/api/auth")
app.include_router(bookings.router, prefix="/api/bookings")
app.include_router(meta.router, prefix="/api")

METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"]


@app.api_route("/api", methods=METHODS)
@app.api_route("/api/{path:path}", methods=METHODS)
def unknown_api_route(path: str = ""):
    raise HttpError(404, "Unknown API route.")


class Frontend(StaticFiles):
    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


# Serve the frontend from the same origin (no CORS needed).
FRONTEND = (BASE_DIR / (os.getenv("FRONTEND_DIR") or "../frontend")).resolve()
if (FRONTEND / "index.html").exists():
    app.mount("/", Frontend(directory=FRONTEND, html=True))

if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT") or 3000)
    print(f"ServiceCenter running on http://localhost:{port}")
    uvicorn.run(app, host="0.0.0.0", port=port, server_header=False)
