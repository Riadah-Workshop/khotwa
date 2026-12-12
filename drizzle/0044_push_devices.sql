-- Push notifications for parents (docs/PUSH-NOTIFICATIONS.md).
--
--   khotwa_push_devices   one row per phone the parent signed in on and allowed notifications for. The token is Apple's address for that app on that
--                         phone; it belongs to whoever signed in last (a shared phone moves the row to the new parent), and a row Apple says is dead is
--                         switched off (disabled_at) instead of being tried again.
--   khotwa_push_sent      "this alert was already sent" markers, so one absence reaches a parent once per child per day however often the class is saved.
--                         Old rows are swept by the register route.
CREATE TABLE IF NOT EXISTS khotwa_push_devices (
  token TEXT PRIMARY KEY NOT NULL,
  parent_phone TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'ios' CHECK (platform IN ('ios')),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'sandbox')),
  app_version TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  disabled_at TEXT
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_push_devices_phone_idx ON khotwa_push_devices (parent_phone, disabled_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS khotwa_push_sent (
  dedupe_key TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL
);
