-- School bus: the wrong bus, a late bus and a broken-down bus (docs/SCHOOL-BUS.md). Nothing that exists changes meaning: every column added has an empty default, no row is
-- rewritten, and a trip that started before this migration simply has no usual times (so it is never called late) and no breakdown.
--
-- 1. khotwa_bus_alerts gets a fifth kind, `breakdown` (the crew pressed the breakdown button). SQLite cannot widen a CHECK in place, so the table is renamed aside, made again and every row
--    copied by column name (the same rebuild as migration 0058). Nothing refers to this table, so no other table changes.
ALTER TABLE khotwa_bus_alerts RENAME TO khotwa_bus_alerts_before_0060;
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
  kind TEXT NOT NULL CHECK (kind IN ('left_on_bus', 'unaccounted', 'unexpected_rider', 'no_rear_check', 'breakdown')),
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  resolved_at TEXT NOT NULL DEFAULT '',
  resolved_by TEXT NOT NULL DEFAULT '',
  resolved_by_name TEXT NOT NULL DEFAULT '',
  resolution TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
INSERT INTO khotwa_bus_alerts(id, school_id, trip_id, student_id, student_name, kind, detail, created_at, resolved_at, resolved_by, resolved_by_name, resolution)
  SELECT id, school_id, trip_id, student_id, student_name, kind, detail, created_at, resolved_at, resolved_by, resolved_by_name, resolution FROM khotwa_bus_alerts_before_0060;
--> statement-breakpoint
DROP TABLE khotwa_bus_alerts_before_0060;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS khotwa_bus_alerts_once_idx ON khotwa_bus_alerts (trip_id, kind, student_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_alerts_school_idx ON khotwa_bus_alerts (school_id, resolved_at, created_at);
--> statement-breakpoint

-- 2. The usual time of each stop of a trip, as it was when the trip started: a hand-drawn route's «planned time» of the stop, or an automatic route's start time plus the minutes the plan
--    gave the stop. Empty when the route has no time to go by; a stop with no usual time is never called late.
ALTER TABLE khotwa_bus_trip_stops ADD COLUMN planned_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint

-- 3. The trip's breakdown (when, and by whom) and the last time the late check ran (it runs from the crew's position points, at most once a minute, so the check costs little).
ALTER TABLE khotwa_bus_trips ADD COLUMN breakdown_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE khotwa_bus_trips ADD COLUMN breakdown_by_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE khotwa_bus_trips ADD COLUMN late_checked_at TEXT NOT NULL DEFAULT '';
--> statement-breakpoint

-- 4. What a parent was told about a trip beyond a boarding or a leaving: that the bus is late (up to twice for one child) or that it broke down. One row is one notice; the row is what keeps
--    a notice from being sent twice, and what the next check reads to know what was already said. `detail` keeps the delay in minutes the notice was worked from. The notice itself
--    is in the parent's inbox like every other (category «bus»); this table holds no text and no phone number.
CREATE TABLE IF NOT EXISTS khotwa_bus_trip_notices (
  trip_id TEXT NOT NULL REFERENCES khotwa_bus_trips(id),
  student_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('late', 'breakdown')),
  n INTEGER NOT NULL CHECK (n BETWEEN 1 AND 2),
  school_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'no_parent')),
  delay_min INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (trip_id, student_id, kind, n)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_trip_notices_school_idx ON khotwa_bus_trip_notices (school_id, sent_at);
