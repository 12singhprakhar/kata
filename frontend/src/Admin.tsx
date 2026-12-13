import { useEffect, useState } from "react";
import { api, RequestError, SessionExpired } from "./api";
import { type Listing, money } from "./listing";
import Editor, { type Action } from "./Editor";
export default function Admin({
  token,
  logout,
  revoke,
}: {
  token: string;
  revoke: () => void;
  logout: (message: string) => void;
}) {
  const [action, setAction] = useState<Action | null>(null);
  const [notice, setNotice] = useState("");
  function open(next: Action) {
    setNotice("");
    setAction(next);
  }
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
        if (err instanceof RequestError && err.status === 403) return revoke();
        if (err instanceof SessionExpired)
          logout("Session expired. Please log in again.");
        else setError(err.message);
      });
    return () => control.abort();
  }, [token, logout, version, revoke]);
  if (action)
    return (
      <Editor
        revoke={revoke}
        action={action}
        token={token}
        logout={logout}
        close={(message) => {
          setAction(null);
          if (message) {
            setNotice(message);
            setEvents(null);
            setError("");
            reload((n) => n + 1);
          }
        }}
      />
    );
  return (
    <section className="dashboard">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1>Manage events</h1>
        <button
          className="primary"
          disabled={!events}
          onClick={() => open({ kind: "create" })}
        >
          New event
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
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
                <div className="manage-actions">
                  <button onClick={() => open({ kind: "edit", event })}>
                    Edit
                  </button>
                  <button onClick={() => open({ kind: "seats", event })}>
                    Add seats
                  </button>
                  <button
                    className="cancel"
                    onClick={() => open({ kind: "delete", event })}
                  >
                    Delete
                  </button>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
