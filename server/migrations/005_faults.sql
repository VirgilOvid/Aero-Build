-- Errors in the apps and the server, each once with how often it came. Nothing in here says
-- whose device it was.
CREATE TABLE faults (
  id bytea PRIMARY KEY, -- SHA-256 of the version, the app, the kind, the text and the place
  version text NOT NULL,
  app text NOT NULL,
  system text NOT NULL, -- of the last one
  kind text NOT NULL,
  text text NOT NULL,
  place text[] NOT NULL, -- the functions that were running, the last one first
  times integer NOT NULL DEFAULT 1,
  first_at timestamptz NOT NULL,
  last_at timestamptz NOT NULL,
  told boolean NOT NULL DEFAULT false -- by email, see faults.ts
);
