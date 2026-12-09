# Database

Apply versioned SQL in `migrations/` to an empty D1 database for each environment. The application does not seed demo data into D1.

| Table | Purpose |
| --- | --- |
| `users` | Google subject, verified email and display name |
| `sessions` | SHA-256 token digest, owner and expiration |
| `goals` | Owner, parent, order, timestamps and validated goal fields |
| `progress_entries` | Goal, owner, validated record fields, timestamps and minor-unit amounts |
| `attachments` | Owner, private object ID, MIME type, size and retirement state |
| `user_preferences` | Language, appearance and AI opt-in |
| `rate_limits` | Bounded counters for writes, OAuth initiation, uploads and AI |

Goals and entries use composite ownership keys and cascading foreign keys. A goal may have one level of children. The Worker validates that relationship on writes. Monetary progress and contract value are persisted as integer halalas. Financial targets and starting balances accept at most two decimal places, and the shared calculation converts starting balances to halalas before adding progress.
