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


URL = "/api/events"
DETAILS = dict(code="LIVE01", name="Live", venue="Hall", category="concert",
               starts_at="2030-01-01T10:00:00+05:30", price_minor=1250)
EVENT = dict(DETAILS, available_seats=5)


@pytest.fixture
def admin(tmp_path):
    with TestClient(create_app(tmp_path / "events.sqlite3")) as client:
        with client.app.state.engine.begin() as db:
            for role in (True, False):
                db.execute(users.insert().values(email=f"{role}@example.com",
                                                  password_hash="fixture", is_admin=role))
        client.headers["Authorization"] = token(client, 1)
        yield client


def token(client, user_id):
    import jwt

    return "Bearer " + jwt.encode({"sub": str(user_id), "exp": 4102444800},
                                  client.app.state.jwt_key)


def rows(client):
    with client.app.state.engine.connect() as db:
        return db.exec_driver_sql("SELECT * FROM events ORDER BY id").mappings().all()


def check_permissions(client, method, url, body=None):
    for authorization, status in [("", 401), (token(client, 2), 403)]:
        response = client.request(method, url, json=body, headers={"Authorization": authorization})
        assert response.status_code == status


def test_create(admin):
    check_permissions(admin, "POST", URL, EVENT)
    response = admin.post(URL, json=EVENT)
    assert response.status_code == 201
    expected = dict(EVENT, id=1, starts_at="2030-01-01T04:30:00Z")
    assert response.json() == expected
    assert rows(admin) == [expected]
    duplicate = admin.post(URL, json=dict(EVENT, name="Other"))
    assert duplicate.status_code == 409
    assert "code" in duplicate.json()["detail"]
    assert rows(admin) == [expected]


@pytest.mark.parametrize("invalid", [
    {"price_minor": -1}, {"price_minor": 1.5}, {"available_seats": -1},
    {"available_seats": 1.5}, {"available_seats": True}, {"available_seats": "2"},
    {"starts_at": "2030-01-01T12:00:00"}, {"code": " "},
])
def test_invalid_event(admin, invalid):
    assert admin.post(URL, json=EVENT | invalid).status_code == 422
    assert not rows(admin)
