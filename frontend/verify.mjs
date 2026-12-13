import { chromium } from "playwright-core";
import { createServer } from "vite";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
const python =
  process.platform === "win32"
    ? ".venv/Scripts/python.exe"
    : ".venv/bin/python";
const adminPassword = randomUUID();
const backend = spawn(
  python,
  [
    "-u",
    "-c",
    `
from pathlib import Path
import tempfile, socket, uvicorn
from main import create_app
from database import migrate
from auth import Credentials, create_user
import os
with tempfile.TemporaryDirectory() as tmp:
    app=create_app(Path(tmp)/'verify.sqlite3')
    migrate(app.state.engine)
    create_user(app.state.engine, Credentials(email="organizer@example.com", password=os.environ["VERIFY_PASSWORD"]),admin=True)
    with app.state.engine.begin() as db:
        for code,name,category,price,seats in [('JAZZ','Midnight Jazz','Concert',12550,4),('ART','The Art of Type','Conference',0,0),('STAGE','The Glass House','Theatre',75000,25)]:
            db.exec_driver_sql("INSERT INTO events (code,name,venue,category,starts_at,price_minor,available_seats) VALUES (?,?,'City Hall',?,'2035-06-01T19:00:00Z',?,?)",(code,name,category,price,seats))
    sock=socket.socket()
    sock.bind(('127.0.0.1',0))
    print(sock.getsockname()[1])
    import threading, sys
    service=uvicorn.Server(uvicorn.Config(app,log_level='warning'))
    def shutdown():
        sys.stdin.read()
        service.should_exit=True
    threading.Thread(target=shutdown,daemon=True).start()
    service.run(sockets=[sock])
`,
  ],
  {
    env: { ...process.env, VERIFY_PASSWORD: adminPassword },
    cwd: "../backend",
    stdio: ["pipe", "pipe", "inherit"],
  },
);
let browser, vite;
try {
  const port = Number(
    (await once(backend.stdout, "data"))[0].toString().trim(),
  );
  assert(port);
  vite = await createServer({
    server: {
      host: "127.0.0.1",
      port: 5192,
      proxy: { "/api": "http://127.0.0.1:" + port },
    },
  });
  await vite.listen();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const checks = [];
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 960 },
      timezoneId: "Asia/Kolkata",
    });
    page.setDefaultTimeout(7000);
    await page.goto(vite.resolvedUrls.local[0] + "#events");
    const button = (name) => page.getByRole("button", { name, exact: true });
    await page.getByLabel("Email").waitFor();
    await page.screenshot({
      path: join(tmpdir(), "encore-login-" + width + ".png"),
    });
    await page.keyboard.press("Tab");
    checks.push(
      await page.evaluate(
        () =>
          document.activeElement.tagName === "INPUT" &&
          getComputedStyle(document.activeElement).outlineStyle !== "none",
      ),
    );
    await button("Create account").click();
    const email = randomUUID() + "@example.com",
      password = randomUUID();
    const fill = async () => {
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
    };
    await fill();
    await button("Create account").click();
    await page.getByText("Midnight Jazz").waitFor();
    await page.getByText("Sold out").waitFor();
    await page.screenshot({
      path: join(tmpdir(), "encore-events-" + width + ".png"),
      fullPage: true,
    });
    checks.push(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          Array.from(document.querySelectorAll("input,button")).every(
            (e) => e.offsetHeight >= 40,
          ),
      ),
    );
    checks.push(
      await page.evaluate(() =>
        Array.from(document.querySelectorAll("article")).every((card) => {
          const bounds = card.getBoundingClientRect();
          return Array.from(card.querySelectorAll("input,button")).every(
            (control) => {
              const rect = control.getBoundingClientRect();
              return (
                rect.left >= bounds.left &&
                rect.right <= bounds.right &&
                rect.width >= 44 &&
                rect.height <= 60
              );
            },
          );
        }),
      ),
    );
    for (const [label, value] of Object.entries({
      "Event name": "jazz",
      Venue: "City Hall",
      Category: "Concert",
      "From (UTC)": "2035-06-01",
      "To (UTC)": "2035-06-01",
      "Min price (INR)": "125.50",
      "Max price (INR)": "125.50",
    }))
      await page.getByLabel(label).fill(value);
    await button("Search").click();
    await page.getByText("Sold out").waitFor({ state: "hidden" });
    await page.getByText("Midnight Jazz").waitFor();
    assert.equal(await page.locator("article").count(), 1);
    await button("Clear filters").click();
    await page.getByText("Sold out").waitFor();
    const jazz = page.locator("article").filter({ hasText: "Midnight Jazz" });
    assert(
      await page
        .locator("article")
        .filter({ hasText: "Sold out" })
        .getByText("Book", { exact: true })
        .isDisabled(),
    );
    await jazz.getByRole("spinbutton").fill("2");
    await jazz.getByText(/251.00/).waitFor();
    await jazz.getByRole("button", { name: "Book" }).click();
    await jazz.getByText("2 seats left").waitFor();
    await button("My Bookings").click();
    await page.getByText("Confirmed", { exact: true }).waitFor();
    await page.screenshot({
      path: join(tmpdir(), "encore-history-" + width + ".png"),
      fullPage: true,
    });
    checks.push(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    checks.push(
      await page
        .locator(".history .info")
        .evaluate((el) => el.getBoundingClientRect().width >= 200),
    );
    page.once("dialog", (dialog) => dialog.accept());
    await button("Cancel").click();
    await page.getByText("Cancelled", { exact: true }).waitFor();
    await button("Events").click();
    await jazz.getByText("4 seats left").waitFor();
    await button("Log out").click();
    await fill();
    await button("Log in").click();
    await page.getByText("Midnight Jazz").waitFor();
    console.log(
      width,
      "auth, search, booking and cancellation passed",
      checks.slice(-5),
    );
    assert.equal(await button("Admin").count(), 0);
    await page.goto(vite.resolvedUrls.local[0] + "#admin");
    await page.getByText("Administrator access required").waitFor();
    assert.equal(
      await page.evaluate(
        async () =>
          (
            await fetch("/api/admin/events", {
              headers: { Authorization: "Bearer " + sessionStorage.token },
            })
          ).status,
      ),
      403,
    );
    await button("Log out").click();
    await page.getByLabel("Email").fill("organizer@example.com");
    await page.getByLabel("Password").fill(adminPassword);
    await page.keyboard.press("Enter");
    await button("Admin").press("Enter");
    await page.getByText("Midnight Jazz").waitFor();
    const fits = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    checks.push(
      await fits(),
      await page
        .locator(".managed")
        .first()
        .locator(".info")
        .evaluate((el) => el.clientWidth >= 200),
    );
    await button("New event").press("Enter");
    await page.getByLabel("Event code").waitFor();
    assert(
      await page
        .getByLabel("Event code")
        .evaluate((el) => el === document.activeElement),
    );
    await page.keyboard.type("JAZZ");
    await page.keyboard.press("Tab");
    await page.keyboard.type("Sunset Sessions");
    for (const [label, value] of Object.entries({
      Venue: "Open Air Theatre",
      Category: "Concert",
      "Start (UTC)": "2036-05-10T16:00",
      "Ticket price (INR)": "350.50",
      "Available seats": "30",
    }))
      await page.getByLabel(label).fill(value);
    await button("Create event").press("Enter");
    await page.getByText("Event code already exists").waitFor();
    assert.equal(
      await page.getByLabel("Event name").inputValue(),
      "Sunset Sessions",
    );
    await page.getByLabel("Event code").fill("SUNSET");
    checks.push(
      await fits(),
      await page
        .getByLabel("Start (UTC)")
        .evaluate((el) => el.clientWidth >= 220),
    );
    await button("Create event").press("Enter");
    const card = page.locator("article").filter({ hasText: "Sunset Sessions" });
    await card.getByText("30 available").waitFor();
    await card.getByText("Edit", { exact: true }).press("Enter");
    await page.getByLabel("Venue").fill("Riverside Arena");
    await page.screenshot({
      path: join(tmpdir(), "encore-edit-" + width + ".png"),
      fullPage: true,
    });
    await button("Save changes").press("Enter");
    await card.getByText(/Riverside Arena/).waitFor();
    await card.getByText("Add seats").press("Enter");
    await page.getByLabel("Seats to add").fill("20");
    await button("Confirm addition").press("Enter");
    await card.getByText("50 available").waitFor();
    await page.screenshot({
      path: join(tmpdir(), "encore-admin-" + width + ".png"),
      fullPage: true,
    });
    await card.getByText("Delete").press("Enter");
    await button("Cancel").press("Enter");
    await card.getByText("Delete").press("Enter");
    await button("Confirm deletion").press("Enter");
    await page.getByText("Event deleted").waitFor();
    await page.getByText("Midnight Jazz").waitFor();
    assert.equal(await card.count(), 0);
    console.log(width, "admin keyboard and layout", checks.slice(-4));
    await page.close();
  }
  assert(
    checks.every(Boolean),
    "Keyboard focus or responsive control size failed",
  );
} finally {
  if (backend.exitCode === null) {
    const closed = once(backend, "exit");
    backend.stdin.end();
    assert.equal((await closed)[0], 0);
  }
  await browser?.close();
  await vite?.close();
}
