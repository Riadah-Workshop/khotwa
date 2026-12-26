-- School bus: the parent's journey notices (docs/SCHOOL-BUS.md «The parent's journey»): the bus has reached the neighbourhood, the bus is about thirty seconds away, and the child got off
-- at his school (confirmed by where the bus was). Nothing that exists changes meaning: no row is rewritten, only copied by column name into a table that allows two more words.
--
-- 1. khotwa_bus_alerts gets a sixth kind, `off_school` (a child was marked as having got off at school while the bus was far from the school). SQLite cannot widen a CHECK in place, so the table
--    is renamed aside, made again and every row copied, as in migration 0060.
ALTER TABLE khotwa_bus_alerts RENAME TO khotwa_bus_alerts_before_0061;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_bus_alerts_once_idx;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_bus_alerts_school_idx;
--> statement-breakpoint
CREATE TABLE khotwa_bus_alerts (
  id TEXT PRIMARY KEY NOT NULL,
  school_id TEXT NOT NULL,
  trip_id TEXT NOT NULL REFERENCES khotwa_bus_trips(id),
  student_id TEXT NOT NULL DEFAULT '',
  student_name TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL CHECK (kind IN ('left_on_bus', 'unaccounted', 'unexpected_rider', 'no_rear_check', 'breakdown', 'off_school')),
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  resolved_at TEXT NOT NULL DEFAULT '',
  resolved_by TEXT NOT NULL DEFAULT '',
  resolved_by_name TEXT NOT NULL DEFAULT '',
  resolution TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
INSERT INTO khotwa_bus_alerts(id, school_id, trip_id, student_id, student_name, kind, detail, created_at, resolved_at, resolved_by, resolved_by_name, resolution)
  SELECT id, school_id, trip_id, student_id, student_name, kind, detail, created_at, resolved_at, resolved_by, resolved_by_name, resolution FROM khotwa_bus_alerts_before_0061;
--> statement-breakpoint
DROP TABLE khotwa_bus_alerts_before_0061;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS khotwa_bus_alerts_once_idx ON khotwa_bus_alerts (trip_id, kind, student_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_alerts_school_idx ON khotwa_bus_alerts (school_id, resolved_at, created_at);
--> statement-breakpoint

-- 2. khotwa_bus_trip_notices (made in 0060 for «late» and «breakdown») allows two more kinds: `near` (the bus is in the child's neighbourhood) and `door` (about thirty seconds away). One row is
--    one notice and keeps it from being sent twice. `status` also allows `skipped`: the «neighbourhood» notice of a child whose «thirty seconds» notice came first is not sent afterwards.
ALTER TABLE khotwa_bus_trip_notices RENAME TO khotwa_bus_trip_notices_before_0061;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_bus_trip_notices_school_idx;
--> statement-breakpoint
CREATE TABLE khotwa_bus_trip_notices (
  trip_id TEXT NOT NULL REFERENCES khotwa_bus_trips(id),
  student_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('late', 'breakdown', 'near', 'door')),
  n INTEGER NOT NULL CHECK (n BETWEEN 1 AND 2),
  school_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'no_parent', 'skipped')),
  delay_min INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT NOT NULL,
  -- For a `near` or `door` notice: how far the bus was from the child's stop (metres, in a straight line) and how long it was expected to take (seconds) when the notice was sent. Kept so the
  -- school can see how early the notices really came; the notice itself is in the parent's inbox.
  distance_m INTEGER NOT NULL DEFAULT 0,
  eta_sec INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (trip_id, student_id, kind, n)
);
--> statement-breakpoint
INSERT INTO khotwa_bus_trip_notices(trip_id, student_id, kind, n, school_id, status, delay_min, sent_at)
  SELECT trip_id, student_id, kind, n, school_id, status, delay_min, sent_at FROM khotwa_bus_trip_notices_before_0061;
--> statement-breakpoint
DROP TABLE khotwa_bus_trip_notices_before_0061;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_trip_notices_school_idx ON khotwa_bus_trip_notices (school_id, sent_at);
