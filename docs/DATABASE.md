# Database

Apply versioned SQL in `migrations/` to an empty D1 database for each environment. The application does not seed demo data into D1.

| Table | Purpose |
| --- | --- |
| `users` | Internal owner ID used by existing data and attachment keys |
| `sessions` | SHA-256 digest bound to the current password verifier, owner and expiration |
| `goals` | Owner, parent, order, timestamps and validated goal fields |
| `progress_entries` | Goal, owner, validated record fields, timestamps and minor-unit amounts |
| `attachments` | Owner, private object ID, MIME type, size and retirement state |
| `user_preferences` | Language, appearance and AI opt-in |
| `rate_limits` | Bounded counters for password checks, writes, uploads and AI |
| `tracking_records` | Per-goal orders, activities, pieces, stages, expenses and sessions |
| `active_timers` | One persisted timer per owner, with revision checks |

Migration `0002_owner_password.sql` removes legacy identity fields and expires previous login sessions. It preserves owner IDs, goals, progress histories, preferences and attachment keys. If migrating a database with more than one owner ID, resolve ownership before signing in. The Worker refuses to choose between multiple owners.

Migration `0003_goal_tracking.sql` adds the two tracking tables and leaves existing rows and sessions intact. Tracker configuration lives in the goal JSON. Records use per-goal keys, service-side ownership validation, and cascading foreign keys for expenses and sessions. A numbered control's identifier combines group, subgroup and item number. A configured historical group contributes complete progress without dated piece entries.

Before applying structural changes in a deployed environment, capture a D1 Time Travel bookmark. The import endpoint accepts at most 30 active goals at once, matches existing owner goals by ID or equivalent title within the same parent, and preserves matched goals and their records. Use a private payload with stable UUIDs. Never place owner goal payloads in Git.

Goals and entries use composite ownership keys and cascading foreign keys. A goal may have one level of children. The Worker validates that relationship on writes. Monetary progress and contract value are persisted as integer halalas. Financial targets and starting balances accept at most two decimal places, and the shared calculation converts starting balances to halalas before adding progress.
