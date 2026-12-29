-- The bus's path point by point (docs/SCHOOL-BUS.md «The path, second by second»). While a trip is open the driver's phone records its place about once a second and sends them in
-- batches; the school keeps them so the owner, the transport manager, the school manager and Student Affairs can see where the bus went, play it back and look at any day.
--
-- One row is one CHUNK: up to three hundred points of one trip, packed (lib/bus-track.ts: each point is the change from the one before, written in a few bytes, then base64). A trip of an
-- hour is a few dozen rows instead of 3 600. `first_at` and `last_at` are milliseconds since 1970 of the first and the last point of the chunk. Chunks of one trip never overlap: a batch that
-- arrives late, or from a second phone, is merged into the chunks it touches before it is written. Kept 90 days (lib/bus-track.ts TRACK.keepDays), then swept when a trip closes.
CREATE TABLE IF NOT EXISTS khotwa_bus_track (
  trip_id TEXT NOT NULL REFERENCES khotwa_bus_trips(id),
  school_id TEXT NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  n INTEGER NOT NULL CHECK (n BETWEEN 1 AND 400),
  data TEXT NOT NULL,
  received_at TEXT NOT NULL,
  PRIMARY KEY (trip_id, first_at)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_track_school_idx ON khotwa_bus_track (school_id, first_at);
--> statement-breakpoint

-- «The bus has arrived» (kind `here`): the bus is at the child's stop. khotwa_bus_trip_notices (made in 0060, widened in 0061) allows one more kind. One row is one notice and keeps it from
-- being sent twice, as before; every row is kept.
ALTER TABLE khotwa_bus_trip_notices RENAME TO khotwa_bus_trip_notices_before_0069;
--> statement-breakpoint
DROP INDEX IF EXISTS khotwa_bus_trip_notices_school_idx;
--> statement-breakpoint
CREATE TABLE khotwa_bus_trip_notices (
  trip_id TEXT NOT NULL REFERENCES khotwa_bus_trips(id),
  student_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('late', 'breakdown', 'near', 'door', 'here')),
  n INTEGER NOT NULL CHECK (n BETWEEN 1 AND 2),
  school_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'no_parent', 'skipped')),
  delay_min INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT NOT NULL,
  distance_m INTEGER NOT NULL DEFAULT 0,
  eta_sec INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (trip_id, student_id, kind, n)
);
--> statement-breakpoint
INSERT INTO khotwa_bus_trip_notices(trip_id, student_id, kind, n, school_id, status, delay_min, sent_at, distance_m, eta_sec)
  SELECT trip_id, student_id, kind, n, school_id, status, delay_min, sent_at, distance_m, eta_sec FROM khotwa_bus_trip_notices_before_0069;
--> statement-breakpoint
DROP TABLE khotwa_bus_trip_notices_before_0069;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_trip_notices_school_idx ON khotwa_bus_trip_notices (school_id, sent_at);
