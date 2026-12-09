PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires);

CREATE TABLE goals (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  parent TEXT,
  sort_order INTEGER NOT NULL,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fields TEXT NOT NULL CHECK(json_valid(fields)),
  PRIMARY KEY(owner, id),
  FOREIGN KEY(owner, parent) REFERENCES goals(owner, id) ON DELETE CASCADE,
  CHECK(id <> parent)
);
CREATE INDEX goals_parent ON goals(owner, parent, sort_order);

CREATE TABLE progress_entries (
  owner TEXT NOT NULL,
  goal_id TEXT NOT NULL,
  id TEXT NOT NULL,
  amount_minor INTEGER,
  value_minor INTEGER,
  fields TEXT NOT NULL CHECK(json_valid(fields)),
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(owner, goal_id, id),
  FOREIGN KEY(owner, goal_id) REFERENCES goals(owner, id) ON DELETE CASCADE
);

CREATE TABLE user_preferences (
  owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  fields TEXT NOT NULL CHECK(json_valid(fields))
);

CREATE TABLE attachments (
  owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size BETWEEN 1 AND 5242880),
  created INTEGER NOT NULL,
  retiring INTEGER NOT NULL DEFAULT 0 CHECK(retiring IN (0,1)),
  PRIMARY KEY(owner, id)
);
CREATE INDEX attachments_cleanup ON attachments(retiring, created);
CREATE INDEX goals_cover ON goals(owner, json_extract(fields,'$.cover'));
CREATE INDEX entries_attachment ON progress_entries(owner, json_extract(fields,'$.attachment'));

CREATE TABLE rate_limits (
  subject TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY(subject, bucket)
);
