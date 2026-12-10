# Architecture

The React application uses React Router and stores goals, entries, layout and preferences through a REST API. Pages serves static assets and forwards only `/api/*` to the private Worker through a service binding. The browser demo is a Vite development-only branch.

The Worker validates the Pages proxy credential, origin on writes, and a hashed session token before accessing private data. It verifies a single owner password against a salted PBKDF2-SHA256 hash stored as a Worker secret. D1 rate limits password checks per source IP and across the entire preview. A successful unlock issues a 45-day Secure, HttpOnly, SameSite=Strict cookie. Rotating the password hash invalidates all remembered devices. Signing out revokes only that device's session.

D1 supplies the current board. The client updates from the server's response after writes and reloads from D1 on a new session, refresh or reconnection. Concurrent edits to the same goal use last-writer-wins. The stable entry ID prevents duplicate rows on retry. Changing methods preserves previously recorded entries and excludes entries of incompatible methods from the calculation.

Private R2 objects are fetched through the authenticated Worker. A daily cleanup retires unused attachment records older than 24 hours, removes their objects, and then removes metadata. The SQL writes that attach a file check its retirement state in the same statement. The cleanup also expires old sessions and rate counters.

Workers AI accepts an explicit prompt or a compact goal snapshot only after the owner opts in. It returns a bounded list of suggestions. Goal creation continues through the normal form for review. The REST API caps requests at five AI actions per UTC day per owner. The deployed Worker plan also governs the account's AI limit.

The service worker caches the public app shell and bundled static files. Private requests go directly to the network. The UI disables the board while offline.

## REST routes

| Method and path | Purpose |
| --- | --- |
| `POST /api/login` | Verify the owner password and issue the device session |
| `POST /api/logout` | Delete the current session |
| `GET /api/board` | Read the board, preferences and available integrations |
| `GET /api/goals/:id` | Read the goal and its history |
| `PUT /api/goals/:id`, `DELETE /api/goals/:id` | Save or delete a goal with a stable UUID; include its parent ID to create a sub-goal |
| `GET /api/goals/:id/entries` | Read the goal's progress history |
| `PUT /api/goals/:id/entries/:entryId`, `DELETE /api/goals/:id/entries/:entryId` | Save or delete a progress entry |
| `PUT /api/order`, `PUT /api/preferences` | Save root card order or account preferences |
| `PUT /api/goals/:id/tracking/:record`, `DELETE /api/goals/:id/tracking/:record` | Save or remove a typed record belonging to the current owner and goal |
| `POST /api/timer` | Start, pause, resume or stop the single owner timer |
| `POST /api/goal-import` | Import active goals and first-level sub-goals into the signed-in owner's board |
| `POST /api/files`, `GET /api/files/:id` | Upload an image or PDF as a raw request body, or read a private object |
| `POST /api/ai` | Request goal title suggestions or next steps |

Errors use a JSON object with an `error` code and a corresponding HTTP status. Goal, progress, order and preference mutations return the refreshed board. Uploads return the ID used to associate a file with a goal or entry.

Advanced trackers are configured inside the goal editor. Two-stage records count once by ID, with delivery requiring an agreement date. Annual goals count agreements and deliveries within their selected period. Weekly counts use Riyadh calendar dates and the owner's week-start preference. Historical completed item groups need no fabricated date. Build stage weights default to equal and may be changed in the editor. Annual hourly profit divides total applicable profit by total applicable time. A completed order without a recorded duration is omitted from average execution time.

A timer stores its start time, last resume time, accumulated milliseconds and revision. The frontend derives elapsed time locally. D1 enforces one active timer per owner and writes the stop session and removes the timer in a single batch. Reopening a board reads the same timer. Manual sessions use the recorded date and duration. Files are available through the existing private bindings when storage is configured.
