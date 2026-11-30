-- Notifications and announcements (lib/notifications.ts, app/api/inbox/route.ts).
--
-- Two kinds share one inbox for every signed-in role:
--   student       Student Affairs writes a notice about a student; it goes to that student's parent (the phone number on the
--                 student's record). One notification per student, one row in khotwa_notification_recipients.
--   announcement  the system administrator writes to many accounts at once (all of them, or chosen roles and schools). No
--                 row per person is written: the audience rule is stored on the notification and each account's inbox is
--                 matched when it is opened, so sending to every account is one insert.
--
-- recipient / the account that reads it is the signed-in user id the gateway injects: 'parent:<phone>' for a parent,
-- 'khotwa-admin' for the system administrator, the account id for a school agent or manager, the user id for a cafeteria
-- administrator or agent. Read marks live in khotwa_notification_reads for both kinds.
--
-- These are shared tables (not per-school): a parent has children in several schools and an announcement spans schools.
-- The school a student notification came from is stored on it, and every query for a school's sent list filters by it.
CREATE TABLE IF NOT EXISTS khotwa_notifications (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('student', 'announcement')),
  category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  school_id TEXT NOT NULL DEFAULT '',
  school_name TEXT NOT NULL DEFAULT '',
  student_id TEXT NOT NULL DEFAULT '',
  student_name TEXT NOT NULL DEFAULT '',
  sender_uid TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  sender_name TEXT NOT NULL DEFAULT '',
  audience_roles TEXT NOT NULL DEFAULT '[]',
  audience_schools TEXT NOT NULL DEFAULT '[]',
  expires_at TEXT NOT NULL DEFAULT '' CHECK (expires_at = '' OR expires_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at TEXT NOT NULL,
  withdrawn_at TEXT NOT NULL DEFAULT '',
  withdrawn_by TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_notifications_kind_idx ON khotwa_notifications (kind, created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_notifications_school_idx ON khotwa_notifications (school_id, created_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS khotwa_notification_recipients (
  notification_id TEXT NOT NULL REFERENCES khotwa_notifications(id) ON DELETE CASCADE,
  recipient TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (notification_id, recipient)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_notification_recipients_idx ON khotwa_notification_recipients (recipient, created_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS khotwa_notification_reads (
  notification_id TEXT NOT NULL REFERENCES khotwa_notifications(id) ON DELETE CASCADE,
  recipient TEXT NOT NULL,
  read_at TEXT NOT NULL,
  PRIMARY KEY (notification_id, recipient)
);
