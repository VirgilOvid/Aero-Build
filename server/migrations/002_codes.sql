-- A code that Aero emailed, for a new account or a new password. Who has it can read
-- that address.
CREATE TABLE codes (
  email text PRIMARY KEY,
  code_hash bytea NOT NULL, -- SHA-256
  tries integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL
);
