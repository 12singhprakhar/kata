# Encore test report

**13 December 2026 · Asia/Kolkata · tested revision `99cac4c`**

A fresh Git archive passed 117 automated tests plus two browser scripts. The scripts are counted separately from pytest and Vitest. No existing application database was used.

| Final check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Backend pytest | 89 | 0 | 0 |
| Frontend Vitest and React Testing Library | 28 | 0 | 0 |
| Playwright scripts, demo.mjs and verify.mjs | 2 | 0 | 0 |
| Ruff and Oxlint | 2 | 0 | 0 |
| TypeScript and Vite production build | 1 | 0 | 0 |

## Coverage

| Scope | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- |
| Python | 338/355 (95.21%) | 49/56 (87.50%) | Not measured | Statement lines |
| React and TypeScript | 305/330 (92.42%) | 248/282 (87.94%) | 87/90 (96.66%) | 278/292 (95.20%) |

Coverage.py reported **94.16%** combined statement and branch coverage, including migrations and the administrator CLI. Vitest V8 covered application TS and TSX files. Tests, dependencies, CSS and browser scripts are outside the application metrics. Browser execution is separate from coverage. The V8 HTML report includes listing.ts and useStarted.ts even when its terminal table omits fully covered files.

## Environment and clean installation

Windows NT 10.0.26300.0, PowerShell, Python 3.14.6, SQLite 3.50.4, FastAPI 0.168.0, SQLAlchemy 2.1.10, Alembic 1.20.1, pytest 9.2.0, coverage.py 7.18.0 and Ruff 0.17.7. Node 24.15.0, npm 11.12.1, React 19.3.1, TypeScript 7.0.2, Vite 8.4.2, Vitest and V8 provider 5.1.2, Oxlint 1.97.0, Playwright Core 1.66.0 and installed headless Chrome 158.0.8127.108.

The archive contained tracked files only. A new virtual environment installed the pinned Python requirements. npm ci installed 117 packages from package-lock.json. pip check reported no broken requirements. The archive used no existing node_modules or virtual environment.

## Reproduction commands

Run from the repository root in PowerShell with Chrome installed. The tested HEAD was 99cac4c. The first block exports HEAD and runs checks inside that archive. The second block gives the successful backend rerun with a unique pytest working directory. On machines with restricted temp folders use the second block in place of the first backend coverage invocation. Each browser script starts its own local servers. The scripts write PNGs under the system temporary directory with the encore- prefix.

```powershell
$clean=Join-Path $env:TEMP ('encore-'+[guid]::NewGuid())
New-Item -ItemType Directory $clean | Out-Null
Write-Output $clean
git archive --format=zip -o "$clean/source.zip" HEAD
if($LASTEXITCODE){exit 1}
Set-Location $clean
python -m zipfile -e source.zip .
python -m venv backend/.venv
$py="backend/.venv/Scripts/python.exe"
& $py -m pip install -q -r backend/requirements.txt
if($LASTEXITCODE){exit 1}
npm.cmd --prefix frontend ci --no-fund --no-audit
if($LASTEXITCODE){exit 1}
& $py -m pip check
& $py -m ruff check backend
& $py -m coverage run --branch --source=backend --omit="*/test_*.py,*/.venv/*" -m pytest backend -q
& $py -m coverage report -m --precision=2
& $py -m coverage json -o coverage.json
Set-Location frontend
npm.cmd run coverage
npm.cmd run lint
npm.cmd run build
node demo.mjs
if($LASTEXITCODE){exit 1}
node verify.mjs
```

Return from frontend to the archive root before running the following commands.

```powershell
Set-Location ..
$py="backend/.venv/Scripts/python.exe"
$testTemp=Join-Path $PWD ('test-'+[guid]::NewGuid())
& $py -m coverage run --branch --source=backend --omit="*/test_*.py,*/.venv/*" -m pytest backend -q --basetemp=$testTemp --tb=short
if($LASTEXITCODE){exit 1}
& $py -m coverage report -m --precision=2
& $py -m coverage json -o coverage.json
& $py -c "import json;print(json.load(open('coverage.json'))['totals'])"
npm.cmd --prefix frontend ls --depth=0
```

## Assessment walkthrough

The standalone Playwright demo uses a new file-backed SQLite database and random credentials. It checks the migration revision, empty application tables, enabled foreign keys and foreign-key integrity. Alice uses Chrome for search, purchase and cancellation. Setup, Bob's actions, administrator writes and cross-account assertions use the HTTP API. The separate browser suite drives the administrator forms and member journey with keyboard checks.

| Check | Observed result |
| --- | --- |
| Access and duplicates | Alice's event creation returned 403. Admin created LIVE01 with three seats at INR 250. Duplicate creation and renaming another event to LIVE01 both returned 409. The other code stayed unchanged. |
| Filter and book | All seven filters returned only Twilight Concert. Alice bought two tickets for INR 500 and one seat remained. |
| Sell-out and privacy | Bob's two-ticket request returned 409 with one seat unchanged. Buying one sold it out and disabled Book. Bob saw only his own record and received 403 when cancelling Alice's. |
| Price snapshot | The administrator added five seats and changed the price to INR 300. Alice still saw INR 500 for the original two tickets. |
| Return inventory | Alice confirmed cancellation. Seven seats remained after both the first cancellation and a repeat attempt that returned 409. |
| Restart | The first server exited before another Uvicorn process opened the same file. After fresh login, Alice's cancelled INR 500 booking, Bob's confirmed booking and seven seats persisted. The administrator deleted the unused event (204). |
| Time boundaries | Injected-clock pytest cases allow cancellation one microsecond before start, reject it at and after start, and reject purchases at and after start. Vitest advances browser time across the start. |

## Screenshot evidence

All captures use synthetic data. The dashboard and booking previews show the same LIVE01 search before and after selecting two tickets. The browser suite also exercises an independent Midnight Jazz fixture.

| Screen | Desktop | Phone |
| --- | --- | --- |
| Login | [1440 px](screenshots/login-1440.png) | [390 px](screenshots/login-390.png) |
| Filtered dashboard | [1440 px](screenshots/filtered-1440.png) | [390 px](screenshots/filtered-390.png) |
| Booking total | [1440 px](screenshots/booking-1440.png) | [390 px](screenshots/booking-390.png) |
| My Bookings | [1440 px](screenshots/history-1440.png) | [390 px](screenshots/history-390.png) |
| Administrator inventory | [1440 px](screenshots/admin-1440.png) | [390 px](screenshots/admin-390.png) |
| Edit event | [1440 px](screenshots/edit-1440.png) | [390 px](screenshots/edit-390.png) |

## Failures, corrections and limitations

- Initial Ruff run reported 28 findings. Import ordering, fixture literals and FastAPI dependency annotations were corrected. Both linters passed on the clean archive.
- A new role-revocation test failed because a 403 left admin controls visible. The API already denied access. The client now removes admin controls after a 403 on inventory load or save. Regression tests also cover inventory retry and session expiry during edits.
- The first demo passed its assertions but failed Windows cleanup with EBUSY. Both harnesses now signal Uvicorn through stdin and wait for process exit. New runs released their databases successfully.
- The first archive attempt ran under a different Windows identity and Git refused ownership. Exporting under the repository owner resolved it without changing Git trust settings. The first clean pytest invocation had 89 fixture setup errors from a denied shared temp directory. The isolated rerun passed all tests. It reported a pytest cache write warning and a Starlette test-client deprecation warning for HTTPX. Neither affected assertions.
- Remaining coverage gaps include CLI validation and entry points, migration downgrade, extreme datetime and authentication paths, rare UI errors and React bootstrap. No downgrade was run. The suite checks selected concurrent operations, not sustained load.
- Browser checks used 390 × 844 and 1440 × 960 CSS-pixel viewports in desktop Chrome with Asia/Kolkata time. Screenshots are full-page where needed. Physical devices, other browser engines, deployed infrastructure and a full accessibility audit were outside this run. Tests used Vite's local proxy. The production bundle was compiled separately.
