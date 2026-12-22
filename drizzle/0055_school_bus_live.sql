-- School bus, part 4: where the bus is now, where it has been, and where a child is picked up (lib/bus-live.ts, lib/bus-homes.ts, docs/SCHOOL-BUS.md).
-- Only tables are added; nothing that exists is changed.
--
-- Both kinds of place are personal data about children and are kept to the least that the job needs:
--   * The bus's position is sent by the crew's phone only while a trip is open. The latest point of each trip is one row that is rewritten; the trail is at most
--     one point every few seconds and is deleted after 30 days. A parent sees it only while his own child is waiting for the bus or on it.
--   * A child's pick-up place is put on the map by his parent, after he agrees in so many words (when, from which number, which wording). The operator and the
--     crew of the child's own bus read it; nobody else does. The parent can remove it at any time and it is then deleted, not hidden.
-- Every row names the school, and every query names it again.

-- The newest position of each open trip (rewritten on every point; deleted with the trip's trail).
CREATE TABLE IF NOT EXISTS `khotwa_bus_live` (
	`trip_id` text PRIMARY KEY NOT NULL REFERENCES `khotwa_bus_trips`(`id`),
	`school_id` text NOT NULL,
	`bus_id` text NOT NULL,
	`lat` real NOT NULL CHECK (`lat` BETWEEN -90 AND 90),
	`lng` real NOT NULL CHECK (`lng` BETWEEN -180 AND 180),
	`speed_kmh` real,
	`heading` real,
	`accuracy_m` real,
	-- When the phone read the position, and when the server received it.
	`at` text NOT NULL,
	`received_at` text NOT NULL,
	`actor_id` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_live_school_idx` ON `khotwa_bus_live` (`school_id`);
--> statement-breakpoint

-- The trail of a trip: what the driver is answerable for, kept 30 days.
CREATE TABLE IF NOT EXISTS `khotwa_bus_pings` (
	`trip_id` text NOT NULL REFERENCES `khotwa_bus_trips`(`id`),
	`school_id` text NOT NULL,
	`at` text NOT NULL,
	`lat` real NOT NULL CHECK (`lat` BETWEEN -90 AND 90),
	`lng` real NOT NULL CHECK (`lng` BETWEEN -180 AND 180),
	`speed_kmh` real,
	`heading` real,
	`accuracy_m` real,
	PRIMARY KEY (`trip_id`, `at`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_pings_at_idx` ON `khotwa_bus_pings` (`at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_pings_school_idx` ON `khotwa_bus_pings` (`school_id`);
--> statement-breakpoint

-- Where a child is picked up: put on the map by his parent, with the consent that came with it.
CREATE TABLE IF NOT EXISTS `khotwa_bus_homes` (
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`lat` real NOT NULL CHECK (`lat` BETWEEN -90 AND 90),
	`lng` real NOT NULL CHECK (`lng` BETWEEN -180 AND 180),
	`label` text DEFAULT '' NOT NULL,
	`consent_at` text NOT NULL,
	`consent_phone` text NOT NULL,
	`consent_version` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY (`school_id`, `student_id`)
);
