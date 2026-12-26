-- The rider's login to another service, such as the API key of Intervals.icu. It opens
-- more than Aero, so it isn't in items: only the server can read it, with LOGIN_SECRET.
CREATE TABLE logins (
  account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  service text NOT NULL CHECK (service ~ '^[a-z]{1,20}$'),
  sealed bytea, -- encrypted, see logins.ts. NULL once it is disconnected
  version bigint NOT NULL, -- counts up with every change
  edited_at timestamptz NOT NULL, -- when the rider changed it, not when it arrived
  PRIMARY KEY (account_id, service)
);
