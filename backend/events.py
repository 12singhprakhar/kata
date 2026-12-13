from datetime import UTC, date, datetime, time
from typing import Annotated

from auth import current_user, require_admin
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

browse = APIRouter(prefix="/api/events", dependencies=[Depends(current_user)])
router = APIRouter(prefix="/api/events", dependencies=[Depends(require_admin)])
EventId = Annotated[int, Path(lt=2**63, ge=1)]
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

    @field_validator("starts_at", mode="before")
    @classmethod
    def require_datetime_text(cls, value):
        if not isinstance(value, str) or ":" not in value:
            raise ValueError("Provide an ISO 8601 date and time with a UTC offset")
        return value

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
            row = db.execute(text(statement), values).mappings().one_or_none()
            if row is None:
                raise HTTPException(404, "Event not found")
            return row
    except IntegrityError as error:
        if "CHECK constraint failed" in str(error.orig) and "available_seats" in str(error.orig):
            raise HTTPException(422, "Seat count exceeds the supported limit") from None
        if "events.code" in str(error.orig):
            raise HTTPException(409, "Event code already exists") from None
        if "FOREIGN KEY constraint failed" in str(error.orig):
            raise HTTPException(409, "Cannot delete an event with booking history") from None
        raise


@router.post("", status_code=201, response_model=Event)
def create_event(request: Request, event: NewEvent):
    return write_event(request, """
        INSERT INTO events (code, name, venue, category, starts_at, price_minor, available_seats)
        VALUES (:code, :name, :venue, :category, :starts_at, :price_minor, :available_seats)
        RETURNING *
    """, event.model_dump(mode="json"))


class SeatAddition(BaseModel):
    model_config = ConfigDict(extra="forbid")
    seats: int = Field(strict=True, ge=1, lt=2**63)


@router.post("/{id}/add-seats", response_model=Event)
def add_seats(request: Request, id: EventId, addition: SeatAddition):
    return write_event(request, """
        UPDATE events SET available_seats = available_seats + :seats
        WHERE id = :id RETURNING *
    """, {"id": id, "seats": addition.seats})


@router.put("/{id}", response_model=Event)
def update_event(request: Request, id: EventId, event: EventDetails):
    # Inventory is updated independently by bookings, cancellations and seat additions.
    return write_event(request, """
        UPDATE events SET code=:code, name=:name, venue=:venue,
            category=:category, starts_at=:starts_at, price_minor=:price_minor
        WHERE id=:id RETURNING *
    """, event.model_dump(mode="json") | {"id": id})


@router.delete("/{id}", status_code=204)
def delete_event(request: Request, id: EventId):
    write_event(request, "DELETE FROM events WHERE id=:id RETURNING id", {"id": id})


def utc_sort_key(instant: datetime) -> str:
    """Match UTC event text without Z for exact fractional-second comparisons."""
    return instant.astimezone(UTC).replace(tzinfo=None).isoformat()


class SearchFilters(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: Label | None = None
    venue: Label | None = None
    category: Label | None = None
    price_min: int | None = Field(default=None, ge=0, lt=2**63)
    price_max: int | None = Field(default=None, ge=0, lt=2**63)
    date_from: str | None = None
    date_to: str | None = None

    @field_validator("date_from", "date_to")
    @classmethod
    def utc_boundary(cls, value, info):
        if value is None:
            return None
        if len(value) == 10:
            limit = time.max if info.field_name == "date_to" else time.min
            return datetime.combine(date.fromisoformat(value), limit).isoformat()
        instant = datetime.fromisoformat(value)
        if instant.tzinfo is None:
            raise ValueError("Specify a UTC offset or Z for timestamps")
        try:
            return utc_sort_key(instant)
        except OverflowError:
            raise ValueError("Date outside UTC range") from None

    @model_validator(mode="after")
    def validate_ranges(self):
        if (self.price_min is not None and self.price_max is not None
                and self.price_min > self.price_max):
            raise ValueError("price_min cannot exceed price_max")
        if self.date_from and self.date_to and self.date_from > self.date_to:
            raise ValueError("date_from cannot exceed date_to")
        return self


@browse.get("/search", response_model=list[Event])
def search_events(request: Request, filters: Annotated[SearchFilters, Query()]):
    return upcoming(request, filters)


@browse.get("", response_model=list[Event])
def list_events(request: Request):
    return upcoming(request, SearchFilters())


def upcoming(request: Request, filters: SearchFilters):
    now = utc_sort_key(request.app.state.clock())
    # Remove Z so a whole second sorts before its fractional timestamps.
    with request.app.state.engine.connect() as db:
        return db.execute(text("""
            SELECT * FROM events WHERE rtrim(starts_at, 'Z') > :now
              AND (:name IS NULL OR instr(lower(name), lower(:name)) > 0)
              AND (:venue IS NULL OR instr(lower(venue), lower(:venue)) > 0)
              AND (:category IS NULL OR category = :category COLLATE NOCASE)
              AND (:price_min IS NULL OR price_minor >= :price_min)
              AND (:price_max IS NULL OR price_minor <= :price_max)
              AND (:date_from IS NULL OR rtrim(starts_at, 'Z') >= :date_from)
              AND (:date_to IS NULL OR rtrim(starts_at, 'Z') <= :date_to)
            ORDER BY rtrim(starts_at, 'Z'), id
        """), {"now": now, **filters.model_dump()}).mappings().all()


management = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])


@management.get("/events", response_model=list[Event])
def managed_events(request: Request):
    with request.app.state.engine.connect() as db:
        return db.execute(text("""
            SELECT * FROM events ORDER BY rtrim(starts_at, 'Z') DESC, id DESC
        """)).mappings().all()
