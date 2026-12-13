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

PUT /api/events/{id} replaces all event details (200). Send every field above except available_seats. Including inventory or an ID in the body returns 422. The update never writes the seat count, so older forms cannot undo bookings. After creation, inventory changes are reserved for booking, cancellation and seat addition. Those endpoints belong to later steps.

DELETE /api/events/{id} removes unused events (204). Any booking history, including cancellations, blocks deletion (409). Both PUT and DELETE return 404 for unknown positive IDs.
