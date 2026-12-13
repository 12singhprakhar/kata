import { useState, type FormEvent } from "react";
export default function Filters({ apply }: { apply: (query: string) => void }) {
  const [invalid, setInvalid] = useState("");
  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const params = new URLSearchParams();
    for (const [name, raw] of new FormData(e.currentTarget)) {
      const value = String(raw).trim();
      if (value)
        params.set(
          name,
          name.startsWith("price_")
            ? String(Math.round(Number(value) * 100))
            : value,
        );
    }
    const { price_min, price_max, date_from, date_to } =
      Object.fromEntries(params);
    if (Number(price_min) > Number(price_max))
      return setInvalid("Minimum price must not exceed maximum price.");
    if (date_from && date_to && date_from > date_to)
      return setInvalid("Start date must not follow end date.");
    setInvalid("");
    apply(params.toString());
  }
  return (
    <form
      className="filters"
      role="search"
      onSubmit={search}
      onReset={() => {
        setInvalid("");
        apply("");
      }}
    >
      <label className="wide">
        Event name
        <input name="name" type="search" placeholder="Search by name" />
      </label>
      <label>
        Venue
        <input name="venue" placeholder="Any venue" />
      </label>
      <label>
        Category
        <input name="category" placeholder="Any category" />
      </label>
      <label>
        From (UTC)
        <input type="date" name="date_from" />
      </label>
      <label>
        To (UTC)
        <input type="date" name="date_to" />
      </label>
      {["Min", "Max"].map((label) => (
        <label key={label}>
          {label} price (INR)
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            name={"price_" + label.toLowerCase()}
            placeholder={label === "Min" ? "0" : "Any"}
          />
        </label>
      ))}
      <div className="actions">
        <button type="reset">Clear filters</button>
        <button className="primary">Search</button>
      </div>
      {invalid && <p role="alert">{invalid}</p>}
    </form>
  );
}
