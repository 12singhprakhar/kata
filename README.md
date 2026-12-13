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
