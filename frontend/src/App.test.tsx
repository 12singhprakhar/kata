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
const mock = () => {
  const fetcher = vi.fn().mockImplementation(async () => reply([]));
  vi.stubGlobal("fetch", fetcher);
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
