-- Bills shared with friends. box and v are encrypted on the device; the server has no key to them.
ALTER TABLE sessions ADD COLUMN email TEXT; -- keyed hash of the address Google confirmed
CREATE TABLE invites (
  id TEXT PRIMARY KEY,         -- made from the link's secret, which never reaches the server
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,         -- keyed hash: only this person can accept
  box TEXT NOT NULL,
  until INTEGER NOT NULL
);
CREATE INDEX invites_user ON invites(user);
CREATE TABLE links (           -- two people who agreed to share bills
  id TEXT PRIMARY KEY,
  a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hello TEXT NOT NULL
);
CREATE INDEX links_a ON links(a);
CREATE INDEX links_b ON links(b);
CREATE TABLE spaces (
  id TEXT PRIMARY KEY,
  grp INTEGER NOT NULL,        -- belongs to a group
  rev INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE members (
  space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  link TEXT,                   -- the connection whose key locks the box
  box TEXT NOT NULL,           -- the space's key
  PRIMARY KEY (space, user)
) WITHOUT ROWID;
CREATE INDEX members_user ON members(user);
CREATE TABLE shared (
  space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  k TEXT NOT NULL,
  r INTEGER NOT NULL,
  base INTEGER NOT NULL,
  by TEXT NOT NULL,            -- who sent it, so a member cannot pose as another
  v TEXT NOT NULL,
  PRIMARY KEY (space, k)
) WITHOUT ROWID;
CREATE INDEX shared_changes ON shared(space, r, k);
