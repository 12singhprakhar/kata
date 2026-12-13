// Exercise the assessment walkthrough against two successive Uvicorn processes.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const file = join(tmpdir(), "encore-" + randomUUID() + ".sqlite3");
const passwords = {
  alice: randomUUID(),
  bob: randomUUID(),
  organizer: randomUUID(),
};
const account = (name) => ({
  email: name + "@example.com",
  password: passwords[name],
});
let server, base, browser, vite;
async function stop() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const closed = once(server, "exit");
    server.stdin.end();
    assert.equal((await closed)[0], 0);
  }
}
async function start() {
  server = spawn(
    process.platform === "win32"
      ? ".venv/Scripts/python.exe"
      : ".venv/bin/python",
    [
      "-u",
      "-c",
      `
import os, socket, sqlite3, uvicorn
from pathlib import Path
from main import create_app
from database import migrate
from auth import Credentials, create_user
path=Path(os.environ["DEMO_DB"])
fresh=not path.exists()
app=create_app(path)
migrate(app.state.engine)
with app.state.engine.connect() as db:
    assert db.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()=="001_events"
    assert db.exec_driver_sql("PRAGMA foreign_keys").scalar()==1
    assert not db.exec_driver_sql("PRAGMA foreign_key_check").all()
    if fresh:
        for table in ("events","bookings","users"):
            assert db.exec_driver_sql(f"SELECT count(*) FROM {table}").scalar()==0
if fresh:
    create_user(app.state.engine,Credentials(email="organizer@example.com",password=os.environ["DEMO_PASS"]),admin=True)
sock=socket.socket()
sock.bind(("127.0.0.1",0))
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
      cwd: "../backend",
      env: { ...process.env, DEMO_DB: file, DEMO_PASS: passwords.organizer },
      stdio: ["pipe", "pipe", "inherit"],
    },
  );
  const port = Number(
    (
      await once(server.stdout, "data", { signal: AbortSignal.timeout(15000) })
    )[0].toString(),
  );
  assert(port);
  base = "http://127.0.0.1:" + port;
  for (let n = 0; n < 60; n++) {
    if (
      await fetch(base + "/health")
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await delay(100);
  }
  throw new Error("API startup timed out");
}
async function call(
  token,
  path,
  status = 200,
  data,
  method = data ? "POST" : "GET",
) {
  const result = await fetch(base + "/api/" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(data),
  });
  assert.equal(result.status, status, method + " " + path);
  if (status !== 204) return result.json();
}
const login = async (name) =>
  (await call(null, "auth/login", 200, account(name))).access_token;
const live = {
  code: "LIVE01",
  name: "Twilight Concert",
  venue: "Riverside Arena",
  category: "Concert",
  starts_at: "2036-11-21T14:00:00Z",
  price_minor: 25000,
};
try {
  await start();
  const first = server.pid;
  console.log("Fresh migration and foreign keys passed");
  for (const name of ["alice", "bob"])
    await call(null, "auth/register", 201, account(name));
  const alice = await login("alice"),
    bob = await login("bob"),
    admin = await login("organizer");
  const create = { ...live, available_seats: 3 };
  await call(alice, "events", 403, create);
  const event = await call(admin, "events", 201, create);
  await call(admin, "events", 409, create);
  const spare = await call(admin, "events", 201, {
    ...create,
    code: "OTHER",
    name: "Morning Concert",
  });
  await call(admin, "events/" + spare.id, 409, live, "PUT");
  const path = "events/" + event.id;
  const stock = async (token, count) => {
    const rows = await call(token, "events");
    assert.equal(
      rows.find((row) => row.id === event.id).available_seats,
      count,
    );
  };
  assert.equal(
    (await call(admin, "admin/events")).find((row) => row.id === spare.id).code,
    "OTHER",
  );
  console.log("Role and duplicate create/update checks passed");
  vite = await createServer({
    server: { host: "127.0.0.1", port: 5193, proxy: { "/api": base } },
  });
  await vite.listen();
  browser = await chromium.launch({ channel: "chrome" });
  console.log("Chrome", browser.version());
  const page = await browser.newPage({ timezoneId: "Asia/Kolkata" });
  page.setDefaultTimeout(8000);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const capture = async (name) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
      await page.evaluate(() => document.fonts.ready);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.screenshot({
        path: join(tmpdir(), "encore-" + name + "-" + width + ".png"),
        fullPage: true,
      });
    }
  };
  await page.goto(vite.resolvedUrls.local[0]);
  await page.getByLabel("Email").fill(account("alice").email);
  await page.getByLabel("Password").fill(passwords.alice);
  await click("Log in");
  await page.getByText("Morning Concert").waitFor();
  for (const [key, value] of Object.entries({
    "Event name": "Twilight",
    Venue: live.venue,
    Category: live.category,
    "From (UTC)": "2036-11-21",
    "To (UTC)": "2036-11-21",
    "Min price (INR)": "250",
    "Max price (INR)": "250",
  }))
    await page.getByLabel(key).fill(value);
  const searched = page.waitForResponse(
    (r) => r.url().includes("/api/events/search?") && r.ok(),
  );
  await click("Search");
  await searched;
  await page.getByText("Twilight Concert").waitFor();
  assert.equal(await page.locator("article").count(), 1);
  await capture("filtered");
  await page.getByLabel("Tickets for Twilight Concert").fill("2");
  await page.getByText(/500\.00/).waitFor();
  await capture("booking");
  await click("Book");
  await page.getByText("1 seat left").waitFor();
  const [purchase] = await call(alice, "bookings/me");
  assert.equal(purchase.total_minor, 50000);
  assert.equal(purchase.status, "confirmed");
  await call(bob, path + "/book", 409, { tickets: 2 });
  await stock(bob, 1);
  const own = await call(bob, path + "/book", 201, { tickets: 1 });
  await stock(bob, 0);
  await page.reload();
  const sold = page.locator("article").filter({ hasText: live.name });
  await sold.getByText("Sold out").waitFor();
  assert(await sold.getByRole("button", { name: "Book" }).isDisabled());
  assert.deepEqual(
    (await call(bob, "bookings/me")).map((b) => b.id),
    [own.id],
  );
  const cancel = "bookings/" + purchase.id + "/cancel";
  await call(bob, cancel, 403, {});
  await stock(alice, 0);
  await call(admin, path + "/add-seats", 200, { seats: 5 });
  await call(admin, path, 200, { ...live, price_minor: 30000 }, "PUT");
  await stock(alice, 5);
  await click("My Bookings");
  await page.getByText("Confirmed", { exact: true }).waitFor();
  await page.getByText(/500\.00/).waitFor();
  assert.equal((await call(alice, "bookings/me"))[0].event.price_minor, 30000);
  await capture("history");
  page.once("dialog", (dialog) => dialog.accept());
  await click("Cancel");
  await page.getByText("Cancelled", { exact: true }).waitFor();
  await stock(alice, 7);
  await call(alice, cancel, 409, {});
  await stock(alice, 7);
  console.log(
    "Bookings, sell-out, privacy, price snapshot and cancellation passed",
  );
  await browser.close();
  await vite.close();
  await stop();
  await start();
  assert.notEqual(server.pid, first);
  const again = await login("alice");
  const [saved] = await call(again, "bookings/me");
  assert.equal(saved.id, purchase.id);
  assert.equal(saved.status, "cancelled");
  assert.equal(saved.total_minor, 50000);
  assert.equal(
    (await call(await login("bob"), "bookings/me"))[0].status,
    "confirmed",
  );
  await stock(again, 7);
  await call(
    await login("organizer"),
    "events/" + spare.id,
    204,
    undefined,
    "DELETE",
  );
  assert.deepEqual(
    (await call(again, "events")).map((e) => e.code),
    ["LIVE01"],
  );
  console.log("Restart persistence and unused event deletion passed");
} finally {
  if (browser?.isConnected()) await browser.close();
  if (vite?.httpServer?.listening) await vite.close();
  await stop();
  await unlink(file).catch((err) => {
    if (err.code !== "ENOENT") throw err;
  });
}
