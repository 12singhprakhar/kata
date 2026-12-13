from pathlib import Path

from sqlalchemy import URL, create_engine, event

DEFAULT_DATABASE = Path(__file__).with_name("tickets.sqlite3")


def sqlite_engine(path: Path):
    engine = create_engine(URL.create("sqlite", database=str(path)))

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    return engine
