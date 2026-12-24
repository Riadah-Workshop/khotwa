-- School bus: the transport owner, the operations manager's fleet, the papers of buses and drivers, and the route that is made every day (docs/SCHOOL-BUS.md).
--
-- Nothing that exists changes meaning: a school with no owner works as before, a bus with no make or type keeps its seats as they were, a route that was drawn by hand stays manual.
--
-- 1. khotwa_bus_accounts gets a fourth kind, `owner` (the school's transport owner, made by the system administrator; he makes the operations manager, who is the `operator`).
--    SQLite cannot widen a CHECK in place, so the table is renamed aside, made again and every row copied by column name (the same rebuild as migrations 0043 and 0054).
--    Nothing refers to this table, so no other table changes.
ALTER TABLE khotwa_bus_accounts RENAME TO khotwa_bus_accounts_before_0058;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_bus_accounts_school_idx;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_bus_accounts_login_idx;
--> statement-breakpoint
CREATE TABLE khotwa_bus_accounts (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES khotwa_accounts(id) ON DELETE CASCADE,
  school_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('owner', 'operator', 'driver', 'escort')),
  granted_by TEXT NOT NULL DEFAULT '',
  granted_by_name TEXT NOT NULL DEFAULT '',
  granted_at TEXT NOT NULL DEFAULT '',
  login_identifier TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
INSERT INTO khotwa_bus_accounts(account_id, school_id, kind, granted_by, granted_by_name, granted_at, login_identifier)
  SELECT account_id, school_id, kind, granted_by, granted_by_name, granted_at, login_identifier FROM khotwa_bus_accounts_before_0058;
--> statement-breakpoint
DROP TABLE khotwa_bus_accounts_before_0058;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_accounts_school_idx ON khotwa_bus_accounts (school_id, kind);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS khotwa_bus_accounts_login_idx ON khotwa_bus_accounts (login_identifier) WHERE login_identifier <> '';
--> statement-breakpoint

-- 2. A bus is chosen from lists: the make (Toyota, Hyundai …) and the type (Hiace, Coaster, large bus). The seats stay in `capacity`; the plate stays in `plate`. Both new columns are
--    empty for a bus made before, and the lists are enforced by the code that saves a bus (lib/bus-fleet.ts).
ALTER TABLE khotwa_buses ADD COLUMN make TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE khotwa_buses ADD COLUMN body_type TEXT NOT NULL DEFAULT '';
--> statement-breakpoint

-- 3. A route is `manual` (the stops were drawn by hand: every route that exists) or `auto` (the system builds the stops every day from the children's pick-up places).
--    An auto route keeps one hidden stop (`auto` = 1) that its children are attached to; the real stops of a day exist only in that day's trip.
ALTER TABLE khotwa_bus_routes ADD COLUMN plan_mode TEXT NOT NULL DEFAULT 'manual';
--> statement-breakpoint
ALTER TABLE khotwa_bus_stops ADD COLUMN auto INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
-- What the day's plan was, for the trip that used it: who worked the order out ('' for a trip of a hand-drawn route, 'offline', or the name of a road network), its length and its time.
ALTER TABLE khotwa_bus_trips ADD COLUMN plan_source TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE khotwa_bus_trips ADD COLUMN plan_distance_m INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE khotwa_bus_trips ADD COLUMN plan_minutes INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint

-- 4. The school's transport settings next to the speed limit (0057): the monthly fee a child pays for the transport, in riyals (the owner sets it; the figures of cost and income are worked
--    out from it), and the place of the school, which the day's route runs towards in the morning and from in the afternoon.
ALTER TABLE khotwa_bus_settings ADD COLUMN monthly_fee_sar INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE khotwa_bus_settings ADD COLUMN school_lat REAL;
--> statement-breakpoint
ALTER TABLE khotwa_bus_settings ADD COLUMN school_lng REAL;
--> statement-breakpoint

-- 5. The papers of a bus (its licence, its periodic inspection) and of a driver (his driving licence, his ID or residence card). One current paper of each kind: a new upload replaces the old
--    one and its file is deleted from the bucket. Only the file's key, name, type and size are here; the file is in the private bucket and is read only through app/api/bus/documents.
CREATE TABLE IF NOT EXISTS khotwa_bus_documents (
  id TEXT PRIMARY KEY NOT NULL,
  school_id TEXT NOT NULL,
  subject_kind TEXT NOT NULL CHECK (subject_kind IN ('bus', 'driver')),
  subject_id TEXT NOT NULL,
  doc_kind TEXT NOT NULL CHECK ((subject_kind = 'bus' AND doc_kind IN ('bus_license', 'inspection')) OR (subject_kind = 'driver' AND doc_kind IN ('driver_license', 'iqama'))),
  expires_on TEXT NOT NULL CHECK (expires_on GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  file_key TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT '',
  file_mime TEXT NOT NULL CHECK (file_mime IN ('application/pdf', 'image/jpeg')),
  file_size INTEGER NOT NULL CHECK (file_size BETWEEN 1 AND 2097152),
  uploaded_at TEXT NOT NULL,
  uploaded_by TEXT NOT NULL DEFAULT '',
  uploaded_by_name TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS khotwa_bus_documents_subject_idx ON khotwa_bus_documents (school_id, subject_id, doc_kind);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_documents_expiry_idx ON khotwa_bus_documents (school_id, expires_on);
