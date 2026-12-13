import pytest
from fastapi.testclient import TestClient

from main import create_app

REGISTER = "/api/auth/register"
LOGIN = "/api/auth/login"
ACCOUNT = {"email": " Alice@Example.com ", "password": "sample-only-passphrase"}


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "auth.sqlite3")) as session:
        yield session


def test_register(client):
    response = client.post(REGISTER, json=ACCOUNT)
    assert response.status_code == 201
    assert response.json() == {"id": 1, "email": "alice@example.com", "is_admin": False}
    with client.app.state.engine.connect() as db:
        stored = db.exec_driver_sql("SELECT password_hash FROM users").scalar_one()
    assert stored.startswith("$argon2id$")


def test_duplicate(client):
    client.post(REGISTER, json=ACCOUNT)
    duplicate = client.post(REGISTER, json=dict(ACCOUNT, email="alice@example.com"))
    assert duplicate.status_code == 409


@pytest.mark.parametrize("extra", [{"role": "admin"}, {"is_admin": True},
                                   {"email": "bad"}, {"password": "short"}])
def test_reject_invalid_registration(client, extra):
    response = client.post(REGISTER, json=ACCOUNT | extra)
    assert response.status_code == 422
    assert ACCOUNT["password"] not in response.text
