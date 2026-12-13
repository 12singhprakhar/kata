"""Adopt the original users table and introduce event inventory and booking references."""
from alembic import op

revision = "001_events"
down_revision = None


def upgrade():
    op.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL, is_admin BOOLEAN NOT NULL DEFAULT 0
        )
    """)
    op.execute("""
        CREATE TABLE events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
            venue TEXT NOT NULL, category TEXT NOT NULL, starts_at TEXT NOT NULL,
            price_minor INTEGER NOT NULL CHECK(typeof(price_minor)='integer' AND price_minor>=0),
            available_seats INTEGER NOT NULL CHECK(typeof(available_seats)='integer' AND available_seats>=0)
        )
    """)
    op.execute("""
        CREATE TABLE bookings (
            id INTEGER PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
            event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
            tickets INTEGER NOT NULL CHECK(tickets>0),
            price_minor INTEGER NOT NULL CHECK(price_minor>=0),
            total_minor INTEGER NOT NULL CHECK(total_minor>=0),
            booked_at TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('confirmed','cancelled'))
        )
    """)
    op.create_index("ix_bookings_event", "bookings", ["event_id"])


def downgrade():
    op.drop_table("bookings")
    op.drop_table("events")
    # Keep accounts that may predate Alembic.
