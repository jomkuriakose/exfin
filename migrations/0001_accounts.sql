-- Everything the server keeps. v, lock and name are encrypted on the device; the server has no key to them.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google TEXT NOT NULL UNIQUE, -- keyed hash of Google's permanent ID
  lock TEXT,                   -- the account key, locked with the recovery words
  proof TEXT,                  -- hash of a value only the account key can produce
  rev INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  hash TEXT NOT NULL UNIQUE,   -- hash of the cookie
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined INTEGER NOT NULL DEFAULT 0, -- has shown it holds the account key
  name TEXT,
  created INTEGER NOT NULL,
  seen INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user);
CREATE TABLE records (
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  k TEXT NOT NULL,
  r INTEGER NOT NULL,          -- the change that wrote it
  base INTEGER NOT NULL,       -- the change it was based on
  v TEXT NOT NULL,
  PRIMARY KEY (user, k)
) WITHOUT ROWID;
CREATE INDEX records_changes ON records(user, r, k);
CREATE TABLE files (
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  k TEXT NOT NULL,
  part INTEGER NOT NULL,
  parts INTEGER NOT NULL,
  size INTEGER NOT NULL,
  v TEXT NOT NULL,
  PRIMARY KEY (user, k, part)
) WITHOUT ROWID;
CREATE INDEX files_size ON files(user, size);
