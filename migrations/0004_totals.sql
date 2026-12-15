-- Running totals. Counting every row each time something new is saved reads more the more there is.
ALTER TABLE users ADD COLUMN entries INTEGER NOT NULL DEFAULT 0;  -- rows in records
ALTER TABLE spaces ADD COLUMN entries INTEGER NOT NULL DEFAULT 0; -- rows in shared
UPDATE users SET entries = (SELECT count(*) FROM records WHERE user = users.id);
UPDATE spaces SET entries = (SELECT count(*) FROM shared WHERE space = spaces.id);
