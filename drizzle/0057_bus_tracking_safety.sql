-- School bus: tracking history and safe driving (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»).
--
-- Two small tables and nothing else changes. The live position and the trail (0055) are untouched.
--
-- khotwa_bus_settings: one row per school, made the first time the transport manager changes the speed limit. A school without a row uses the default (80 km/h).
-- khotwa_bus_trip_scores: one row per closed trip, written when the trip closes (lib/bus-tracking.ts). It keeps the figures of the trip's safe-driving analysis (lib/bus-safety.ts)
-- without the trail, so the ranking of the drivers stays for 180 days while the trail itself is deleted after 30. The driver is the account that drove: the crew member of
-- that kind who started the trip, or the bus's one assigned driver; empty when it cannot be told, and then the trip belongs to its bus only.
CREATE TABLE IF NOT EXISTS khotwa_bus_settings (
  school_id TEXT PRIMARY KEY NOT NULL,
  speed_limit_kmh INTEGER NOT NULL DEFAULT 80 CHECK (speed_limit_kmh BETWEEN 30 AND 120),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_by_name TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS khotwa_bus_trip_scores (
  trip_id TEXT PRIMARY KEY NOT NULL,
  school_id TEXT NOT NULL,
  service_date TEXT NOT NULL,
  bus_id TEXT NOT NULL,
  bus_name TEXT NOT NULL DEFAULT '',
  route_name TEXT NOT NULL DEFAULT '',
  direction TEXT NOT NULL DEFAULT '',
  driver_id TEXT NOT NULL DEFAULT '',
  driver_name TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  closed_at TEXT NOT NULL,
  limit_kmh INTEGER NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  tracked_sec INTEGER NOT NULL DEFAULT 0,
  distance_m INTEGER NOT NULL DEFAULT 0,
  max_speed_kmh INTEGER NOT NULL DEFAULT 0,
  score INTEGER CHECK (score IS NULL OR score BETWEEN 0 AND 100),
  overspeed INTEGER NOT NULL DEFAULT 0,
  severe_overspeed INTEGER NOT NULL DEFAULT 0,
  sudden INTEGER NOT NULL DEFAULT 0,
  unplanned_stop INTEGER NOT NULL DEFAULT 0,
  gap INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_trip_scores_school_day_idx ON khotwa_bus_trip_scores (school_id, service_date);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS khotwa_bus_trip_scores_driver_idx ON khotwa_bus_trip_scores (school_id, driver_id, service_date);
