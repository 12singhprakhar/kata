import argparse
import sys
from getpass import getpass
from pathlib import Path

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from auth import Credentials, create_user, users
from database import DEFAULT_DATABASE, sqlite_engine


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Create a local administrator")
    parser.add_argument("email")
    parser.add_argument("--database", type=Path, default=DEFAULT_DATABASE)
    args = parser.parse_args(argv)
    password = getpass("Password: ")
    if password != getpass("Confirm password: "):
        print("Passwords do not match.", file=sys.stderr)
        return 1
    try:
        credentials = Credentials(email=args.email, password=password)
    except ValidationError:
        print("Use a valid email and a password of 12-256 characters.", file=sys.stderr)
        return 1

    engine = sqlite_engine(args.database)
    try:
        users.metadata.create_all(engine)
        create_user(engine, credentials, admin=True)
    except IntegrityError:
        print("Email already registered.", file=sys.stderr)
        return 1
    finally:
        engine.dispose()
    print("Administrator created.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
