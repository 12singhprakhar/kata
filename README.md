# Encore | Event ticket booking

Encore is a full-stack implementation of the Incubyte event booking kata. Members find upcoming events, book tickets and cancel their own reservations. Administrators manage events and seat inventory. SQLite stores accounts, events and the original price of each booking across restarts.

[Run locally](#run-locally) · [API guide](#api-guide) · [Screenshots](#screenshots) · [Test report](TEST_REPORT.md) · [Assessment audit](ASSESSMENT_AUDIT.md) · [My AI Usage](#my-ai-usage)

![Filtered concert with two tickets selected and a total of INR 500](screenshots/booking-1440.png)

## Architecture

The browser calls relative `/api` URLs. Vite proxies those requests to FastAPI on port 8000 during development. FastAPI validates inputs, authenticates the caller and runs SQLAlchemy Core transactions against a file-backed SQLite database.

| Area | Implementation |
| --- | --- |
| React SPA | [App.tsx](frontend/src/App.tsx) handles sessions and hash navigation. [api.ts](frontend/src/api.ts) handles HTTP, bearer tokens and errors. TypeScript, semantic HTML5, CSS3 and Tailwind provide the responsive UI. |
| Member screens | [Dashboard](frontend/src/Dashboard.tsx), [filters](frontend/src/Filters.tsx) and [history](frontend/src/History.tsx) handle discovery, booking and cancellation. |
| Administration | [Admin](frontend/src/Admin.tsx) and [Editor](frontend/src/Editor.tsx) manage all events, including past ones. |
| API | [main.py](backend/main.py) wires [authentication](backend/auth.py), [events](backend/events.py) and [bookings](backend/bookings.py) into the app. |
| Storage | [database.py](backend/database.py) configures foreign keys and runs [Alembic migrations](backend/migrations/versions/001_events.py). Each booking references one user and one event. |

## Run locally

**Prerequisites.** The verified Windows setup used PowerShell 5.1, Python 3.14.6 with SQLite 3.50.4, Node.js 24.15.0 and npm 11.12.1. SQLite must support RETURNING (3.35 or newer). The browser tests also require installed Google Chrome. The first installation needs package registry access.

Open PowerShell in the repository root, the folder containing `backend` and `frontend`. The commands use the virtual environment's interpreter directly. Activation is unnecessary.

### Install and migrate

```powershell
python -m venv backend/.venv
$py = "backend/.venv/Scripts/python.exe"
& $py -m pip install -q -r backend/requirements.txt
& $py -m pip check
npm.cmd --prefix frontend ci --no-fund --no-audit
& $py backend/database.py
```

The migration creates `backend/tickets.sqlite3` on a fresh checkout. The API and administrator command also upgrade to the latest revision on startup. Revision `001_events` preserves existing accounts. Back up existing data before upgrading.

### Create the first administrator

```powershell
backend/.venv/Scripts/python.exe backend/create_admin.py admin@example.com
```

Enter a password of 12–256 characters twice at the hidden prompts. Run this once per new administrator. The command rejects an existing email and cannot promote an existing member. Its optional `--database` argument targets a separate SQLite file.

### Terminal 1 · API

```powershell
$py = "backend/.venv/Scripts/python.exe"
& $py -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Open [API documentation](http://127.0.0.1:8000/docs) or [health check](http://127.0.0.1:8000/health). The health check should return `{"database":"ok"}`.

### Terminal 2 · SPA

Start a second PowerShell terminal at the repository root.

```powershell
Set-Location frontend
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Visit [Encore](http://127.0.0.1:5173/). Stop each server with Ctrl+C when finished.

1. **Seed an event.** A new database starts empty. Log in as the administrator, open **Admin → New event**, enter a unique code and a future UTC start time, and set a price and seat count.
2. **Book as a member.** Log out, select **Create account**, and register with a different email. Registration signs you in. Search for the event, select a whole quantity, check the total and choose **Book**.
3. **Cancel.** Open **My Bookings**, choose **Cancel** on a confirmed future booking and accept the confirmation. The cancelled record remains in history. Return to **Events** to see the restored seats.

### Configuration

- No secret is needed for a single local instance. A new random signing key on each startup invalidates previous sessions. To retain sessions across restarts, supply the same securely generated `JWT_SECRET` environment variable to the backend before launch. Use at least 32 random bytes. The app reads the process environment directly. Keep keys out of Git.
- Passwords use Argon2id. HS256 bearer tokens expire after 30 minutes. The SPA uses tab-scoped session storage. The API reloads the account role from SQLite on protected requests.
- The [development proxy](frontend/vite.config.ts) targets `127.0.0.1:8000`. A deployed frontend needs a corresponding API route and persistent storage. No hosted deployment is included.

## API guide

All routes below use the `/api` prefix. Send JSON with `Content-Type: application/json`. Protected endpoints require `Authorization: Bearer <access_token>`. Missing or invalid authentication returns 401. Insufficient permissions return 403.

| Method and path | Access | Behavior |
| --- | --- | --- |
| POST /auth/register | Public | Register with email and password. Normalized duplicate emails return 409. Public role fields are rejected. |
| POST /auth/login | Public | Exchange credentials for an access token. |
| GET /auth/me | Signed in | Read the current ID, email and administrator flag. |
| GET /events | Signed in | List upcoming events in start order, then ID order. |
| GET /events/search | Signed in | Combine the optional filters below. No matches return an empty array. |
| POST /events | Admin | Create an event and return its generated ID and details (201). |
| PUT /events/{id} | Admin | Replace the event details. Omit ID and available_seats. |
| DELETE /events/{id} | Admin | Delete an unused event (204). Any booking history blocks deletion (409). |
| POST /events/{id}/add-seats | Admin | Increment inventory with `{"seats":50}`. |
| GET /admin/events | Admin | List all events, including those that already started. |
| POST /events/{id}/book | Signed in | Submit `{"tickets":2}` and receive a confirmed booking (201). |
| GET /bookings/me | Signed in | List only the caller's bookings, newest first, with current event details and original amounts. |
| POST /bookings/{id}/cancel | Owner | Cancel the entire booking using its booking ID. No request body is required. |

### Try the API in PowerShell

With the backend running, open a third terminal. This example creates a disposable ordinary account, keeps the token in memory and performs a filtered search. Use the UI for an account you intend to keep.

```powershell
$base = "http://127.0.0.1:8000/api"
$account = @{ email = "reader-$([guid]::NewGuid())@example.com"; password = [guid]::NewGuid().ToString() } | ConvertTo-Json
Invoke-RestMethod "$base/auth/register" -Method Post -ContentType application/json -Body $account
$session = Invoke-RestMethod "$base/auth/login" -Method Post -ContentType application/json -Body $account
$headers = @{ Authorization = "Bearer $($session.access_token)" }
Invoke-RestMethod "$base/auth/me" -Headers $headers
Invoke-RestMethod "$base/events/search?category=concert&price_max=25000" -Headers $headers
```

Example administrator request body for `POST /api/events` in Swagger UI.

```json
{
  "code": "LIVE01",
  "name": "Twilight Concert",
  "venue": "Riverside Arena",
  "category": "Concert",
  "starts_at": "2036-11-21T14:00:00Z",
  "price_minor": 25000,
  "available_seats": 3
}
```

For an upcoming event with two or more remaining seats, the following example books two and then cancels that booking. Replace 1 with the event ID.

```powershell
$eventId = 1
$booking = Invoke-RestMethod "$base/events/$eventId/book" -Headers $headers -Method Post -ContentType application/json -Body '{"tickets":2}'
Invoke-RestMethod "$base/bookings/me" -Headers $headers
Invoke-RestMethod "$base/bookings/$($booking.id)/cancel" -Headers $headers -Method Post
```

### Design assumptions and edge cases

- **Search.** Combine `name` and `venue` literal substrings with an exact `category` match. SQLite ignores ASCII case for these filters. All supplied filters must match. Event codes are trimmed, case-sensitive and unique on create and update. An unchanged code is valid.
- **Time.** The API stores UTC. Event input accepts an ISO 8601 timestamp with Z or offset. The admin form uses UTC and event cards show local time. Inclusive `date_from` and `date_to` accept timestamps or whole UTC calendar days. Encode a positive offset's plus sign as `%2B`. Started events are excluded from browsing. Sold-out future events remain visible.
- **Money.** The UI uses INR. API `price_minor`, `price_min`, `price_max` and `total_minor` use integer paise. Both filter limits are inclusive. The server uses the price at purchase, so the confirmed total can differ from a stale preview. A later edit leaves earlier booking amounts intact.
- **Inventory.** Prices and starting inventory are nonnegative integers. Purchases and additions require positive JSON integers. Invalid inputs and reversed ranges return 422. Missing records return 404. Insufficient seats, started events and repeated cancellations return 409. No failed request should change inventory.
- **Concurrency.** Booking and cancellation acquire a SQLite write lock before checking time. A conditional update and its related write commit together or roll back together. Only a confirmed booking's owner may cancel strictly before start. The status update returns the original quantity exactly once. Event edits exclude inventory. The separate seat increment cannot overwrite concurrent purchases.
- **Freshness.** The dashboard refreshes every 30 seconds after successful reads and refreshes after booking or a stock conflict. The UI disables duplicate submissions in flight. The API has no idempotency key for purchases or additions. After an uncertain network result, check history or inventory before retrying.

## Verification

The [test report](TEST_REPORT.md) includes exact clean-install commands, coverage, environment, warnings, limitations and restart evidence for revision `99cac4c`. That run passed 89 pytest cases, 28 Vitest cases and both Playwright scripts. See the [requirement audit](ASSESSMENT_AUDIT.md) for TDD evidence and outstanding submission items.

Run from the repository root after installing dependencies. The browser scripts start temporary local servers with separate SQLite files and synthetic accounts. They write screenshots under the system temporary directory.

```powershell
$py = "backend/.venv/Scripts/python.exe"
& $py -m ruff check backend
$testTemp = Join-Path $env:TEMP ('encore-tests-' + [guid]::NewGuid())
& $py -m coverage run --branch --source=backend --omit="*/test_*.py,*/.venv/*" -m pytest backend -q --basetemp=$testTemp --tb=short
& $py -m coverage report -m --precision=2
Set-Location frontend
npm.cmd run coverage
npm.cmd run lint
npm.cmd run build
node demo.mjs
node verify.mjs
```

## Screenshots

The screenshots use synthetic events. Select a phone preview to view it at full resolution.

| Filtered results | My Bookings | Edit event |
| --- | --- | --- |
| ![Filtered dashboard](screenshots/filtered-390.png) | ![Booking history and cancellation](screenshots/history-390.png) | ![Edit event form](screenshots/edit-390.png) |

![Admin inventory and event controls](screenshots/admin-1440.png)

[Login](screenshots/login-1440.png) · [Upcoming events](screenshots/events-1440.png) · [My Bookings](screenshots/history-1440.png) · [Phone booking](screenshots/booking-390.png) · [All captures](screenshots/)

## My AI Usage

I used OpenAI Codex in VS Code throughout this assessment. I supplied the assessment, selected the Python and SQLite stack, and directed the work in stages. Codex read the PDF, drafted the implementation walkthrough and generated substantial parts of the application, tests and documentation.

- **Backend.** Codex wrote FastAPI handlers, SQLite migrations, authentication, filtering, and transaction logic for ticket purchases and cancellations. It wrote tests for overselling, duplicate cancellation, ownership, price snapshots and rollback.
- **Frontend.** Codex adapted the Vite React starter, built the account, event, booking and administration screens, and wrote Vitest and Playwright checks.
- **Debugging and verification.** Codex ran the suites and investigated failures. For example, a browser test caught the narrow mobile date field, and a delayed-response test exposed a second-click window while inventory refreshed. Codex revised the layouts and submission handling, ran the isolated restart demo and recorded the results.
- **Workflow.** Codex prepared commits with AI co-authorship, captured the synthetic screenshots and drafted the README, report and audit. The commit bodies identify specific contributions.

**Personal reflection** — Pending the author's account of the impact on the work, mistakes encountered and review process.
