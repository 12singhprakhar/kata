import os
import secrets
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path

from auth import router
from bookings import router as bookings
from database import DEFAULT_DATABASE, migrate, sqlite_engine
from events import browse, management
from events import router as admin_events
from fastapi import FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


def create_app(path: Path = DEFAULT_DATABASE) -> FastAPI:
    engine = sqlite_engine(path)

    @asynccontextmanager
    async def lifespan(app):
        migrate(engine)
        try:
            yield
        finally:
            engine.dispose()

    app = FastAPI(title="Event Ticket Booking", lifespan=lifespan)
    key = os.getenv("JWT_SECRET") or secrets.token_urlsafe(48)
    if len(key.encode()) < 32:
        raise ValueError("JWT_SECRET requires at least 32 bytes")
    app.state.jwt_key = key
    app.include_router(router)
    app.include_router(admin_events)
    app.include_router(management)
    app.include_router(browse)
    app.include_router(bookings)
    app.state.clock = lambda: datetime.now(UTC)
    app.state.engine = engine

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        if request.url.path.startswith("/api/auth/"):
            return JSONResponse(
                status_code=422,
                content={"detail": "Provide only a valid email and password. "
                         "Registration requires a password of 12-256 characters."},
            )
        return await request_validation_exception_handler(request, exc)

    @app.get("/health")
    def health():
        with engine.connect() as connection:
            connection.exec_driver_sql("SELECT count(*) FROM sqlite_master")
        return {"database": "ok"}

    return app


app = create_app()
