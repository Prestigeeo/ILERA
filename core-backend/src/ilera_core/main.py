"""Core API with persistent staff authentication, patient identity and cards."""

import secrets
import sqlite3
import time
from collections.abc import Callable
from contextlib import asynccontextmanager

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from ilera_core.audit import audit_router
from ilera_core.clinical import clinical_router
from ilera_core.config import Settings
from ilera_core.db import Database
from ilera_core.decisions import decisions_router
from ilera_core.grants import grants_router
from ilera_core.identity import identity_router
from ilera_core.impact import ImpactRegistry
from ilera_core.intelligence import IntelligenceClient
from ilera_core.orders import orders_router
from ilera_core.patient_portal import patient_portal_router
from ilera_core.schemas import AuthSession, LoginInput, Staff
from ilera_core.security import hash_password, token_hash, verify_password

COOKIE = "ilera_core_session"
STAFF_SELECT = """SELECT s.*, f.name AS facility_name, f.verification_status
FROM staff s JOIN facilities f ON f.facility_id=s.facility_id"""


def fail(status: int, code: str, message: str) -> None:
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


def audit(connection: sqlite3.Connection, staff: Staff, action: str, now: int) -> None:
    connection.execute(
        "INSERT INTO audit_events (event_id,actor_id,facility_id,action,occurred_at) VALUES (?, ?, ?, ?, ?)",
        (secrets.token_hex(16), staff.staff_id, staff.facility_id, action, now),
    )


def create_app(
    settings: Settings | None = None,
    clock: Callable[[], float] = time.time,
    intelligence_transport: httpx.BaseTransport | None = None,
) -> FastAPI:
    config = settings or Settings()
    database = Database(config.database_path)
    intelligence = IntelligenceClient(config, intelligence_transport)
    impact_registry = ImpactRegistry(config.reference_data_dir)
    # Equal-cost password verification for unknown accounts; never persisted or usable for login.
    dummy_password_hash = hash_password(secrets.token_urlsafe(32))

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        database.migrate()
        try:
            yield
        finally:
            intelligence.close()

    app = FastAPI(title="ILERA Core Backend", version="0.1.0", lifespan=lifespan)
    app.state.database = database
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
        allow_headers=["Content-Type", "Idempotency-Key", "Authorization"],
    )

    @app.middleware("http")
    async def browser_boundary(request: Request, call_next):
        correlation_id = secrets.token_hex(16)
        request.state.correlation_id = correlation_id
        origin = request.headers.get("origin")
        # Browser writes require a trusted origin. Requests without Origin remain available to
        # CLI/API clients, but a cross-site Fetch Metadata header is never accepted.
        if request.method not in {"GET", "HEAD", "OPTIONS"} and (
            (origin is not None and origin not in config.allowed_origins)
            or (origin is None and request.headers.get("sec-fetch-site") == "cross-site")
        ):
            response = JSONResponse(
                status_code=403,
                content={
                    "error": {
                        "code": "ORIGIN_FORBIDDEN",
                        "message": "Untrusted request origin.",
                        "correlation_id": correlation_id,
                    }
                },
            )
        else:
            response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Correlation-ID"] = correlation_id
        return response

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException):
        detail = (
            dict(exc.detail)
            if isinstance(exc.detail, dict)
            else {"code": "HTTP_ERROR", "message": exc.detail}
        )
        extras = {key: detail.pop(key) for key in ("duplicates", "existing_decision") if key in detail}
        return JSONResponse(
            status_code=exc.status_code,
            content={
                **extras,
                "error": {
                    **detail,
                    "correlation_id": request.state.correlation_id,
                },
            },
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        # Do not echo Pydantic's input values (especially passwords).
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Invalid request fields.",
                    "correlation_id": request.state.correlation_id,
                }
            },
        )

    @app.exception_handler(Exception)
    async def unexpected_error(request: Request, exc: Exception):
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_ERROR",
                    "message": "The request could not be completed.",
                    "correlation_id": request.state.correlation_id,
                }
            },
            headers={"Cache-Control": "no-store"},
        )

    def current_staff(request: Request) -> Staff:
        token = request.cookies.get(COOKIE)
        if not token or len(token) > 128:
            fail(401, "AUTH_REQUIRED", "An active staff session is required.")
        with database.connect() as connection:
            row = connection.execute(
                STAFF_SELECT + " JOIN sessions se ON se.staff_id=s.staff_id "
                "WHERE se.token_hash=? AND se.expires_at>? AND se.revoked_at IS NULL",
                (token_hash(token), int(clock())),
            ).fetchone()
        if row is None or not row["active"]:
            fail(401, "SESSION_INVALID", "The staff session is invalid or expired.")
        if row["verification_status"] != "VERIFIED":
            fail(403, "FACILITY_UNVERIFIED", "Facility access is not approved.")
        return Staff.model_validate(dict(row))

    @app.get("/health/live")
    def live():
        return {"status": "ok", "synthetic_only": True}

    @app.get("/health/ready")
    def ready():
        try:
            with database.connect() as connection:
                connection.execute("SELECT staff_id FROM staff LIMIT 1").fetchone()
        except sqlite3.Error:
            fail(503, "DATABASE_UNAVAILABLE", "Database is not ready.")
        return {"status": "ready", "synthetic_only": True}

    @app.post("/auth/login", response_model=AuthSession)
    def login(payload: LoginInput, request: Request, response: Response):
        now = int(clock())
        client_hash = token_hash(request.client.host if request.client else "unknown")
        # Serialize reservation so parallel requests cannot bypass the login limit.
        limited = False
        with database.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            connection.execute(
                "DELETE FROM login_attempts WHERE attempted_at<=?", (now - config.login_window_seconds,)
            )
            count = connection.execute(
                "SELECT count(*) FROM login_attempts WHERE client_hash=?", (client_hash,)
            ).fetchone()[0]
            if count >= config.login_limit:
                limited = True
            else:
                connection.execute("INSERT INTO login_attempts VALUES (?, ?)", (client_hash, now))
        if limited:
            fail(429, "LOGIN_RATE_LIMITED", "Too many login attempts. Try again later.")
        with database.connect() as connection:
            row = connection.execute(STAFF_SELECT + " WHERE s.email=?", (payload.email,)).fetchone()
            valid = verify_password(payload.password, row["password_hash"] if row else dummy_password_hash)
            if not valid or row is None or not row["active"]:
                fail(401, "INVALID_CREDENTIALS", "Invalid staff credentials.")
            if row["verification_status"] != "VERIFIED":
                fail(403, "FACILITY_UNVERIFIED", "Facility access is not approved.")
            staff = Staff.model_validate(dict(row))
            token = secrets.token_urlsafe(32)
            old_token = request.cookies.get(COOKIE)
            if old_token:
                connection.execute(
                    "UPDATE sessions SET revoked_at=? WHERE token_hash=?", (now, token_hash(old_token))
                )
            connection.execute("DELETE FROM sessions WHERE expires_at<=?", (now,))
            connection.execute(
                "INSERT INTO sessions VALUES (?, ?, ?, ?, NULL)",
                (token_hash(token), staff.staff_id, now, now + config.session_seconds),
            )
            audit(connection, staff, "STAFF_LOGIN", now)
        response.set_cookie(
            COOKIE,
            token,
            max_age=config.session_seconds,
            httponly=True,
            secure=config.cookie_secure,
            samesite="strict",
            path="/",
        )
        return AuthSession(staff=staff)

    @app.get("/auth/me", response_model=AuthSession)
    def me(staff: Staff = Depends(current_staff)):
        return AuthSession(staff=staff)

    @app.post("/auth/logout")
    def logout(request: Request, response: Response):
        token = request.cookies.get(COOKIE)
        if token:
            with database.connect() as connection:
                row = connection.execute(
                    STAFF_SELECT + " JOIN sessions se ON se.staff_id=s.staff_id "
                    "WHERE se.token_hash=? AND se.revoked_at IS NULL",
                    (token_hash(token),),
                ).fetchone()
                if row:
                    now = int(clock())
                    connection.execute(
                        "UPDATE sessions SET revoked_at=? WHERE token_hash=?", (now, token_hash(token))
                    )
                    audit(connection, Staff.model_validate(dict(row)), "STAFF_LOGOUT", now)
        response.delete_cookie(
            COOKIE, path="/", secure=config.cookie_secure, httponly=True, samesite="strict"
        )
        return {"ok": True}

    app.include_router(identity_router(database, current_staff, clock))
    app.include_router(audit_router(database, current_staff, clock))
    app.include_router(grants_router(database, current_staff, clock, expose_otp=config.expose_staff_otp))
    app.include_router(clinical_router(database, current_staff, clock))
    app.include_router(orders_router(database, current_staff, clock, intelligence))
    app.include_router(decisions_router(database, current_staff, clock, impact_registry))
    app.include_router(patient_portal_router(database, config, clock))
    return app


app = create_app()
