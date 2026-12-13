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


def test_login(client):
    import time

    import jwt

    client.post(REGISTER, json=ACCOUNT)
    result = client.post(LOGIN, json=dict(ACCOUNT, email="alice@example.com"))
    assert result.status_code == 200
    assert set(result.json()) == {"access_token", "token_type"}
    assert result.json()["token_type"] == "bearer"
    claims = jwt.decode(result.json()["access_token"], client.app.state.jwt_key,
                        algorithms=["HS256"])
    assert claims["sub"] == "1"
    assert 0 < claims["exp"] - time.time() <= 1800


def test_invalid_credentials(client):
    client.post(REGISTER, json=ACCOUNT)
    wrong = client.post(LOGIN, json=dict(ACCOUNT, password="bad"))
    unknown = client.post(LOGIN, json=dict(ACCOUNT, email="nobody@example.com"))
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json() == {"detail": "Invalid email or password"}


def add_test_routes(app):
    from typing import Annotated

    from auth import current_user, require_admin
    from fastapi import Depends

    @app.get("/private")
    def private(user: Annotated[object, Depends(current_user)]):
        return user

    @app.get("/admin")
    def admin(user: Annotated[object, Depends(require_admin)]):
        return user


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def test_access_control(client):
    import jwt

    add_test_routes(client.app)
    account = client.post(REGISTER, json=ACCOUNT).json()
    token = client.post(LOGIN, json=ACCOUNT).json()["access_token"]
    assert client.get("/private", headers=bearer(token)).json() == account
    assert client.get("/admin", headers=bearer(token)).status_code == 403
    assert client.get("/admin").status_code == 401
    key = client.app.state.jwt_key
    header, payload, signature = token.split(".")
    changed = "A" if signature[0] != "A" else "B"
    tampered = f"{header}.{payload}.{changed}{signature[1:]}"
    for invalid in [
        tampered, "malformed",
        jwt.encode({"sub": "1", "exp": 1}, key),
        jwt.encode({"sub": "1"}, key),
        jwt.encode({"sub": "999", "exp": 4102444800}, key),
    ]:
        response = client.get("/private", headers=bearer(invalid))
        assert response.status_code == 401
        assert response.headers["www-authenticate"] == "Bearer"


def test_admin_command(tmp_path, monkeypatch, capsys):
    import create_admin

    path = tmp_path / "admin.sqlite3"
    monkeypatch.setattr(create_admin, "getpass", lambda prompt: ACCOUNT["password"])
    args = [ACCOUNT["email"], "--database", str(path)]
    assert create_admin.main(args) == 0
    assert create_admin.main(args) != 0
    output = capsys.readouterr()
    assert ACCOUNT["password"] not in output.out + output.err
    with TestClient(create_app(path)) as session:
        add_test_routes(session.app)
        token = session.post(LOGIN, json=ACCOUNT).json()["access_token"]
        result = session.get("/admin", headers=bearer(token))
        assert result.status_code == 200
        assert result.json() == {"id": 1, "email": "alice@example.com", "is_admin": True}


def test_validation_does_not_echo_sensitive_fields(client):
    for endpoint in (REGISTER, LOGIN):
        result = client.post(endpoint, json=dict(ACCOUNT, password_hash="private-digest"))
        assert result.status_code == 422
        assert "private-digest" not in result.text
