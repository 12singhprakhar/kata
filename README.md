# Event ticket booking

A new ticket booking kata using FastAPI, persistent SQLite and a React SPA with HTML5, CSS3 and Tailwind.

Raw Codex session snapshots in prompts/ are ignored until privacy review. Refresh with python archive_sessions.py before submission and explicitly stage reviewed files with git add -f.

## Local development

From the repository root in PowerShell, run the backend in one terminal.

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
backend/.venv/Scripts/python.exe -m pytest backend
backend/.venv/Scripts/python.exe -m uvicorn main:app --app-dir backend --reload
```

Visit http://127.0.0.1:8000/health to check backend/tickets.sqlite3. In another terminal run the React shell.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

The local pre-commit hook snapshots Codex sessions from this project and its parent workspace. Run python archive_sessions.py again after the last session. Review for unrelated sessions and sensitive information before staging.

## Authentication

From the repository root, create an administrator in backend/tickets.sqlite3 with the following command.

```powershell
backend/.venv/Scripts/python.exe backend/create_admin.py admin@example.com
```

Enter the password twice at the hidden prompts. Existing accounts cannot be promoted by this command. The optional --database argument selects a different SQLite file.

Both POST /api/auth/register and POST /api/auth/login accept JSON with only email and password. Registration requires 12-256 password characters and returns the user ID, normalized email and is_admin flag (201). Duplicate emails return 409. Invalid credentials return 401. Login returns access_token and token_type. Use Authorization: Bearer <access_token> for future protected endpoints. A valid account without admin permission receives 403 on admin routes.

Tokens expire after 30 minutes. By default each app instance generates a fresh signing key, so restarting invalidates sessions. To share sessions across workers or restarts, set JWT_SECRET in the server environment to the same securely generated random secret (at least 32 random bytes). Keep it outside Git and chat logs.

## Event administration and migrations

Install the updated backend requirements before starting. SQLite 3.35+ is required for RETURNING. Both application startup and the administrator command automatically run Alembic upgrades. To upgrade backend/tickets.sqlite3 explicitly from the repository root, run `backend/.venv/Scripts/python.exe backend/database.py`. Back up existing data first. Revision 001_events retains existing accounts and adds events and booking history with enforced foreign keys.

Send an administrator bearer token on every event write. Missing or invalid authentication returns 401 and ordinary accounts receive 403.

POST /api/events creates an event (201) and returns its generated ID. For example, a ticket costing 12.50 in a two-decimal currency uses 1250 minor units.

```json
{
  "code": "LIVE01",
  "name": "Evening concert",
  "venue": "Town Hall",
  "category": "concert",
  "starts_at": "2030-01-01T18:00:00+05:30",
  "price_minor": 1250,
  "available_seats": 50
}
```

Use ISO 8601 with an offset or Z. Times are stored and returned in UTC. Prices and seat counts must be nonnegative JSON integers. Codes are trimmed and case-sensitive. Duplicate codes return 409 on creation or update.

### Seat-edit policy

PUT /api/events/{id} replaces all event details (200). Send every field above except available_seats. Including inventory or an ID in the body returns 422. The update never writes the seat count, so older forms cannot undo bookings. After creation, inventory changes are reserved for booking, cancellation and seat addition.

Administrators can send POST /api/events/{id}/add-seats with JSON `{"seats":50}`. The server adds 50 to the current count in one atomic update and returns the updated event (200). An upcoming sold-out event becomes bookable again. Each successful request adds seats again, so avoid automatically retrying it. Only a positive JSON integer is accepted. Invalid input or a resulting count above 9223372036854775807 returns 422 and leaves inventory unchanged. An unknown event returns 404.

DELETE /api/events/{id} removes unused events (204). Any booking history, including cancellations, blocks deletion (409). Both PUT and DELETE return 404 for unknown positive IDs.

## Browse and search events

Send `Authorization: Bearer <access_token>` as a user or administrator. Both GET /api/events and GET /api/events/search return an array of events starting strictly after the current instant, including sold-out events. Results are ordered by UTC start time and then ID, both ascending. No matches return 200 with an empty array. Missing or invalid authentication returns 401.

Use the following optional query parameters on GET /api/events/search. All supplied filters must match. Omitting them returns the same list as GET /api/events.

| Query parameter | Matching rule |
| --- | --- |
| name, venue | Literal substring, ignoring ASCII letter case |
| category | Exact match, ignoring ASCII letter case |
| date_from, date_to | Inclusive lower and upper limits on the start time |
| price_min, price_max | Inclusive nonnegative integer limits in the same minor units as price_minor |

A YYYY-MM-DD date covers a UTC calendar day. The lower limit starts at midnight and the upper limit includes 23:59:59.999999. For precise instants use ISO 8601 timestamps with Z or an explicit offset. Encode a positive offset's plus sign as %2B in a URL. For example, 2030-01-02T10:00:00%2B05:30 equals 2030-01-02T04:30:00Z. Invalid dates, timestamps without offsets and reversed ranges return 422.

```http
GET /api/events/search?name=live&venue=hall&category=concert&date_from=2030-01-01&date_to=2030-01-31&price_min=0&price_max=5000
```

## Book tickets

Send POST /api/events/{id}/book with a bearer token and JSON body `{"tickets":2}`. Only positive JSON integers are accepted. Extra fields, including client prices and totals, return 422. A successful request returns 201 with the booking ID, user_id, event_id, tickets, price_minor, total_minor, booked_at (UTC) and confirmed status. A later event price change leaves these recorded amounts unchanged.

The server checks the start time after acquiring the SQLite write lock. The conditional inventory decrement and confirmed booking insert commit together. Missing authentication returns 401, an unknown event returns 404, and insufficient seats or an event at or past its start returns 409. A total outside the signed SQLite integer range returns 422. A failed insert rolls back inventory and returns 500.

## Personal booking history and cancellation

Both routes require a bearer token (401 if missing or invalid).

GET /api/bookings/me returns the caller's confirmed and cancelled bookings, newest first. Each entry contains the original ticket quantity, price_minor, total_minor, booked_at UTC timestamp and status. The nested event contains current details, including its current price and availability. An account with no bookings receives an empty array.

POST /api/bookings/{id}/cancel takes the booking ID and no request body. Only the owner may cancel, strictly before the event starts. A successful request returns the cancelled booking (200) and restores the original ticket quantity once. The booking remains visible in history. Another account, including an administrator, receives 403. Unknown bookings return 404. Already cancelled bookings and started events return 409. If seat restoration fails, both changes roll back and the API returns 500.

## Encore dashboard

Start the backend and frontend as described above. Open the Vite URL, choose **Create account**, and enter your email and a password of 12–256 characters. Registration signs you in automatically. A token in session storage keeps this tab signed in across reloads. Logging out clears it. Expired tokens and authenticated API responses with status 401 return you to login.

Search by name, venue, category, UTC date range and INR price range. Times on tickets use your local timezone. Search amounts are converted to minor units. Availability refreshes every 30 seconds after successful requests. Use Retry after an error. A new database has no events until an administrator creates some through the API.

Run these checks from frontend/ after installing both sets of dependencies. The browser check requires Chrome and the backend virtual environment. It runs temporary local servers, uses a separate SQLite file and captures screenshots in the system temporary directory.

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
node verify.mjs
```

### Browser previews

[Desktop login](screenshots/login-1440.png) · [Phone login](screenshots/login-390.png) · [Desktop dashboard](screenshots/events-1440.png) · [Phone dashboard](screenshots/events-390.png)

![Encore event search with synthetic events](screenshots/events-1440.png)

### Booking and cancellation

Select a whole ticket quantity on an event and review the displayed total before pressing **Book**. Availability and prices can change. The confirmation shows the server's actual total, and My Bookings keeps the original purchase price. If a network interruption makes the result unclear, check My Bookings before submitting again.

Open **My Bookings** to review confirmed and cancelled tickets. Select **Cancel** and accept the browser confirmation to return the entire booking before the start. The history refreshes immediately. Return to Events to see refreshed availability.

[Desktop history](screenshots/history-1440.png) · [Phone history](screenshots/history-390.png)

### Manage events

Sign in with the account created by the local administrator command. Choose **Admin** or open `#admin`. The SPA checks GET /api/auth/me for the current account role. GET /api/admin/events lists all events, including past events. The API checks the database role on every administrative request.

Use **New event** to set the initial seats, UTC start time and price in INR. The list displays times in your local timezone. **Edit** changes details while preserving inventory. **Add seats** increases the available count by a positive integer. **Delete** opens a confirmation form. Events with booking history cannot be removed. A failed request leaves the form open with the entered values and an inline error. A successful change reloads the list.

[Desktop admin](screenshots/admin-1440.png) · [Phone admin](screenshots/admin-390.png) · [Desktop editor](screenshots/edit-1440.png) · [Phone editor](screenshots/edit-390.png)

## Verification

See the [test report](TEST_REPORT.md) for the clean setup, coverage, limitations, synthetic screenshots and the Alice and Bob walkthrough. From frontend/ run `node demo.mjs` for the isolated restart scenario and `node verify.mjs` for desktop and mobile interaction checks.
