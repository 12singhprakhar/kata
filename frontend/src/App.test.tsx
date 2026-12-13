import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import App from "./App";
const jwt = (seconds = 900) =>
  "header." +
  btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + seconds })) +
  ".signature";
const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const mock = (admin = false) => {
  const fetcher = vi.fn().mockImplementation(async () => reply([]));
  vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
    url === "/api/auth/me"
      ? Promise.resolve(reply({ is_admin: admin }))
      : fetcher(url, init),
  );
  return fetcher;
};
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  location.hash = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function fill() {
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "alice@example.com" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "example-secret" },
  });
}
it("protects events, registers, signs in and logs out", async () => {
  location.hash = "#events";
  const token = jwt();
  const api = mock()
    .mockResolvedValueOnce(reply({}, 201))
    .mockResolvedValueOnce(reply({ access_token: token }));
  render(<App />);
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Create account"));
  fill();
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  await screen.findByText("Upcoming events");
  expect(api.mock.calls.slice(0, 2).map((c) => c[0])).toEqual([
    "/api/auth/register",
    "/api/auth/login",
  ]);
  expect(sessionStorage.getItem("token")).toBe(token);
  fireEvent.click(screen.getByText("Log out"));
  expect(sessionStorage.getItem("token")).toBeNull();
  expect(screen.getByLabelText("Email")).toBeTruthy();
});
it("shows invalid credentials and stays signed out", async () => {
  mock().mockResolvedValueOnce(
    reply({ detail: "Invalid email or password" }, 401),
  );
  render(<App />);
  fill();
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Invalid email",
  );
});
it("expires an active session", () => {
  vi.useFakeTimers();
  sessionStorage.setItem("token", jwt(20));
  mock();
  render(<App />);
  expect(screen.getByText("Upcoming events")).toBeTruthy();
  act(() => vi.advanceTimersByTime(21000));
  expect(screen.getByRole("alert").textContent).toContain("expired");
});
it("rejects expired tokens on reload", async () => {
  sessionStorage.setItem("token", jwt(-1));
  const api = mock();
  render(<App />);
  await waitFor(() => expect(sessionStorage.getItem("token")).toBeNull());
  expect(api).not.toHaveBeenCalled();
});
const concert = {
  id: 1,
  code: "WAVE",
  name: "Wave Night",
  category: "Concert",
  venue: "City Hall",
  starts_at: "2035-06-01T19:00:00Z",
  price_minor: 12550,
  available_seats: 4,
};
function signedIn() {
  const token = jwt();
  sessionStorage.setItem("token", token);
  return token;
}
it("loads with authorization, displays availability and refreshes", async () => {
  vi.useFakeTimers();
  const token = signedIn();
  const api = mock()
    .mockResolvedValueOnce(reply([concert]))
    .mockResolvedValueOnce(reply([{ ...concert, available_seats: 0 }]));
  render(<App />);
  expect(screen.getByText(/Loading events/)).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(api.mock.calls[0][1].headers.Authorization).toBe("Bearer " + token);
  expect(screen.getByText("Wave Night")).toBeTruthy();
  expect(screen.getByText(/4 seats/)).toBeTruthy();
  expect(document.querySelector("time")?.dateTime).toBe(concert.starts_at);
  expect(document.body.textContent).toContain("125.50");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30000);
  });
  expect(screen.getByText("Sold out")).toBeTruthy();
});
it("recovers from failure and shows empty state", async () => {
  signedIn();
  mock().mockResolvedValueOnce(reply({ detail: "Unavailable" }, 503));
  render(<App />);
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Unavailable",
  );
  fireEvent.click(screen.getByText("Retry"));
  expect(await screen.findByText("No upcoming events")).toBeTruthy();
});
it("ends the session on server rejection", async () => {
  signedIn();
  mock().mockResolvedValueOnce(reply({}, 401));
  render(<App />);
  await screen.findByLabelText("Email");
  expect(sessionStorage.getItem("token")).toBeNull();
});
it("combines all filters and clears them", async () => {
  signedIn();
  const api = mock();
  render(<App />);
  await screen.findByText("No upcoming events");
  const values = {
    "Event name": "Wave Night",
    Venue: "City Hall",
    Category: "Concert",
    "From (UTC)": "2035-01-01",
    "To (UTC)": "2035-12-31",
    "Min price (INR)": "0",
    "Max price (INR)": "125.50",
  };
  for (const [label, value] of Object.entries(values))
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  await screen.findByText("No matching events");
  const url = new URL(api.mock.calls[1][0], "http://localhost");
  expect(url.pathname).toBe("/api/events/search");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    name: "Wave Night",
    venue: "City Hall",
    category: "Concert",
    date_from: "2035-01-01",
    date_to: "2035-12-31",
    price_min: "0",
    price_max: "12550",
  });
  fireEvent.click(screen.getByText("Clear filters"));
  await screen.findByText("No upcoming events");
  expect(api.mock.calls[2][0]).toBe("/api/events");
  expect((screen.getByLabelText("Event name") as HTMLInputElement).value).toBe(
    "",
  );
});
it("rejects reversed limits before submitting", async () => {
  signedIn();
  const api = mock();
  render(<App />);
  await screen.findByText("No upcoming events");
  for (const [label, value] of [
    ["Min price (INR)", "50"],
    ["Max price (INR)", "10"],
  ])
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByText("Search"));
  expect(screen.getByRole("alert").textContent).toContain("Minimum");
  expect(api).toHaveBeenCalledTimes(1);
});
const booking = {
  id: 17,
  event_id: 1,
  tickets: 2,
  price_minor: 12550,
  total_minor: 25100,
  status: "confirmed",
  booked_at: "2026-01-01T10:00:00Z",
  event: concert,
};
const bookButton = () =>
  screen.getByRole("button", { name: "Book" }) as HTMLButtonElement;
it("validates quantity, submits once and displays the actual charged total after a price change", async () => {
  signedIn();
  let resolve!: (response: Response) => void;
  const pending = new Promise<Response>((done) => {
    resolve = done;
  });
  const api = mock()
    .mockResolvedValueOnce(reply([concert]))
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce(
      reply([{ ...concert, available_seats: 2, price_minor: 15000 }]),
    );
  render(<App />);
  await screen.findByText(concert.name);
  const input = screen.getByLabelText("Tickets for Wave Night");
  for (const value of ["0", "1.5", "5", ""]) {
    fireEvent.change(input, { target: { value } });
    expect(bookButton().disabled).toBe(true);
  }
  fireEvent.change(input, { target: { value: "2" } });
  expect(document.body.textContent).toContain("251.00");
  fireEvent.click(bookButton());
  fireEvent.click(bookButton());
  expect(api).toHaveBeenCalledTimes(2);
  expect(api.mock.calls[1][0]).toBe("/api/events/1/book");
  expect(api.mock.calls[1][1].body).toBe('{"tickets":2}');
  resolve(reply({ ...booking, total_minor: 30000, price_minor: 15000 }, 201));
  await screen.findByText("2 seats left");
  expect(screen.getByRole("status").textContent).toContain("300.00");
});
it("disables booking exactly at start while open", async () => {
  vi.useFakeTimers();
  signedIn();
  mock().mockResolvedValueOnce(
    reply([
      { ...concert, starts_at: new Date(Date.now() + 2000).toISOString() },
    ]),
  );
  render(<App />);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(bookButton().disabled).toBe(false);
  await act(async () => vi.advanceTimersByTimeAsync(1999));
  expect(bookButton().disabled).toBe(true);
});
it("reloads sold-out stock after a stale booking conflict", async () => {
  signedIn();
  mock()
    .mockResolvedValueOnce(reply([concert]))
    .mockResolvedValueOnce(reply({ detail: "Not enough seats" }, 409))
    .mockResolvedValueOnce(reply([{ ...concert, available_seats: 0 }]));
  render(<App />);
  await screen.findByText(concert.name);
  fireEvent.click(bookButton());
  await screen.findByText("Sold out");
  expect(bookButton().disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("Not enough seats");
});
it("shows booking errors without retrying the purchase", async () => {
  signedIn();
  const api = mock()
    .mockResolvedValueOnce(reply([concert]))
    .mockResolvedValueOnce(reply({ detail: "Booking failed" }, 500));
  render(<App />);
  await screen.findByText(concert.name);
  fireEvent.click(bookButton());
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Booking failed",
  );
  expect(bookButton().disabled).toBe(false);
  expect(api).toHaveBeenCalledTimes(2);
});
const openHistory = () =>
  fireEvent.click(screen.getByRole("button", { name: "My Bookings" }));
const cancelButton = () => screen.getByRole("button", { name: "Cancel" });
it("shows original totals and only cancels eligible bookings after confirmation", async () => {
  signedIn();
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  vi.stubGlobal("confirm", confirm);
  const changed = { ...booking, event: { ...concert, price_minor: 90000 } };
  const cancelled = { ...changed, status: "cancelled" };
  const api = mock()
    .mockResolvedValueOnce(reply([]))
    .mockResolvedValueOnce(
      reply([
        changed,
        { ...cancelled, id: 18 },
        {
          ...changed,
          id: 19,
          event: { ...concert, starts_at: "2020-01-01T00:00:00Z" },
        },
      ]),
    )
    .mockResolvedValueOnce(reply(cancelled))
    .mockResolvedValueOnce(reply([cancelled]))
    .mockResolvedValueOnce(reply([{ ...concert, available_seats: 6 }]));
  render(<App />);
  openHistory();
  await screen.findByText("Cancelled");
  expect(screen.getAllByText("Confirmed")).toHaveLength(2);
  expect(document.body.textContent).toContain("251.00");
  expect(document.body.textContent).not.toContain("900.00");
  expect(api.mock.calls[1][0]).toBe("/api/bookings/me");
  fireEvent.click(cancelButton());
  expect(api).toHaveBeenCalledTimes(2);
  fireEvent.click(cancelButton());
  fireEvent.click(cancelButton());
  await waitFor(() => expect(screen.queryByText("Confirmed")).toBeNull());
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(api.mock.calls[2][0]).toBe("/api/bookings/17/cancel");
  expect(api.mock.calls[2][1].method).toBe("POST");
  expect(api.mock.calls[3][0]).toBe("/api/bookings/me");
  expect(screen.queryByText("Cancel")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Events" }));
  await screen.findByText("6 seats left");
});
it("hides cancel when the event starts with history open", async () => {
  vi.useFakeTimers();
  signedIn();
  mock()
    .mockResolvedValueOnce(reply([]))
    .mockResolvedValueOnce(
      reply([
        {
          ...booking,
          event: {
            ...concert,
            starts_at: new Date(Date.now() + 2000).toISOString(),
          },
        },
      ]),
    );
  render(<App />);
  openHistory();
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(cancelButton()).toBeTruthy();
  await act(async () => vi.advanceTimersByTimeAsync(1999));
  expect(screen.queryByText("Cancel")).toBeNull();
});
it("retries failed history and handles empty history", async () => {
  signedIn();
  mock()
    .mockResolvedValueOnce(reply([]))
    .mockResolvedValueOnce(reply({ detail: "History unavailable" }, 500));
  render(<App />);
  openHistory();
  await screen.findByText(/History unavailable/);
  fireEvent.click(screen.getByText("Retry"));
  await screen.findByText("No bookings yet");
});
it.each([409, 500])("handles cancellation error %s", async (status) => {
  signedIn();
  vi.stubGlobal("confirm", () => true);
  const api = mock()
    .mockResolvedValueOnce(reply([]))
    .mockResolvedValueOnce(reply([booking]))
    .mockResolvedValueOnce(reply({ detail: "Cannot cancel" }, status))
    .mockResolvedValueOnce(reply([{ ...booking, status: "cancelled" }]));
  render(<App />);
  openHistory();
  await screen.findByText("Confirmed");
  fireEvent.click(cancelButton());
  await screen.findByText("Cannot cancel");
  if (status === 409) await screen.findByText("Cancelled");
  else {
    expect(cancelButton()).toBeTruthy();
    expect(api).toHaveBeenCalledTimes(3);
  }
});
it("locks booking until refreshed inventory arrives", async () => {
  signedIn();
  let release!: (response: Response) => void;
  const refresh = new Promise<Response>((resolve) => {
    release = resolve;
  });
  mock()
    .mockResolvedValueOnce(reply([concert]))
    .mockResolvedValueOnce(reply(booking, 201))
    .mockReturnValueOnce(refresh);
  render(<App />);
  await screen.findByText(concert.name);
  fireEvent.click(bookButton());
  await screen.findByText(/Booking confirmed/);
  expect(bookButton().disabled).toBe(true);
  release(reply([{ ...concert, available_seats: 2 }]));
  await screen.findByText("2 seats left");
  expect(bookButton().disabled).toBe(false);
});

it("blocks ordinary members opening the admin hash directly", async () => {
  signedIn();
  location.hash = "admin";
  const api = mock();
  render(<App />);
  await screen.findByText("Administrator access required");
  expect(screen.queryByText("Admin")).toBeNull();
  expect(screen.queryByText("New event")).toBeNull();
  expect(api).not.toHaveBeenCalled();
});
it("shows the admin inventory only after the profile check", async () => {
  signedIn();
  const api = mock(true)
    .mockResolvedValueOnce(reply([]))
    .mockResolvedValueOnce(reply([concert]));
  render(<App />);
  fireEvent.click(await screen.findByText("Admin"));
  await screen.findByText("Wave Night");
  expect(api.mock.calls[1][0]).toBe("/api/admin/events");
  expect(screen.getByText("New event")).toBeTruthy();
});
function manage() {
  signedIn();
  location.hash = "admin";
  const api = mock(true).mockResolvedValueOnce(reply([concert]));
  render(<App />);
  return api;
}
function changeField(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
it("keeps create input on duplicate, then refreshes inventory", async () => {
  const api = manage()
    .mockResolvedValueOnce(reply({ detail: "Event code already exists" }, 409))
    .mockResolvedValueOnce(reply(concert, 201))
    .mockResolvedValueOnce(reply([{ ...concert, name: "Late Show" }]));
  await screen.findByText("Wave Night");
  fireEvent.click(screen.getByText("New event"));
  for (const [label, value] of Object.entries({
    "Event code": "WAVE",
    "Event name": "Late Show",
    Venue: "Arena",
    Category: "Music",
    "Start (UTC)": "2035-06-01T19:00",
    "Ticket price (INR)": "19.25",
    "Available seats": "50",
  }))
    changeField(label, value);
  fireEvent.click(screen.getByText("Create event"));
  await screen.findByText("Event code already exists");
  expect(screen.getByDisplayValue("Late Show")).toBeTruthy();
  changeField("Event code", "NEW");
  fireEvent.click(screen.getByText("Create event"));
  await screen.findByText("Late Show");
  expect(api.mock.calls[2][0]).toBe("/api/events");
  expect(JSON.parse(api.mock.calls[2][1].body)).toEqual({
    code: "NEW",
    name: "Late Show",
    venue: "Arena",
    category: "Music",
    starts_at: "2035-06-01T19:00:00.000Z",
    price_minor: 1925,
    available_seats: 50,
  });
});
it("edits details without writing seat counts and retains changes on duplicate", async () => {
  const api = manage()
    .mockResolvedValueOnce(reply({ detail: "Event code already exists" }, 409))
    .mockResolvedValueOnce(reply(concert))
    .mockResolvedValueOnce(reply([{ ...concert, name: "Updated" }]));
  fireEvent.click(await screen.findByText("Edit"));
  expect(screen.queryByLabelText("Available seats")).toBeNull();
  changeField("Event name", "Updated");
  fireEvent.click(screen.getByText("Save changes"));
  await screen.findByText("Event code already exists");
  expect(screen.getByDisplayValue("Updated")).toBeTruthy();
  changeField("Event code", "NEW");
  fireEvent.click(screen.getByText("Save changes"));
  await screen.findByText("Updated");
  expect(api.mock.calls[2][1].method).toBe("PUT");
  expect(JSON.parse(api.mock.calls[2][1].body)).not.toHaveProperty(
    "available_seats",
  );
});
it("retains a rejected seat increment and reloads new stock", async () => {
  const api = manage()
    .mockResolvedValueOnce(
      reply(
        { detail: [{ loc: ["body", "seats"], msg: "Invalid increment" }] },
        422,
      ),
    )
    .mockResolvedValueOnce(reply(concert))
    .mockResolvedValueOnce(reply([{ ...concert, available_seats: 54 }]));
  fireEvent.click(await screen.findByText("Add seats"));
  changeField("Seats to add", "50");
  fireEvent.click(screen.getByText("Confirm addition"));
  await screen.findByText(/Invalid increment/);
  expect(screen.getByDisplayValue("50")).toBeTruthy();
  fireEvent.click(screen.getByText("Confirm addition"));
  await screen.findByText("54 available");
  expect(api.mock.calls[2][0]).toBe("/api/events/1/add-seats");
  expect(api.mock.calls[2][1].body).toBe('{"seats":50}');
});
it("confirms deletion, handles history conflicts and reloads after 204", async () => {
  const api = manage()
    .mockResolvedValueOnce(reply({ detail: "Has booking history" }, 409))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(reply([]));
  fireEvent.click(await screen.findByText("Delete"));
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Cancel"));
  fireEvent.click(await screen.findByText("Delete"));
  fireEvent.click(screen.getByText("Confirm deletion"));
  await screen.findByText("Has booking history");
  fireEvent.click(screen.getByText("Confirm deletion"));
  await screen.findByText("No events yet");
  expect(api.mock.calls[2][1].method).toBe("DELETE");
  expect(api.mock.calls[2][0]).toBe("/api/events/1");
});
it("removes admin navigation when inventory access has been revoked", async () => {
  signedIn();
  location.hash = "admin";
  mock(true).mockResolvedValueOnce(
    reply({ detail: "Administrator access required" }, 403),
  );
  render(<App />);
  await screen.findByText("Administrator access required");
  expect(screen.queryByRole("button", { name: "Admin" })).toBeNull();
  expect(screen.queryByText("New event")).toBeNull();
});
it("retries transient inventory errors without losing admin access", async () => {
  signedIn();
  location.hash = "admin";
  mock(true)
    .mockResolvedValueOnce(reply({ detail: "Temporarily unavailable" }, 503))
    .mockResolvedValueOnce(reply([concert]));
  render(<App />);
  fireEvent.click(await screen.findByText("Retry"));
  await screen.findByText("Wave Night");
});
it("returns to login if the session expires while saving", async () => {
  manage().mockResolvedValueOnce(reply({}, 401));
  fireEvent.click(await screen.findByText("Add seats"));
  changeField("Seats to add", "4");
  fireEvent.click(screen.getByText("Confirm addition"));
  await screen.findByLabelText("Email");
  expect(sessionStorage.getItem("token")).toBeNull();
});
