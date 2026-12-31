-- One rider. Everything else belongs to an account and goes away with it.
CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) <= 254),
  password text NOT NULL, -- a scrypt hash, see accounts.ts
  version bigint NOT NULL DEFAULT 0, -- the highest version in items
  created_at timestamptz NOT NULL DEFAULT now()
);

-- A phone or computer that is signed in. It has a key of its own, so that it can
-- be signed out without the others.
CREATE TABLE devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  platform text NOT NULL CHECK (platform IN ('android', 'desktop')),
  key_hash bytea NOT NULL UNIQUE, -- SHA-256 of the key
  created_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX devices_account ON devices (account_id);

-- All that syncs, in small pieces, so that two devices can change different
-- things at the same time. shared/account.ts has the kinds and their values.
CREATE TABLE items (
  account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind ~ '^[a-z]{1,20}$'),
  id text NOT NULL CHECK (length(id) BETWEEN 1 AND 200),
  value jsonb, -- NULL once it is deleted, which the other devices need to know
  version bigint NOT NULL, -- counts up within the account with every change
  edited_at timestamptz NOT NULL, -- when the rider changed it, not when it arrived
  PRIMARY KEY (account_id, kind, id),
  -- "What is new since version 120?"
  UNIQUE (account_id, version)
);

-- The seconds of a ride, apart from its summary in items. A device loads them
-- one ride at a time.
CREATE TABLE recordings (
  account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  ride_id text NOT NULL CHECK (length(ride_id) BETWEEN 1 AND 100),
  data bytea NOT NULL, -- JSON in gzip
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, ride_id)
);
-- It is compressed already.
ALTER TABLE recordings ALTER COLUMN data SET STORAGE EXTERNAL;
