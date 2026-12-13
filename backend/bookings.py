from contextlib import contextmanager
from typing import Annotated

from auth import User, current_user
from events import EventId, utc_sort_key
from fastapi import APIRouter, Depends, HTTPException, Path, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

router = APIRouter(prefix="/api")


class TicketRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tickets: int = Field(strict=True, ge=1, lt=2**63)


@router.post("/events/{id}/book", status_code=201)
def book(request: Request, id: EventId, order: TicketRequest, user: Annotated[User, Depends(current_user)]):
    try:
        return reserve(request.app.state, id, order.tickets, user.id)
    except SQLAlchemyError as error:
        raise HTTPException(500, "Booking could not be saved") from error


@contextmanager
def inventory_transaction(state):
    with state.engine.begin() as db:
        # Acquire the writer lock before sampling time so queued requests cannot book late.
        db.exec_driver_sql("BEGIN IMMEDIATE")
        yield db, utc_sort_key(state.clock())


def reserve(state, event_id: int, tickets: int, user_id: int):
    with inventory_transaction(state) as (db, now):
        price = db.execute(text("""
            UPDATE events SET available_seats = available_seats - :tickets
            WHERE id = :id AND available_seats >= :tickets
              AND rtrim(starts_at, 'Z') > :now
            RETURNING price_minor
        """), {"id": event_id, "tickets": tickets, "now": now}).scalar_one_or_none()
        if price is None:
            start = db.execute(text("""
                SELECT rtrim(starts_at, 'Z') FROM events WHERE id = :id
            """), {"id": event_id}).scalar_one_or_none()
            if start is None:
                raise HTTPException(404, "Event not found")
            if start <= now:
                raise HTTPException(409, "Event has already started")
            raise HTTPException(409, "Not enough available seats")

        total = price * tickets
        if total >= 2**63:
            raise HTTPException(422, "Booking total exceeds the supported amount")

        return db.execute(text("""
            INSERT INTO bookings (user_id, event_id, tickets, price_minor, total_minor,
                                  booked_at, status)
            VALUES (:user, :event, :tickets, :price, :total, :booked_at, 'confirmed')
            RETURNING *
        """), {
            "user": user_id, "event": event_id, "tickets": tickets, "price": price,
            "total": total, "booked_at": now + "Z",
        }).mappings().one()


@router.get("/bookings/me")
def my_bookings(request: Request, user: Annotated[User, Depends(current_user)]):
    with request.app.state.engine.connect() as db:
        rows = db.execute(text("""
            SELECT b.*, e.code, e.name, e.venue, e.category, e.starts_at,
                   e.price_minor AS current_price, e.available_seats
            FROM bookings b JOIN events e ON e.id = b.event_id
            WHERE b.user_id = :owner
            ORDER BY rtrim(b.booked_at, 'Z') DESC, b.id DESC
        """), {"owner": user.id}).mappings()
        return [
            {
                "id": row.id, "user_id": row.user_id, "event_id": row.event_id,
                "tickets": row.tickets, "price_minor": row.price_minor,
                "total_minor": row.total_minor, "booked_at": row.booked_at,
                "status": row.status,
                "event": {
                    "id": row.event_id, "code": row.code, "name": row.name,
                    "venue": row.venue, "category": row.category, "starts_at": row.starts_at,
                    "price_minor": row.current_price, "available_seats": row.available_seats,
                },
            }
            for row in rows
        ]


@router.post("/bookings/{id}/cancel")
def cancel(request: Request, id: Annotated[int, Path(ge=1, lt=2**63)], user: Annotated[User, Depends(current_user)]):
    try:
        return cancel_booking(request.app.state, id, user.id)
    except SQLAlchemyError as error:
        raise HTTPException(500, "Booking could not be cancelled") from error


def cancel_booking(state, booking_id: int, owner_id: int):
    with inventory_transaction(state) as (db, now):
        booking = db.execute(text("""
            UPDATE bookings SET status = 'cancelled'
            WHERE id = :id AND user_id = :owner AND status = 'confirmed'
              AND EXISTS (
                  SELECT 1 FROM events WHERE events.id = bookings.event_id
                    AND rtrim(starts_at, 'Z') > :now
              )
            RETURNING *
        """), {"id": booking_id, "owner": owner_id, "now": now}).mappings().one_or_none()
        if booking is None:
            existing = db.execute(text("""
                SELECT user_id, status FROM bookings WHERE id = :id
            """), {"id": booking_id}).first()
            if existing is None:
                raise HTTPException(404, "Booking not found")
            if existing.user_id != owner_id:
                raise HTTPException(403, "Only the booking owner may cancel")
            if existing.status == "cancelled":
                raise HTTPException(409, "Booking already cancelled")
            raise HTTPException(409, "Event has already started")

        db.execute(text("""
            UPDATE events SET available_seats = available_seats + :tickets
            WHERE id = :event RETURNING id
        """), {"tickets": booking.tickets, "event": booking.event_id}).scalar_one()
        return booking
