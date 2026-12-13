import Filters from "./Filters";
import { useEffect, useState } from "react";
import { api, SessionExpired } from "./api";

type Listing = {
  id: number;
  code: string;
  name: string;
  category: string;
  venue: string;
  starts_at: string;
  price_minor: number;
  available_seats: number;
};
const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
function Ticket({ event: e }: { event: Listing }) {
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
            <Ticket event={event} key={event.id} />
          ))}
        </ul>
      )}
    </div>
  );
}
