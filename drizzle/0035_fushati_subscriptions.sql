-- The cafeteria administrator's subscription (lib/fushati/subscription.ts).
--
-- Only the cafeteria administrator pays; everyone else stays free. He pays the system owner by bank transfer and sends the
-- screenshot, exactly like a parent's top-up, and the system administrator approves or rejects it. Approval extends the
-- subscription. Nothing here blocks any feature: past the end date there is a grace period, then only a warning.
--
--   fushati_subscription_settings   one row (id 1): whether subscriptions are on at all (off until the system administrator
--                                   turns them on), the monthly and yearly price, the grace days, how many days before the
--                                   end the reminder starts, and the bank account the payments go to
--   fushati_subscriptions           one row per cafeteria administrator: the last covered day (YYYY-MM-DD, Saudi time;
--                                   blank = never covered) and whether he is exempt from paying
--   fushati_subscription_payments   each transfer he sent, with its receipt and the system administrator's decision
--
-- No foreign key to fushati_users on purpose: deleting an administrator account must keep working exactly as before, and
-- his payment records are money records that must survive it.
CREATE TABLE IF NOT EXISTS fushati_subscription_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  monthly_price_minor INTEGER NOT NULL DEFAULT 0 CHECK (monthly_price_minor >= 0 AND monthly_price_minor <= 100000000),
  yearly_price_minor INTEGER NOT NULL DEFAULT 0 CHECK (yearly_price_minor >= 0 AND yearly_price_minor <= 100000000),
  grace_days INTEGER NOT NULL DEFAULT 7 CHECK (grace_days >= 0 AND grace_days <= 365),
  reminder_days INTEGER NOT NULL DEFAULT 14 CHECK (reminder_days >= 0 AND reminder_days <= 365),
  bank_name TEXT NOT NULL DEFAULT '',
  iban TEXT NOT NULL DEFAULT '',
  beneficiary TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
INSERT OR IGNORE INTO fushati_subscription_settings (id) VALUES (1);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS fushati_subscriptions (
  user_id TEXT PRIMARY KEY NOT NULL,
  paid_until TEXT NOT NULL DEFAULT '' CHECK (paid_until = '' OR paid_until GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  exempt INTEGER NOT NULL DEFAULT 0 CHECK (exempt IN (0, 1)),
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS fushati_subscription_payments (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('monthly', 'yearly')),
  quantity INTEGER NOT NULL CHECK (quantity >= 1 AND quantity <= 12),
  price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 100000000),
  bank_reference TEXT NOT NULL,
  destination_iban TEXT NOT NULL,
  receipt_key TEXT NOT NULL,
  receipt_mime TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT NOT NULL DEFAULT '',
  period_start TEXT NOT NULL DEFAULT '',
  period_end TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (destination_iban, bank_reference)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS fushati_subscription_payments_user_idx ON fushati_subscription_payments (user_id, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS fushati_subscription_payments_status_idx ON fushati_subscription_payments (status, created_at);
