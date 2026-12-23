-- When to wake a device for a reminder. Only times: what they are about never leaves the device.
ALTER TABLE push ADD COLUMN next INTEGER; -- the soonest one
ALTER TABLE push ADD COLUMN wakes TEXT;   -- the ones after it, as a JSON list
CREATE INDEX push_next ON push(next) WHERE next IS NOT NULL;
