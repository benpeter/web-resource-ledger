-- When a cancelled paid plan ends, and the most an account wants to pay a month.
--
-- plan_ends_at (phase 0364): ISO 8601, from Stripe's cancel_at. NULL without a planned end.
-- monthly_limit_cents (phase 0365): euro cents, set by the account. NULL without a limit.
ALTER TABLE tenants ADD COLUMN plan_ends_at TEXT;
ALTER TABLE tenants ADD COLUMN monthly_limit_cents INTEGER CHECK (monthly_limit_cents >= 0);
