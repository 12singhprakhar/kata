import pytest
from auth import users
from database import sqlite_engine
from fastapi.testclient import TestClient
from main import create_app
from sqlalchemy import inspect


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
DETAILS = {"code": "LIVE01", "name": "Live", "venue": "Hall", "category": "concert",
               "starts_at": "2030-01-01T10:00:00+05:30", "price_minor": 1250}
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


def test_edit(admin):
    admin.post(URL, json=EVENT)
    admin.post(URL, json=dict(EVENT, code="OTHER", price_minor=0, available_seats=0))
    before = rows(admin)
    path = URL + "/1"
    check_permissions(admin, "PUT", path, DETAILS)
    conflict = admin.put(path, json=dict(DETAILS, code="OTHER", name="Changed"))
    assert conflict.status_code == 409
    assert "code" in conflict.json()["detail"]
    assert admin.put(path, json=dict(DETAILS, price_minor=-1)).status_code == 422
    assert admin.put(URL + "/999", json=DETAILS).status_code == 404
    assert rows(admin) == before
    with admin.app.state.engine.begin() as db:
        db.exec_driver_sql("UPDATE events SET available_seats=3 WHERE id=1")
    assert admin.put(path, json=EVENT).status_code == 422
    response = admin.put(path, json=dict(DETAILS, name="Updated"))
    assert response.status_code == 200
    assert response.json() == dict(before[0], name="Updated", available_seats=3)
    assert rows(admin) == [response.json(), before[1]]
    assert admin.put(path, json=dict(DETAILS, code="NEW")).json()["code"] == "NEW"


def test_delete_unused(admin):
    admin.post(URL, json=EVENT)
    path = URL + "/1"
    check_permissions(admin, "DELETE", path)
    assert admin.delete(path).status_code == 204
    assert not rows(admin)
    assert admin.delete(path).status_code == 404


@pytest.mark.parametrize("status", ["confirmed", "cancelled"])
def test_delete_preserves_history(admin, status):
    admin.post(URL, json=EVENT)
    before = rows(admin)
    with admin.app.state.engine.begin() as db:
        db.exec_driver_sql("""
            INSERT INTO bookings (user_id,event_id,tickets,price_minor,total_minor,booked_at,status)
            VALUES (2,1,1,1250,1250,'2029-01-01T00:00:00Z',?)
        """, (status,))
    response = admin.delete(URL + "/1")
    assert response.status_code == 409
    assert "booking" in response.json()["detail"]
    assert rows(admin) == before
    with admin.app.state.engine.connect() as db:
        assert db.exec_driver_sql("SELECT status FROM bookings").scalar_one() == status


def test_require_explicit_timezone(admin):
    response = admin.post(URL, json=dict(EVENT, starts_at=1893456000))
    assert response.status_code == 422
    assert not rows(admin)


@pytest.fixture
def viewer(admin):
    from datetime import datetime

    admin.app.state.clock = lambda: datetime.fromisoformat("2030-01-01T04:30:00Z")
    for changes in [
        {"code": "LATE", "starts_at": "2030-01-02T04:30:00Z", "name": "Jazz Night",
             "venue": "Park", "category": "festival", "price_minor": 2500},
        {"code": "NOW"},
        {"code": "PAST", "starts_at": "2029-12-31T23:59:59Z"},
        {"code": "FULL", "starts_at": "2030-01-01T04:30:00.000001Z", "available_seats": 0},
        {"code": "FREE", "starts_at": "2030-01-02T04:30:00.100000Z", "price_minor": 0},
    ]:
        assert admin.post(URL, json=EVENT | changes).status_code == 201
    admin.headers["Authorization"] = token(admin, 2)
    return admin


def test_list_upcoming(viewer):
    assert viewer.get(URL, headers={"Authorization": ""}).status_code == 401
    result = viewer.get(URL)
    assert result.status_code == 200
    assert [item["code"] for item in result.json()] == ["FULL", "LATE", "FREE"]
    assert result.json()[0]["available_seats"] == 0


SEARCH = URL + "/search"


def test_search_access(viewer):
    assert viewer.get(SEARCH, headers={"Authorization": ""}).status_code == 401
    assert viewer.get(SEARCH).json() == viewer.get(URL).json()


@pytest.mark.parametrize("query,expected", [
    ({"name": "AZz"}, ["LATE"]),
    ({"venue": "ALL"}, ["FULL", "FREE"]),
    ({"category": "CONCERT"}, ["FULL", "FREE"]),
    ({"name": "%"}, []),
    ({"name": "Live", "venue": "Park"}, []),
])
def test_text_search(viewer, query, expected):
    result = viewer.get(SEARCH, params=query)
    assert result.status_code == 200
    assert [item["code"] for item in result.json()] == expected


@pytest.mark.parametrize("query,expected", [
    ({"price_min": 1250}, ["FULL", "LATE"]),
    ({"price_max": 1250}, ["FULL", "FREE"]),
    ({"price_min": 0, "price_max": 0}, ["FREE"]),
    ({"price_min": 2501}, []),
])
def test_price_search(viewer, query, expected):
    result = viewer.get(SEARCH, params=query)
    assert result.status_code == 200
    assert [item["code"] for item in result.json()] == expected


@pytest.mark.parametrize("query", [
    {"price_min": 2, "price_max": 1}, {"price_min": -1}, {"price_max": "1.5"},
])
def test_invalid_price_search(viewer, query):
    assert viewer.get(SEARCH, params=query).status_code == 422


@pytest.mark.parametrize("query,expected", [
    ({"date_from": "2030-01-02"}, ["LATE", "FREE"]),
    ({"date_to": "2030-01-01"}, ["FULL"]),
    ({"date_to": "2030-01-02T04:30:00Z"}, ["FULL", "LATE"]),
    ({"date_from": "2030-01-02T10:00:00+05:30",
      "date_to": "2030-01-02T04:30:00Z"}, ["LATE"]),
    ({"date_from": "2030-01-02", "date_to": "2030-01-02",
      "price_min": 0, "price_max": 1250, "name": "live",
      "venue": "Hall", "category": "concert"}, ["FREE"]),
])
def test_date_and_combined_search(viewer, query, expected):
    result = viewer.get(SEARCH, params=query)
    assert result.status_code == 200
    assert [item["code"] for item in result.json()] == expected


@pytest.mark.parametrize("query", [
    {"date_from": "2030-01-02", "date_to": "2030-01-01"},
    {"date_to": "2030-02-30"}, {"date_from": "2030-01-02T12:00:00"},
])
def test_invalid_date_search(viewer, query):
    assert viewer.get(SEARCH, params=query).status_code == 422


BOOK = URL + "/1/book"


@pytest.fixture
def buyer(admin):
    from datetime import datetime

    admin.app.state.clock = lambda: datetime.fromisoformat("2030-01-01T04:29:59Z")
    assert admin.post(URL, json=EVENT).status_code == 201
    admin.headers["Authorization"] = token(admin, 2)
    return admin


def inventory(client):
    with client.app.state.engine.connect() as db:
        seats = db.exec_driver_sql("SELECT available_seats FROM events").scalar_one()
        bookings = db.exec_driver_sql("SELECT * FROM bookings").mappings().all()
        return seats, bookings


def test_booking_requires_authentication(buyer):
    response = buyer.post(BOOK, json={"tickets": 1}, headers={"Authorization": ""})
    assert response.status_code == 401
    assert inventory(buyer) == (5, [])


@pytest.mark.parametrize("body", [
    {}, {"tickets": None}, {"tickets": 0}, {"tickets": -1}, {"tickets": 1.2},
    {"tickets": 2.0}, {"tickets": "2"}, {"tickets": True},
    {"tickets": 1, "total_minor": 1}, {"tickets": 1, "price_minor": 1},
])
def test_invalid_booking(buyer, body):
    response = buyer.post(BOOK, json=body)
    assert response.status_code == 422
    assert response.json()["detail"]
    assert inventory(buyer) == (5, [])


def test_exact_sellout_and_price_snapshot(buyer):
    response = buyer.post(BOOK, json={"tickets": 5})
    assert response.status_code == 201
    expected = {"id": 1, "user_id": 2, "event_id": 1, "tickets": 5, "price_minor": 1250,
                    "total_minor": 6250, "booked_at": "2030-01-01T04:29:59Z", "status": "confirmed"}
    assert response.json() == expected
    assert buyer.put(URL + "/1", json=dict(DETAILS, price_minor=500),
                     headers={"Authorization": token(buyer, 1)}).status_code == 200
    assert inventory(buyer) == (0, [expected])


def test_stock_and_unknown_event(buyer):
    missing = buyer.post(URL + "/99/book", json={"tickets": 1})
    assert missing.status_code == 404
    assert "event" in missing.json()["detail"].lower()
    excessive = buyer.post(BOOK, json={"tickets": 6})
    assert excessive.status_code == 409
    assert "seat" in excessive.json()["detail"].lower()
    assert inventory(buyer) == (5, [])


@pytest.mark.parametrize("second", [0, 1])
def test_started_event(buyer, second):
    from datetime import UTC, datetime

    buyer.app.state.clock = lambda: datetime(2030, 1, 1, 4, 30, second, tzinfo=UTC)
    result = buyer.post(BOOK, json={"tickets": 1})
    assert result.status_code == 409
    assert "started" in result.json()["detail"]
    assert inventory(buyer) == (5, [])


def test_last_seat_race(buyer):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from sqlalchemy import event

    engine = buyer.app.state.engine
    with engine.begin() as db:
        db.exec_driver_sql("UPDATE events SET available_seats=1")
    gate = Barrier(2, timeout=5)
    connections = set()

    @event.listens_for(engine, "before_cursor_execute")
    def synchronize(db, cursor, statement, params, context, many):
        if statement == "BEGIN IMMEDIATE":
            connections.add(id(db.connection.driver_connection))
            gate.wait()

    def reserve(user_id):
        return buyer.post(BOOK, json={"tickets": 1},
                          headers={"Authorization": token(buyer, user_id)})

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(reserve, [1, 2]))
    assert sorted(r.status_code for r in responses) == [201, 409]
    assert len(connections) == 2
    winner = next(r for r in responses if r.status_code == 201)
    assert inventory(buyer) == (0, [winner.json()])


def test_insert_failure_restores_inventory(buyer):
    with buyer.app.state.engine.begin() as db:
        db.exec_driver_sql("""
            CREATE TRIGGER reject_booking BEFORE INSERT ON bookings
            BEGIN SELECT RAISE(ABORT, 'forced insert failure'); END
        """)
    with TestClient(buyer.app, raise_server_exceptions=False) as session:
        result = session.post(BOOK, json={"tickets": 2}, headers={"Authorization": token(buyer, 2)})
    assert inventory(buyer) == (5, [])
    assert result.status_code == 500
    assert result.json()["detail"] == "Booking could not be saved"


def test_total_outside_sqlite_integer_range(buyer):
    with buyer.app.state.engine.begin() as db:
        db.exec_driver_sql("UPDATE events SET price_minor=9223372036854775807")
    result = buyer.post(BOOK, json={"tickets": 2})
    assert result.status_code == 422
    assert inventory(buyer) == (5, [])


ADD_SEATS = URL + "/1/add-seats"


def add_seats(client, body, path=ADD_SEATS):
    return client.post(path, json=body, headers={"Authorization": token(client, 1)})


def test_seat_permissions_and_missing_event(buyer):
    check_permissions(buyer, "POST", ADD_SEATS, {"seats": 50})
    assert inventory(buyer) == (5, [])
    missing = add_seats(buyer, {"seats": 50}, URL + "/999/add-seats")
    assert missing.status_code == 404
    assert "event" in missing.json()["detail"].lower()
    assert inventory(buyer) == (5, [])


@pytest.mark.parametrize("body", [
    {}, {"seats": None}, {"seats": 0}, {"seats": -1}, {"seats": 1.5},
    {"seats": 2.0}, {"seats": True}, {"seats": "50"}, {"seats": 2**63},
    {"seats": 1, "available_seats": 100},
])
def test_invalid_seat_addition(buyer, body):
    assert add_seats(buyer, body).status_code == 422
    assert inventory(buyer) == (5, [])


def test_reopen_sold_out_event(buyer):
    first = buyer.post(BOOK, json={"tickets": 5})
    assert first.status_code == 201
    assert inventory(buyer) == (0, [first.json()])
    response = add_seats(buyer, {"seats": 50})
    assert response.status_code == 200
    assert response.json()["available_seats"] == 50
    assert inventory(buyer) == (50, [first.json()])
    assert buyer.post(BOOK, json={"tickets": 1}).status_code == 201
    assert inventory(buyer)[0] == 49


def test_concurrent_booking_and_addition(buyer):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from sqlalchemy import event

    gate = Barrier(2, timeout=5)
    connections = set()

    @event.listens_for(buyer.app.state.engine, "before_cursor_execute")
    def synchronize(db, cursor, statement, params, context, many):
        # Meet before either writer locks SQLite. The booking takes its lock at BEGIN.
        if statement == "BEGIN IMMEDIATE" or (
            statement.strip().startswith("UPDATE events") and "seats" in context.compiled_parameters[0]
        ):
            connections.add(id(db.connection.driver_connection))
            gate.wait()

    with ThreadPoolExecutor(max_workers=2) as pool:
        increase = pool.submit(add_seats, buyer, {"seats": 50})
        purchase = pool.submit(buyer.post, BOOK, json={"tickets": 2})
        assert increase.result().status_code == 200
        booking = purchase.result()
    assert booking.status_code == 201
    assert len(connections) == 2
    assert inventory(buyer) == (53, [booking.json()])


def test_seat_increment_overflow_preserves_inventory(buyer):
    maximum = 2**63 - 1
    assert add_seats(buyer, {"seats": maximum - 5}).status_code == 200
    result = add_seats(buyer, {"seats": 1})
    assert result.status_code == 422
    assert "seat" in result.json()["detail"].lower()
    assert inventory(buyer) == (maximum, [])


MINE = "/api/bookings/me"
CANCEL = "/api/bookings/1/cancel"


def test_private_booking_history(buyer):
    assert buyer.get(MINE, headers={"Authorization": ""}).status_code == 401
    assert buyer.get(MINE).json() == []
    original = buyer.post(BOOK, json={"tickets": 2}).json()
    admin_headers = {"Authorization": token(buyer, 1)}
    other = buyer.post(BOOK, json={"tickets": 1}, headers=admin_headers).json()
    changed = buyer.put(URL + "/1", json=dict(DETAILS, price_minor=4500),
                        headers=admin_headers).json()
    assert changed["price_minor"] == 4500
    assert buyer.get(MINE).json() == [dict(original, event=changed)]
    assert buyer.get(MINE, headers=admin_headers).json() == [dict(other, event=changed)]


@pytest.fixture
def booked(buyer):
    response = buyer.post(BOOK, json={"tickets": 2})
    assert response.status_code == 201
    with buyer.app.state.engine.begin() as db:
        db.execute(users.insert().values(email="third@example.com", password_hash="fixture"))
    return buyer


def snapshot(client):
    return rows(client), inventory(client)[1]


def test_denied_cancellations(booked):
    before = snapshot(booked)
    for auth, status in [("", 401), (token(booked, 1), 403), (token(booked, 3), 403)]:
        assert booked.post(CANCEL, headers={"Authorization": auth}).status_code == status
        assert snapshot(booked) == before
    missing = booked.post("/api/bookings/999/cancel")
    assert missing.status_code == 404
    assert "booking" in missing.json()["detail"].lower()
    assert snapshot(booked) == before


@pytest.mark.parametrize("offset", [0, 1])
def test_cancel_at_or_after_start(booked, offset):
    from datetime import UTC, datetime

    booked.app.state.clock = lambda: datetime(2030, 1, 1, 4, 30, 0, offset, tzinfo=UTC)
    before = snapshot(booked)
    assert booked.post(CANCEL).status_code == 409
    assert snapshot(booked) == before


def test_cancel_just_before_start_and_keep_history(booked):
    from datetime import UTC, datetime

    booked.app.state.clock = lambda: datetime(2030, 1, 1, 4, 29, 59, 999999, tzinfo=UTC)
    original = inventory(booked)[1][0]
    result = booked.post(CANCEL)
    assert result.status_code == 200
    cancelled = dict(original, status="cancelled")
    assert result.json() == cancelled
    assert inventory(booked) == (5, [cancelled])
    assert booked.get(MINE).json() == [dict(cancelled, event=rows(booked)[0])]
    before = snapshot(booked)
    assert booked.post(CANCEL).status_code == 409
    assert snapshot(booked) == before


def test_concurrent_cancellation(booked):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from sqlalchemy import event

    gate = Barrier(2, timeout=5)
    connections = set()
    original = inventory(booked)[1][0]

    @event.listens_for(booked.app.state.engine, "before_cursor_execute")
    def race(db, cursor, statement, params, context, many):
        if statement == "BEGIN IMMEDIATE":
            connections.add(id(db.connection.driver_connection))
            gate.wait()

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(booked.post, [CANCEL, CANCEL]))
    assert sorted(r.status_code for r in responses) == [200, 409]
    assert len(connections) == 2
    assert inventory(booked) == (5, [dict(original, status="cancelled")])


def test_rollback_failed_restoration(booked):
    with booked.app.state.engine.begin() as db:
        db.exec_driver_sql("""
            CREATE TRIGGER reject_restoration AFTER UPDATE OF available_seats ON events
            WHEN (SELECT status FROM bookings WHERE id=1) = 'cancelled'
            BEGIN SELECT RAISE(ABORT, 'forced restoration failure'); END
        """)
    before = snapshot(booked)
    with TestClient(booked.app, raise_server_exceptions=False) as session:
        response = session.post(CANCEL, headers={"Authorization": token(booked, 2)})
    assert snapshot(booked) == before
    assert response.status_code == 500
    assert response.json() == {"detail": "Booking could not be cancelled"}


def test_admin_discovery_and_full_inventory(admin):
    profile = "/api/auth/me"
    listing = "/api/admin/events"
    assert admin.get(profile, headers={"Authorization": ""}).status_code == 401
    assert admin.get(profile).json() == {"id": 1, "email": "True@example.com", "is_admin": True}
    check_permissions(admin, "GET", listing)
    past = admin.post(URL, json=dict(EVENT, starts_at="2001-01-01T00:00:00Z")).json()
    assert admin.get(listing).json() == [past]
    with admin.app.state.engine.begin() as db:
        db.execute(users.update().where(users.c.id == 1).values(is_admin=False))
    assert admin.get(profile).json()["is_admin"] is False
    assert admin.get(listing).status_code == 403
    assert admin.post(URL, json=EVENT).status_code == 403
