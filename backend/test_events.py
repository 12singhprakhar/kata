import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect

from auth import users
from database import sqlite_engine
from main import create_app


def test_upgrade_existing_accounts(tmp_path):
    path = tmp_path / "existing.sqlite3"
    engine = sqlite_engine(path)
    users.metadata.create_all(engine)
    with engine.begin() as db:
        db.execute(users.insert().values(email="old@example.com", password_hash="existing"))
    engine.dispose()
    for _ in range(2):
        with TestClient(create_app(path)) as client:
            engine = client.app.state.engine
            assert {"users", "events", "bookings", "alembic_version"} <= set(inspect(engine).get_table_names())
            with engine.connect() as first, engine.connect() as second:
                for db in (first, second):
                    assert db.exec_driver_sql("PRAGMA foreign_keys").scalar() == 1
                assert first.exec_driver_sql("SELECT email FROM users").scalar_one() == "old@example.com"
