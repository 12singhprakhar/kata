from datetime import UTC
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from auth import require_admin

router = APIRouter(prefix="/api/events", dependencies=[Depends(require_admin)])
Quantity = Annotated[int, Field(strict=True, ge=0, lt=2**63)]
Label = Annotated[str, Field(min_length=1)]


class EventDetails(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    code: Label
    name: Label
    venue: Label
    category: Label
    starts_at: AwareDatetime
    price_minor: Quantity

    @field_validator("starts_at")
    @classmethod
    def normalize_time(cls, value):
        try:
            return value.astimezone(UTC)
        except OverflowError:
            raise ValueError("Start time outside UTC range") from None


class NewEvent(EventDetails):
    available_seats: Quantity


class Event(NewEvent):
    id: int


def write_event(request, statement, values):
    try:
        with request.app.state.engine.begin() as db:
            return db.execute(text(statement), values).mappings().one()
    except IntegrityError as error:
        if "events.code" in str(error.orig):
            raise HTTPException(409, "Event code already exists") from None
        raise


@router.post("", status_code=201, response_model=Event)
def create_event(request: Request, event: NewEvent):
    return write_event(request, """
        INSERT INTO events (code, name, venue, category, starts_at, price_minor, available_seats)
        VALUES (:code, :name, :venue, :category, :starts_at, :price_minor, :available_seats)
        RETURNING *
    """, event.model_dump(mode="json"))
