# Incubyte assessment audit

13 December 2026 · assessed through `c4b707c` · [README](README.md) · [Test report](TEST_REPORT.md)

**Submission incomplete.** All 11 required routes and corresponding screens are implemented. The author's reflection, complete chat evidence and submission link remain open. This review compares the four-page assessment with the code, test artifacts and local Git history. The report covers revision `99cac4c`. Only documentation and images changed between that revision and the audit baseline.

## Requirements and evidence

The backend checks below refer to [auth tests](backend/test_auth.py), [event and booking tests](backend/test_events.py) and [persistence tests](backend/test_main.py). UI evidence comes from [React tests](frontend/src/App.test.tsx), [Chrome checks](frontend/verify.mjs) and the [multi-user walkthrough](frontend/demo.mjs).

| Assessment item | Evidence and finding |
| --- | --- |
| Allowed backend and persistent database | [FastAPI](backend/main.py), [SQLite](backend/database.py) and [Alembic](backend/migrations/versions/001_events.py). The demo verifies a fresh schema, foreign keys and persisted history after a new Uvicorn process opens the same file. |
| Register and log in | [Auth](backend/auth.py) implements POST /api/auth/register and POST /api/auth/login. Tests cover password storage, normalized duplicates, role injection, invalid login and missing, altered and expired JWTs. |
| Admin event creation and editing | [Events](backend/events.py) implements POST /api/events and PUT /api/events/{id}. Tests check every required field, unique ID and code, duplicate rejection without changes, unchanged codes, unknown IDs, valid dates, nonnegative inventory and prices. |
| Admin deletion | DELETE /api/events/{id} succeeds for unused events. Confirmed and cancelled history blocks deletion. Tests check both statuses and unchanged records. |
| Protected upcoming list and search | GET /api/events and GET /api/events/search. Tests cover each filter, combinations, inclusive limits, invalid ranges, sorting, no matches, sold-out events and exclusion at start. |
| Ticket count, eligibility and price | [Bookings](backend/bookings.py) implements POST /api/events/{id}/book. Tests reject missing, zero, negative, fractional, string, boolean and excessive counts, extra pricing fields and started events. They assert unchanged stock and history. |
| Booking record and atomicity | Tests check owner, event, quantity, unit price, original total, UTC booking time and confirmed status. Forced insert failure rolls back inventory. Two independent connections competing for the last seat produce one winner. |
| Seat addition | POST /api/events/{id}/add-seats requires admin rights. Tests verify invalid input, atomic increments, reopening, overflow and overlap with booking. |
| History and cancellation | GET /api/bookings/me and POST /api/bookings/{id}/cancel enforce ownership. Tests cover admin and other-user denial, missing IDs, price changes, retained cancelled records, before/at/after start, double cancellation, concurrent attempts and rollback. |
| React, HTML5, CSS3 and Tailwind SPA | [App](frontend/src/App.tsx), [styles](frontend/src/index.css) and [Vite](frontend/vite.config.ts) implement registration, login, logout, session expiry and protected navigation. |
| Dashboard, filters and Book | [Dashboard](frontend/src/Dashboard.tsx) and [filters](frontend/src/Filters.tsx) display all upcoming events, allow quantity selection and disable sold-out and started bookings. Fake timers exercise an open page crossing the start. |
| My Bookings and Cancel | [History](frontend/src/History.tsx) displays original totals and status. Tests cover eligibility, confirmation, stale responses, failure and refreshed availability. |
| Admin UI and authorization | [Admin](frontend/src/Admin.tsx) and [editor](frontend/src/Editor.tsx) support all four operations and retain form values on errors. The API guards every admin route. Tests cover ordinary users, direct links and revoked access. |
| Responsive design and usability | Screenshots and Chrome checks at 390 and 1440 px include focus, keyboard use and control sizing. Physical devices, other engines and comprehensive accessibility evaluation remain unverified. |
| Clean code and SOLID | Separate request validation, role dependencies, transaction helpers, shared HTTP client and screen components. Ruff, Oxlint and the production build passed. Maintainability and visual quality require reviewer judgment. |
| Coverage and results | The tracked report records 89 backend and 28 frontend passes, two browser scripts, coverage, failures, reruns and limitations. The browser suite is separate from the coverage figures. |
| README and screenshots | Setup, migrations, API examples, design choices and embedded images are in the README. Fourteen PNGs are tracked. The required AI heading and contribution details are present. Personal reflection is pending. |

## Git and TDD evidence

- The local history through the baseline has one root, `2cde492`, dated 13 December 2026 at 11:13:25 IST. The local PDF was created at 10:57:37 IST that day. This supports the sequence. The exact time of assessment receipt cannot be independently established from filesystem metadata.
- All 94 baseline commits include an OpenAI Codex contribution description and the co-author trailer with two blank lines before it. The audit checked full messages, not only subjects. No additional AI tool is established by the available commit records.
- Inspection found 36 RED commits, each immediately followed by GREEN, eight REFACTOR commits and 14 other commits. Of the RED commits, 22 touched backend test files only, one also pinned dependencies, nine changed React tests and four changed browser scripts. The history shows grouped scenarios. A separate RED commit for every assertion is not established.
- The audit replayed the following pairs from isolated Git archives with the current backend virtual environment. The remaining pairs were inspected by history and changed paths. Labels alone cannot establish the precise order of uncommitted work or prove every failure occurred for the intended reason.

| Scenario | RED replay | GREEN replay |
| --- | --- | --- |
| Persistence | `8c6e250` failed once because main was absent | `4a9fb2e` passed 1 |
| Booking and seat contention | `8bf36b8` failed 16 and passed 49 | `0667485` passed 65 |
| Cancellation | `12a6b90` failed 5 and passed 82 | `56a37fc` passed 87 |

The history begins with setup and the Vite starter. The walkthrough and repository support a fresh implementation. Neither a local audit nor commit timestamps can certify originality or exclude external copying. The author should be ready to explain the implementation, AI usage, review choices and mistakes in the interview.

## Outstanding submission evidence

1. **Personal reflection.** The author needs to describe workflow impact, mistakes and personal review. Codex's checks cannot substitute for a statement about what the author personally did.
2. **Chat history.** The read-only inventory compared session metadata for the project and parent workspace in the local Codex active and archived session directories with [prompts](prompts/). Two JSONL names matched, with no unmatched local copies. One snapshot was byte-identical to its source at inspection. Its metadata identifies a secondary agent session. The main conversation snapshot was an exact prefix of the growing source and is incomplete. Other tools, profiles, deleted logs and sessions launched elsewhere cannot be ruled out. No transcript was rewritten or staged during this review.
3. **Archive gap.** Only `.gitkeep` is tracked in prompts/. The two local snapshots are ignored and would be absent from a Git bundle or repository checkout. No public conversation links are tracked. Include every assessment session in its original saved format or provide permitted public share links. If a tool cannot export or store history, the assessment allows a complete named copy. The PDF permits redaction of credentials, personal information and local paths only. Check privacy before sharing. The local pre-commit hook writes snapshots and does not stage them.
4. **Delivery.** No Git remote or submission bundle was found in the project. The assessment accepts a public GitHub link or a verified full-history bundle. Only committed files travel in either form. The PDF contains an upload placeholder. Nothing was pushed or uploaded. Deployment is optional and no live link was found.
