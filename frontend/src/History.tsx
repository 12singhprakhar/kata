import { useState, useEffect } from "react";
import { type Listing, money } from "./Dashboard";
import { api, RequestError, SessionExpired } from "./api";
import { useStarted } from "./useStarted";

type Reservation = {
  id: number;
  tickets: number;
  total_minor: number;
  price_minor: number;
  booked_at: string;
  status: "confirmed" | "cancelled";
  event: Listing;
};

function RecordCard({
  item,
  busy,
  cancel,
}: {
  item: Reservation;
  busy: boolean;
  cancel: (item: Reservation) => void;
}) {
  const event = item.event;
  const started = useStarted(event.starts_at);
  const active = item.status === "confirmed";
  return (
    <li>
      <article className="ticket history">
        <div className="info">
          <small>
            Booking #{item.id} · {event.code}
          </small>
          <h2>{event.name}</h2>
          <p>
            {event.venue} ·{" "}
            <time dateTime={event.starts_at}>
              {new Date(event.starts_at).toLocaleString()}
            </time>
          </p>
          <p>
            Booked{" "}
            <time dateTime={item.booked_at}>
              {new Date(item.booked_at).toLocaleString()}
            </time>
          </p>
        </div>
        <div className="price">
          <span className={active ? "stock" : "sold"}>
            {active ? "Confirmed" : "Cancelled"}
          </span>
          <p>
            {item.tickets} × {money.format(item.price_minor / 100)}
          </p>
          <strong>{money.format(item.total_minor / 100)}</strong>
        </div>
        {active && !started && (
          <button
            disabled={busy}
            className="cancel"
            onClick={() => cancel(item)}
          >
            Cancel
          </button>
        )}
      </article>
    </li>
  );
}
export default function History({
  token,
  logout,
}: {
  token: string;
  logout: (message: string) => void;
}) {
  const [items, setItems] = useState<Reservation[] | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api<Reservation[]>("bookings/me", { token, signal })
      .then((data) => {
        if (!signal.aborted) setItems(data);
      })
      .catch((err) => {
        if (signal.aborted) return;
        if (err instanceof SessionExpired)
          logout("Your session expired. Please log in again.");
        else setError(err.message);
      });
    return () => controller.abort();
  }, [attempt, token, logout]);
  function refresh() {
    setItems(null);
    setError("");
    reload((n) => n + 1);
  }
  async function cancel(item: Reservation) {
    if (
      busy ||
      !window.confirm(
        "Cancel booking #" +
          item.id +
          " for " +
          item.event.name +
          "? All " +
          item.tickets +
          " ticket(s) will be returned.",
      )
    )
      return;
    if (Date.now() >= Date.parse(item.event.starts_at)) {
      setMessage("Event has already started");
      refresh();
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await api("bookings/" + item.id + "/cancel", { token, body: {} });
      refresh();
    } catch (err) {
      if (err instanceof SessionExpired)
        return logout("Your session expired. Please log in again.");
      setMessage(err instanceof Error ? err.message : "Cancellation failed");
      if (err instanceof RequestError && [404, 409].includes(err.status))
        refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="dashboard">
      <h1>My Bookings</h1>
      <p className="muted mb-6">Local event times · Original ticket prices</p>
      {message && <p role="alert">{message}</p>}
      {error ? (
        <div role="alert">
          {error} <button onClick={refresh}>Retry</button>
        </div>
      ) : !items ? (
        <p role="status">Loading bookings…</p>
      ) : !items.length ? (
        <p role="status">No bookings yet</p>
      ) : (
        <ul className="grid gap-4">
          {items.map((item) => (
            <RecordCard key={item.id} item={item} busy={busy} cancel={cancel} />
          ))}
        </ul>
      )}
    </div>
  );
}
