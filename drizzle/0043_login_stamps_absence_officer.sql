-- Sign-in time stamps: allow the absence officer role. Rows already stored are kept exactly as they are.
--
-- Migration 0033 limited khotwa_login_stamps.role to six values, and absence officers (added later, migration 0040) were not one of
-- them, so their sign-ins were refused by the table and, because a stamp must never stop a sign-in, silently not recorded.
-- SQLite cannot change a CHECK in place, so the table is rebuilt: the old one is renamed aside, the table is created again with the
-- wider list, every row is copied by column name, and the old one is dropped. Nothing about a person's position, address or device is added.
ALTER TABLE khotwa_login_stamps RENAME TO khotwa_login_stamps_before_0043;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_login_stamps_time_idx;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_login_stamps_account_idx;
--> statement-breakpoint
CREATE TABLE khotwa_login_stamps (
 id TEXT PRIMARY KEY NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('main_admin','manager','deputy','absence_officer','parent','fushati_admin','fushati_agent')),
 account_key TEXT NOT NULL,
 school_id TEXT NOT NULL DEFAULT '',
 signed_in_at TEXT NOT NULL,
 day_key TEXT NOT NULL,
 channel TEXT NOT NULL DEFAULT 'web' CHECK(channel IN ('web','android','ios')),
 app_version TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
INSERT INTO khotwa_login_stamps(id,role,account_key,school_id,signed_in_at,day_key,channel,app_version) SELECT id,role,account_key,school_id,signed_in_at,day_key,channel,app_version FROM khotwa_login_stamps_before_0043;
--> statement-breakpoint
DROP TABLE khotwa_login_stamps_before_0043;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_login_stamps_time_idx ON khotwa_login_stamps(signed_in_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_login_stamps_account_idx ON khotwa_login_stamps(account_key,signed_in_at);
