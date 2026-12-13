import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from auth import router, users
from sqlalchemy import URL, create_engine, event


def create_app(path: Path = Path(__file__).with_name("tickets.sqlite3")) -> FastAPI:
    engine = create_engine(URL.create("sqlite", database=str(path)))

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    @asynccontextmanager
    async def lifespan(app):
        users.metadata.create_all(engine)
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
    app.state.engine = engine

    @app.get("/health")
    def health():
        with engine.connect() as connection:
            connection.exec_driver_sql("SELECT count(*) FROM sqlite_master")
        return {"database": "ok"}

    return app


app = create_app()
