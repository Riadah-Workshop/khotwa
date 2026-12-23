-- School bus: drivers and escorts sign in with their national ID or residence number (lib/bus-staff.ts, docs/SCHOOL-BUS.md).
--
-- A driver or an escort has no e-mail address. The school (Student Affairs), the transport manager or the system administrator makes the account
-- with the person's national ID (starts with 1) or residence number (starts with 2) and a password that they choose or that the system makes once;
-- the person signs in with that number and that password. The number is kept here, next to the account's kind, as «iqama:<10 digits>» (the form
-- the cafeteria staff's national ID has, lib/fushati/identifiers.ts). It is empty for the accounts that sign in with an e-mail address (the
-- transport manager, and every account made before this migration), so nothing that exists changes.
--
-- One number belongs to one account: the sign-in looks the account up by the number alone, so the same number cannot be used in two schools.
ALTER TABLE khotwa_bus_accounts ADD COLUMN login_identifier TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS khotwa_bus_accounts_login_idx ON khotwa_bus_accounts (login_identifier) WHERE login_identifier <> '';
