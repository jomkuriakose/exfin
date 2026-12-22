-- Sign-in history, for the person whose account it is. One row per sign-in, with the same id as its session.
CREATE TABLE logins (
  id TEXT PRIMARY KEY,
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT,                   -- encrypted on the device
  at INTEGER NOT NULL,
  joined INTEGER NOT NULL DEFAULT 0, -- has shown it holds the account key
  ended INTEGER,
  how TEXT                     -- what ended it: out, removed, key or again
);
CREATE INDEX logins_user ON logins(user, at);
INSERT INTO logins (id, user, name, at, joined) SELECT id, user, name, created, joined FROM sessions;
-- What whoever runs the server has set: closed (a message) and full (no new accounts).
CREATE TABLE state (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
ALTER TABLE users ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0;
