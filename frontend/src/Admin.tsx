import { useEffect, useState } from "react";
import { api, SessionExpired } from "./api";
import { type Listing, money } from "./listing";
export default function Admin({
  token,
  logout,
}: {
  token: string;
  logout: (message: string) => void;
}) {
  const [events, setEvents] = useState<Listing[] | null>(null);
  const [error, setError] = useState("");
  const [version, reload] = useState(0);
  useEffect(() => {
    const control = new AbortController();
    api<Listing[]>("admin/events", { token, signal: control.signal })
      .then((items) => {
        if (!control.signal.aborted) setEvents(items);
      })
      .catch((err) => {
        if (control.signal.aborted) return;
        if (err instanceof SessionExpired)
          logout("Session expired. Please log in again.");
        else setError(err.message);
      });
    return () => control.abort();
  }, [token, logout, version]);
  return (
    <section className="dashboard">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1>Manage events</h1>
        <button className="primary">New event</button>
      </div>
      {error ? (
        <p role="alert">
          {error}{" "}
          <button
            onClick={() => {
              setError("");
              reload((n) => n + 1);
            }}
          >
            Retry
          </button>
        </p>
      ) : !events ? (
        <p role="status">Loading events…</p>
      ) : !events.length ? (
        <p role="status">No events yet</p>
      ) : (
        <ul className="grid gap-4">
          {events.map((event) => (
            <li key={event.id}>
              <article className="ticket managed">
                <div className="info">
                  <small>
                    {event.category} · {event.code}
                  </small>
                  <h2>{event.name}</h2>
                  <p>
                    {event.venue} · {new Date(event.starts_at).toLocaleString()}
                  </p>
                </div>
                <div className="price">
                  <strong>{money.format(event.price_minor / 100)}</strong>
                  <span>{event.available_seats} available</span>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
