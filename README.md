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
