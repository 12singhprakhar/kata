import { useStarted } from "./useStarted";
import { RequestError } from "./api";
import Filters from "./Filters";
import { useEffect, useState } from "react";
import { api, SessionExpired } from "./api";

export type Listing = {
  id: number;
  code: string;
  name: string;
  category: string;
  venue: string;
  starts_at: string;
  price_minor: number;
  available_seats: number;
};
export const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
type Receipt = { tickets: number; total_minor: number };
type Purchase = (event: Listing, tickets: number) => void;
function Ticket({
  event: e,
  busy,
  buy,
}: {
  event: Listing;
  busy: boolean;
  buy: Purchase;
}) {
  const [quantity, setQuantity] = useState("1");
  const count = Number(quantity);
  const valid =
    Number.isSafeInteger(count) && count > 0 && count <= e.available_seats;
  const started = useStarted(e.starts_at);
  const date = new Date(e.starts_at);
  return (
    <li>
      <article className="ticket">
        <div className="calendar" aria-hidden="true">
          <span>{date.toLocaleDateString(undefined, { month: "short" })}</span>
          <strong>{date.getDate()}</strong>
        </div>
        <div className="info">
          <small>
            {e.category} · {e.code}
          </small>
          <h2>{e.name}</h2>
          <p>{e.venue}</p>
          <time dateTime={e.starts_at}>
            {date.toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
        </div>
        <div className="price">
          <strong>
            {e.price_minor ? money.format(e.price_minor / 100) : "Free"}
          </strong>
          <span className={e.available_seats ? "stock" : "sold"}>
            {e.available_seats
              ? e.available_seats +
                (e.available_seats === 1 ? " seat left" : " seats left")
              : "Sold out"}
          </span>
        </div>
        <form
          className="purchase"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (valid && !busy && Date.now() < date.getTime()) buy(e, count);
          }}
        >
          <label>
            Tickets
            <input
              aria-label={"Tickets for " + e.name}
              type="number"
              min="1"
              max={e.available_seats || 1}
              step="1"
              required
              disabled={busy || started || !e.available_seats}
              value={quantity}
              onChange={(ev) => setQuantity(ev.target.value)}
            />
          </label>
          <div>
            Total{" "}
            <strong>
              {valid ? money.format((count * e.price_minor) / 100) : "--"}
            </strong>
          </div>
          <button
            type="submit"
            className="primary"
            disabled={!valid || busy || started}
          >
            Book
          </button>
          {started && <span>Started</span>}
        </form>
      </article>
    </li>
  );
}
export default function Dashboard({
  token,
  logout,
}: {
  token: string;
  logout: (message: string) => void;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(
    null,
  );
  async function buy(event: Listing, tickets: number) {
    if (busy || refreshing) return;
    setBusy(true);
    setNotice(null);
    try {
      const receipt = await api<Receipt>("events/" + event.id + "/book", {
        token,
        body: { tickets },
      });
      setNotice({
        error: false,
        text:
          "Booking confirmed for " +
          event.name +
          " - " +
          money.format(receipt.total_minor / 100),
      });
      setRefreshing(true);
      retry((n) => n + 1);
    } catch (error) {
      if (error instanceof SessionExpired)
        return logout("Your session expired. Please log in again.");
      setNotice({
        error: true,
        text: error instanceof Error ? error.message : "Booking failed",
      });
      if (error instanceof RequestError && [404, 409].includes(error.status)) {
        setRefreshing(true);
        retry((n) => n + 1);
      }
    } finally {
      setBusy(false);
    }
  }
  const [items, setItems] = useState<Listing[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: number;
    async function load() {
      try {
        const results = await api<Listing[]>(
          query ? "events/search?" + query : "events",
          { token, signal },
        );
        if (signal.aborted) return;
        setRefreshing(false);
        setItems(results);
        setError("");
        timer = window.setTimeout(load, 30000);
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof SessionExpired)
          logout("Your session expired. Please log in again.");
        else
          setError(e instanceof Error ? e.message : "Unable to load events.");
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [token, logout, attempt, query]);
  return (
    <div className="dashboard">
      <h1>Upcoming events</h1>
      <p className="muted">
        Local times · Availability updates every 30 seconds
      </p>
      <Filters
        apply={(value) => {
          setQuery(value);
          setItems(null);
          setError("");
          retry((n) => n + 1);
        }}
      />
      {notice && <p role={notice.error ? "alert" : "status"}>{notice.text}</p>}
      {error ? (
        <div role="alert">
          {error}{" "}
          <button
            onClick={() => {
              setItems(null);
              setError("");
              retry(attempt + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : !items ? (
        <p role="status">Loading events…</p>
      ) : !items.length ? (
        <p role="status">
          {query ? "No matching events" : "No upcoming events"}
        </p>
      ) : (
        <ul className="grid gap-4">
          {items.map((event) => (
            <Ticket
              busy={busy || refreshing}
              buy={buy}
              event={event}
              key={event.id}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
