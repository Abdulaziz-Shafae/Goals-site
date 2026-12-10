CREATE TABLE tracking_records (
  owner TEXT NOT NULL, goal_id TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL,
  parent TEXT, attachment TEXT, data TEXT NOT NULL CHECK(json_valid(data)),
  PRIMARY KEY (owner, goal_id, id),
  FOREIGN KEY (owner, goal_id) REFERENCES goals(owner, id) ON DELETE CASCADE,
  FOREIGN KEY (owner, goal_id, parent) REFERENCES tracking_records(owner, goal_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner, attachment) REFERENCES attachments(owner, id)
);
CREATE INDEX tracking_parent ON tracking_records(owner, goal_id, parent);
CREATE INDEX tracking_attachment ON tracking_records(owner, attachment);
CREATE TABLE active_timers (
  owner TEXT PRIMARY KEY, goal_id TEXT NOT NULL, order_id TEXT NOT NULL, id TEXT NOT NULL,
  started INTEGER NOT NULL, running INTEGER, elapsed INTEGER NOT NULL, revision INTEGER NOT NULL,
  FOREIGN KEY (owner, goal_id, order_id) REFERENCES tracking_records(owner, goal_id, id) ON DELETE CASCADE
);
