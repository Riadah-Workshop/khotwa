-- Sign-in time stamps: allow the bus staff role (drivers, escorts and the transport office). Rows already stored are kept exactly as they are.
--
-- Same rebuild as migration 0043: SQLite cannot change a CHECK in place, so the old table is renamed aside, the table is created again with the
-- wider list of roles, every row is copied by column name and the old one is dropped. Without this a bus staff sign-in would be refused by the
-- table and, because a stamp must never stop a sign-in, silently not recorded.
ALTER TABLE khotwa_login_stamps RENAME TO khotwa_login_stamps_before_0054;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_login_stamps_time_idx;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_login_stamps_account_idx;
--> statement-breakpoint
CREATE TABLE khotwa_login_stamps (
 id TEXT PRIMARY KEY NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('main_admin','manager','deputy','absence_officer','bus_staff','parent','fushati_admin','fushati_agent')),
 account_key TEXT NOT NULL,
 school_id TEXT NOT NULL DEFAULT '',
 signed_in_at TEXT NOT NULL,
 day_key TEXT NOT NULL,
 channel TEXT NOT NULL DEFAULT 'web' CHECK(channel IN ('web','android','ios')),
 app_version TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
INSERT INTO khotwa_login_stamps(id,role,account_key,school_id,signed_in_at,day_key,channel,app_version) SELECT id,role,account_key,school_id,signed_in_at,day_key,channel,app_version FROM khotwa_login_stamps_before_0054;
--> statement-breakpoint
DROP TABLE khotwa_login_stamps_before_0054;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_login_stamps_time_idx ON khotwa_login_stamps(signed_in_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_login_stamps_account_idx ON khotwa_login_stamps(account_key,signed_in_at);
