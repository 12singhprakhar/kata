from datetime import UTC

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from auth import User, current_user
from events import EventId, utc_sort_key

router = APIRouter(prefix="/api/events")


class TicketRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tickets: int = Field(strict=True, ge=1, lt=2**63)


@router.post("/{id}/book", status_code=201)
def book(request: Request, id: EventId, order: TicketRequest, user: User = Depends(current_user)):
    try:
        return reserve(request.app.state, id, order, user)
    except SQLAlchemyError as error:
        raise HTTPException(500, "Booking could not be saved") from error


def reserve(state, id, order, user):
    with state.engine.begin() as db:
        # Acquire the writer lock before sampling time so queued requests cannot book late.
        db.exec_driver_sql("BEGIN IMMEDIATE")
        now = state.clock().astimezone(UTC)
        price = db.execute(text("""
            UPDATE events SET available_seats = available_seats - :tickets
            WHERE id = :id AND available_seats >= :tickets
              AND rtrim(starts_at, 'Z') > :now
            RETURNING price_minor
        """), {"id": id, "tickets": order.tickets, "now": utc_sort_key(now)}).scalar_one_or_none()
        if price is None:
            start = db.execute(text("""
                SELECT rtrim(starts_at, 'Z') FROM events WHERE id = :id
            """), {"id": id}).scalar_one_or_none()
            if start is None:
                raise HTTPException(404, "Event not found")
            if start <= utc_sort_key(now):
                raise HTTPException(409, "Event has already started")
            raise HTTPException(409, "Not enough available seats")

        total = price * order.tickets
        if total >= 2**63:
            raise HTTPException(422, "Booking total exceeds the supported amount")

        return db.execute(text("""
            INSERT INTO bookings (user_id, event_id, tickets, price_minor, total_minor,
                                  booked_at, status)
            VALUES (:user, :event, :tickets, :price, :total, :booked_at, 'confirmed')
            RETURNING *
        """), {
            "user": user.id, "event": id, "tickets": order.tickets, "price": price,
            "total": total, "booked_at": utc_sort_key(now) + "Z",
        }).mappings().one()
