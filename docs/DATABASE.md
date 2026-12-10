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

Migration `0002_owner_password.sql` removes legacy identity fields and expires previous login sessions. It preserves owner IDs, goals, progress histories, preferences and attachment keys. If migrating a database with more than one owner ID, resolve ownership before signing in. The Worker refuses to choose between multiple owners.

Goals and entries use composite ownership keys and cascading foreign keys. A goal may have one level of children. The Worker validates that relationship on writes. Monetary progress and contract value are persisted as integer halalas. Financial targets and starting balances accept at most two decimal places, and the shared calculation converts starting balances to halalas before adding progress.
