-- Devices that want a notification when a friend changes a shared bill. Gone as soon as the device is signed out.
CREATE TABLE push (
  session TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hash TEXT NOT NULL,          -- keyed hash of the address, to recognise it
  box TEXT NOT NULL,           -- the address to send to, encrypted with the server's own secret
  told INTEGER NOT NULL DEFAULT 0 -- has had one since ExFin was last open there
) WITHOUT ROWID;
CREATE INDEX push_user ON push(user);
CREATE INDEX push_hash ON push(hash);
