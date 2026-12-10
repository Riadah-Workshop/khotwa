-- Change log («سجل التغييرات»): one row for every successful change a signed-in person makes anywhere in the platform, with who made it.
-- Additive: nothing existing is changed.
--
-- A row holds the person's name, e-mail, role and school as they were at that moment (so it stays readable after an account is renamed,
-- switched off or deleted), what was done (the API route and its operation), the opaque ids it was done to, and the time. It holds NO
-- IP address, NO position and NO device identifier (same rule as khotwa_login_stamps), and NO content: never a password, a message,
-- a student's name or a note. Only the system administrator can read it, and no route edits or removes a row; rows older than a year
-- are removed a few at a time as new ones arrive (lib/change-log.ts). It is a platform table, not one of a school's tenant tables, so
-- deleting a school does not delete its history.
CREATE TABLE IF NOT EXISTS khotwa_change_log (
 id TEXT PRIMARY KEY NOT NULL,
 at TEXT NOT NULL,
 day_key TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 actor_name TEXT NOT NULL DEFAULT '',
 actor_email TEXT NOT NULL DEFAULT '',
 actor_role TEXT NOT NULL,
 actor_phone TEXT NOT NULL DEFAULT '',
 school_id TEXT NOT NULL DEFAULT '',
 school_name TEXT NOT NULL DEFAULT '',
 method TEXT NOT NULL,
 path TEXT NOT NULL,
 op TEXT NOT NULL DEFAULT '',
 action TEXT NOT NULL,
 targets TEXT NOT NULL DEFAULT '{}',
 item_count INTEGER NOT NULL DEFAULT 0,
 status INTEGER NOT NULL,
 channel TEXT NOT NULL DEFAULT 'web',
 app_version TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_change_log_at_idx ON khotwa_change_log(at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_change_log_actor_idx ON khotwa_change_log(actor_id, at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_change_log_school_idx ON khotwa_change_log(school_id, at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_change_log_action_idx ON khotwa_change_log(action, at);
