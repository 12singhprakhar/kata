import { useState, useEffect, useRef, type FormEvent } from "react";
import { api, RequestError, SessionExpired } from "./api";
import type { Listing } from "./listing";

export type Action =
  | { kind: "create"; event?: never }
  | { kind: "edit" | "seats" | "delete"; event: Listing };
const titles = {
  create: "New event",
  edit: "Edit event",
  seats: "Add seats",
  delete: "Delete event",
};
const saves = {
  create: "Create event",
  edit: "Save changes",
  seats: "Confirm addition",
  delete: "Confirm deletion",
};
const notices = {
  create: "Event created",
  edit: "Event updated",
  seats: "Seats added",
  delete: "Event deleted",
};

function details(data: FormData, event?: Listing) {
  const start = String(data.get("start"));
  const utc =
    event?.starts_at.slice(0, 16) === start
      ? event.starts_at
      : new Date(start + "Z").toISOString();
  return {
    code: data.get("code"),
    name: data.get("name"),
    venue: data.get("venue"),
    category: data.get("category"),
    starts_at: utc,
    price_minor: Math.round(Number(data.get("price")) * 100),
    ...(!event ? { available_seats: Number(data.get("seats")) } : {}),
  };
}
export default function Editor({
  action,
  token,
  logout,
  revoke,
  close,
}: {
  action: Action;
  token: string;
  revoke: () => void;
  logout: (reason: string) => void;
  close: (notice?: string) => void;
}) {
  const { kind, event } = action;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("input,button")?.focus();
  }, []);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const path = event ? "events/" + event.id : "events";
      if (kind === "delete") await api(path, { token, method: "DELETE" });
      else if (kind === "seats")
        await api(path + "/add-seats", {
          token,
          body: { seats: Number(data.get("seats")) },
        });
      else
        await api(path, {
          token,
          method: event ? "PUT" : undefined,
          body: details(data, event),
        });
      close(notices[kind]);
    } catch (err) {
      if (err instanceof RequestError && err.status === 403) return revoke();
      if (err instanceof SessionExpired)
        return logout("Session expired. Please log in again.");
      setError(err instanceof Error ? err.message : "Could not update event.");
      setBusy(false);
    }
  }
  return (
    <section className="dashboard editor">
      <h1>{titles[kind]}</h1>
      {event && (
        <p className="muted">
          {event.name} · {event.code} · {event.available_seats} available
        </p>
      )}
      <form ref={form} className="filters" onSubmit={save}>
        {kind === "delete" ? (
          <p>Delete this event permanently? This cannot be undone.</p>
        ) : kind === "seats" ? (
          <label>
            Seats to add
            <input name="seats" type="number" min="1" required />
          </label>
        ) : (
          <>
            <label>
              Event code
              <input name="code" required defaultValue={event?.code} />
            </label>
            <label>
              Event name
              <input name="name" required defaultValue={event?.name} />
            </label>
            <label>
              Venue
              <input name="venue" required defaultValue={event?.venue} />
            </label>
            <label>
              Category
              <input name="category" required defaultValue={event?.category} />
            </label>
            <label>
              Start (UTC)
              <input
                name="start"
                type="datetime-local"
                required
                defaultValue={event?.starts_at.slice(0, 16)}
              />
            </label>
            <label>
              Ticket price (INR)
              <input
                name="price"
                type="number"
                min="0"
                step="0.01"
                required
                defaultValue={event ? event.price_minor / 100 : undefined}
              />
            </label>
            {!event && (
              <label>
                Available seats
                <input name="seats" type="number" min="0" required />
              </label>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button disabled={busy} type="button" onClick={() => close()}>
            Cancel
          </button>
          <button
            disabled={busy}
            className={kind === "delete" ? "cancel" : "primary"}
            type="submit"
          >
            {busy ? "Saving…" : saves[kind]}
          </button>
        </div>
      </form>
    </section>
  );
}
