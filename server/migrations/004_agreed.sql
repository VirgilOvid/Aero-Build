-- When the rider agreed to the terms and the privacy policy (pages/). NULL in an account from
-- an app that didn't ask yet.
ALTER TABLE accounts ADD COLUMN agreed_at timestamptz;
