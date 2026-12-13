-- New keys when someone leaves or a device is lost. Everything named box or pub is encrypted on the device.
ALTER TABLE links ADD COLUMN pa TEXT;    -- public key of a, locked with the connection's key
ALTER TABLE links ADD COLUMN pb TEXT;    -- and of b
ALTER TABLE spaces ADD COLUMN epoch INTEGER NOT NULL DEFAULT 0;   -- how often the key has changed
ALTER TABLE spaces ADD COLUMN holders INTEGER NOT NULL DEFAULT 0; -- how many were given the current key
ALTER TABLE spaces ADD COLUMN mark TEXT; -- which request changed it last
ALTER TABLE members ADD COLUMN via TEXT; -- who locked the box
ALTER TABLE members ADD COLUMN pub TEXT; -- this member's public key, locked with the space's first key
ALTER TABLE members ADD COLUMN nbox TEXT; -- the newer keys
ALTER TABLE members ADD COLUMN nvia TEXT;
UPDATE spaces SET holders = (SELECT count(*) FROM members WHERE space = spaces.id);
