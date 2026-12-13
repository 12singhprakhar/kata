from argon2 import PasswordHasher
from fastapi import APIRouter, HTTPException, Request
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


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: EmailStr
    password: SecretStr = Field(min_length=12, max_length=256)

    @field_validator("email")
    @classmethod
    def normalize(cls, value: str) -> str:
        return value.casefold()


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
