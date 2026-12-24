-- New people ask first, and whoever runs the server decides. Everyone who has an account already is in.
ALTER TABLE users ADD COLUMN access INTEGER NOT NULL DEFAULT 1; -- 0 waiting, 1 in, 2 not let in
ALTER TABLE users ADD COLUMN who TEXT;  -- the Google address, encrypted, only while waiting
ALTER TABLE push ADD COLUMN why TEXT;   -- what the next notification is about: ask, yes or no
