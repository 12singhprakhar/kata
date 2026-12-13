from time import time
from typing import Annotated

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, field_validator
from sqlalchemy import Boolean, Column, Integer, MetaData, String, Table
from sqlalchemy.exc import IntegrityError

router = APIRouter(prefix="/api/auth")
hasher = PasswordHasher()
users = Table(
    "users", MetaData(),
    Column("id", Integer, primary_key=True),
    Column("email", String, unique=True, nullable=False),
    Column("password_hash", String, nullable=False),
    Column("is_admin", Boolean, nullable=False, default=False),
)


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: SecretStr = Field(max_length=256)

    @field_validator("email")
    @classmethod
    def normalize(cls, value: str) -> str:
        return value.casefold()


class Credentials(Login):
    password: SecretStr = Field(min_length=12, max_length=256)


class User(BaseModel):
    id: int
    email: str
    is_admin: bool


def create_user(engine, credentials: Credentials, *, admin=False) -> User:
    digest = hasher.hash(credentials.password.get_secret_value())
    with engine.begin() as db:
        result = db.execute(users.insert().values(
            email=credentials.email, password_hash=digest, is_admin=admin
        ))
        return User(id=result.inserted_primary_key[0], email=credentials.email, is_admin=admin)


@router.post("/register", status_code=201)
def register(credentials: Credentials, request: Request) -> User:
    try:
        return create_user(request.app.state.engine, credentials)
    except IntegrityError:
        raise HTTPException(409, "Email already registered") from None


# Keep unknown-account and incorrect-password verification costs comparable.
_dummy_hash = hasher.hash("unused")


@router.post("/login")
def login(credentials: Login, request: Request):
    with request.app.state.engine.connect() as db:
        row = db.execute(users.select().where(users.c.email == credentials.email)).first()
    try:
        hasher.verify(row.password_hash if row else _dummy_hash,
                      credentials.password.get_secret_value())
    except VerifyMismatchError:
        row = None
    if row is None:
        raise HTTPException(401, "Invalid email or password")

    claims = {"sub": str(row.id), "exp": int(time()) + 1800}
    token = jwt.encode(claims, request.app.state.jwt_key, algorithm="HS256")
    return {"access_token": token, "token_type": "bearer"}


def current_user(
    request: Request,
    bearer: Annotated[HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))],
) -> User:
    denied = HTTPException(401, "Invalid or expired token", headers={"WWW-Authenticate": "Bearer"})
    if not bearer:
        raise denied
    try:
        claims = jwt.decode(
            bearer.credentials, request.app.state.jwt_key, algorithms=["HS256"],
            options={"require": ["sub", "exp"]},
        )
        user_id = int(claims["sub"])
    except (jwt.InvalidTokenError, ValueError, TypeError, OverflowError):
        raise denied from None
    if not 0 < user_id < 2**63:
        raise denied

    # Always use the current database role, even for tokens issued before a role change.
    with request.app.state.engine.connect() as db:
        row = db.execute(users.select().where(users.c.id == user_id)).first()
    if row is None:
        raise denied
    return User(id=row.id, email=row.email, is_admin=row.is_admin)


def require_admin(user: Annotated[User, Depends(current_user)]) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Administrator access required")
    return user


@router.get("/me")
def profile(user: Annotated[User, Depends(current_user)]) -> User:
    return user
