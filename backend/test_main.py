from fastapi.testclient import TestClient


def test_database_survives_restart(tmp_path):
    from main import create_app

    path = tmp_path / "test.sqlite3"
    with TestClient(create_app(path)) as client:
        assert client.get("/health").json() == {"database": "ok"}
    import sqlite3
    with sqlite3.connect(path) as db:
        db.execute("CREATE TABLE probe (value INTEGER)")
        db.execute("INSERT INTO probe VALUES (42)")
    with TestClient(create_app(path)) as client:
        assert client.get("/health").status_code == 200
    with sqlite3.connect(path) as db:
        assert db.execute("SELECT value FROM probe").fetchone() == (42,)
