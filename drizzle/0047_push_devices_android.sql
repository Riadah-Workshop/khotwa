-- Push notifications for Android phones too (docs/PUSH-NOTIFICATIONS.md). Rows already stored are kept exactly as they are.
--
-- Migration 0044 limited khotwa_push_devices.platform to 'ios'. An Android phone registers a Firebase Cloud Messaging token with platform 'android'.
-- SQLite cannot change a CHECK in place, so the table is rebuilt the way 0043 rebuilt the sign-in stamps: the old one is renamed aside, the table is
-- created again with the wider list, every row is copied by column name, and the old one is dropped. No other table refers to this one.
ALTER TABLE khotwa_push_devices RENAME TO khotwa_push_devices_before_0047;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_push_devices_phone_idx;
--> statement-breakpoint
CREATE TABLE khotwa_push_devices (
  token TEXT PRIMARY KEY NOT NULL,
  parent_phone TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'ios' CHECK (platform IN ('ios', 'android')),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  app_version TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  disabled_at TEXT
);
--> statement-breakpoint
INSERT INTO khotwa_push_devices(token, parent_phone, platform, environment, app_version, created_at, last_seen_at, disabled_at) SELECT token, parent_phone, platform, environment, app_version, created_at, last_seen_at, disabled_at FROM khotwa_push_devices_before_0047;
--> statement-breakpoint
DROP TABLE khotwa_push_devices_before_0047;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_push_devices_phone_idx ON khotwa_push_devices (parent_phone, disabled_at);
