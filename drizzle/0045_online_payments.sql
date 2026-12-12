-- Online top-ups of a student's cafeteria wallet (docs/ONLINE-TOPUP.md).
--
--   fushati_online_payments   one row per attempt to pay online. The row is made BEFORE the parent is sent to the payment page (so its id is in the
--                             return and webhook addresses) and is settled only after the website has asked the payment provider itself whether the
--                             invoice is paid and for how much. Crediting the wallet is one ledger row of type 'transfer' whose reference is this row's
--                             id, so the ledger's UNIQUE(entry_type, reference_id) makes a second credit impossible however many times the provider calls.
--                             status: created (waiting) | paid (credited) | failed (not paid / expired) | review (money may have moved, a person
--                             must look: amount differs, the account was switched off, or the provider refunded after the credit) | refunded.
CREATE TABLE IF NOT EXISTS fushati_online_payments (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  cafeteria_id TEXT NOT NULL,
  school_id TEXT NOT NULL,
  parent_phone TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 100000000),
  currency TEXT NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
  provider TEXT NOT NULL DEFAULT 'moyasar' CHECK (provider IN ('moyasar')),
  provider_ref TEXT NOT NULL DEFAULT '',
  checkout_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed', 'review', 'refunded')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  paid_at TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS fushati_online_payments_ref_idx ON fushati_online_payments (provider, provider_ref) WHERE provider_ref <> '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS fushati_online_payments_parent_idx ON fushati_online_payments (parent_phone, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS fushati_online_payments_account_idx ON fushati_online_payments (account_id, status, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS fushati_online_payments_cafeteria_idx ON fushati_online_payments (cafeteria_id, created_at);
