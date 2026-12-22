-- School buses: who rides which bus, every boarding and leaving with its time, and the end-of-trip check (lib/bus-rules.ts, lib/bus-data.ts,
-- app/api/bus*, docs/SCHOOL-BUS.md). Only tables are added; nothing that exists is changed.
--
-- All of these are shared tables keyed by school (like khotwa_complaints): every query names the school of the signed session. Students stay in
-- the school's own tables; a rider keeps the child's id and the name as it was when the child was put on the route.
--
-- The evidence is khotwa_bus_events. It is written once and never changed (a trigger refuses any UPDATE); a mistake is answered by another row of
-- kind 'void', so what the driver did, and when, can be shown afterwards. The trip keeps its own copy of the stops and riders it started with,
-- so editing a route later cannot change what a finished trip says.

-- A school account that works with the buses. Like khotwa_absence_officer_accounts this is a mapping: the person signs in through the ordinary
-- account and invitation lifecycle (khotwa_accounts); a row here makes the account bus staff, and `kind` says which.
--   operator  the transport company's office: buses, routes, stops, riders, devices, crew
--   driver    drives the bus and runs its trips
--   escort    the adult who rides along (the TGA's «مرافق»); does what the driver does on a trip
CREATE TABLE IF NOT EXISTS `khotwa_bus_accounts` (
	`account_id` text PRIMARY KEY NOT NULL REFERENCES `khotwa_accounts`(`id`) ON DELETE CASCADE,
	`school_id` text NOT NULL,
	`kind` text NOT NULL CHECK (`kind` IN ('operator', 'driver', 'escort')),
	`granted_by` text DEFAULT '' NOT NULL,
	`granted_by_name` text DEFAULT '' NOT NULL,
	`granted_at` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_accounts_school_idx` ON `khotwa_bus_accounts` (`school_id`, `kind`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_buses` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`name` text NOT NULL,
	`plate` text DEFAULT '' NOT NULL,
	`capacity` integer DEFAULT 0 NOT NULL CHECK (`capacity` BETWEEN 0 AND 100),
	-- The sticker behind the bus is signed with this number; a new number makes the old sticker useless.
	`rear_version` integer DEFAULT 1 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_buses_name_idx` ON `khotwa_buses` (`school_id`, `name`);
--> statement-breakpoint
-- The driver and the escort of a bus: they see and run its trips and no other bus's.
CREATE TABLE IF NOT EXISTS `khotwa_bus_crew` (
	`bus_id` text NOT NULL REFERENCES `khotwa_buses`(`id`) ON DELETE CASCADE,
	`account_id` text NOT NULL REFERENCES `khotwa_accounts`(`id`) ON DELETE CASCADE,
	`school_id` text NOT NULL,
	PRIMARY KEY (`bus_id`, `account_id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_crew_account_idx` ON `khotwa_bus_crew` (`account_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_bus_routes` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`bus_id` text NOT NULL REFERENCES `khotwa_buses`(`id`),
	`name` text NOT NULL,
	-- to_school: the children board at their stops and leave at the school. from_school: they board at the school and leave at their stops.
	`direction` text NOT NULL CHECK (`direction` IN ('to_school', 'from_school')),
	`planned_start` text DEFAULT '' NOT NULL CHECK (`planned_start` = '' OR `planned_start` GLOB '[0-2][0-9]:[0-5][0-9]'),
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_bus_routes_name_idx` ON `khotwa_bus_routes` (`bus_id`, `name`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_bus_stops` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`route_id` text NOT NULL REFERENCES `khotwa_bus_routes`(`id`),
	`seq` integer NOT NULL CHECK (`seq` BETWEEN 1 AND 60),
	`name` text NOT NULL,
	-- Where the stop is, when someone captured it with a phone at the stop. Optional, rounded to five decimals (about a metre).
	`lat` real,
	`lng` real,
	`planned_time` text DEFAULT '' NOT NULL CHECK (`planned_time` = '' OR `planned_time` GLOB '[0-2][0-9]:[0-5][0-9]')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_stops_route_idx` ON `khotwa_bus_stops` (`route_id`, `seq`);
--> statement-breakpoint
-- Which child rides which route and at which stop. One row per child per route (the morning and the afternoon are two routes).
CREATE TABLE IF NOT EXISTS `khotwa_bus_riders` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`route_id` text NOT NULL REFERENCES `khotwa_bus_routes`(`id`),
	`stop_id` text NOT NULL REFERENCES `khotwa_bus_stops`(`id`),
	`student_id` text NOT NULL,
	`student_name` text NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_bus_riders_route_student_idx` ON `khotwa_bus_riders` (`route_id`, `student_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_riders_student_idx` ON `khotwa_bus_riders` (`school_id`, `student_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_riders_stop_idx` ON `khotwa_bus_riders` (`stop_id`);
--> statement-breakpoint
-- The printed card of a child. The QR holds a signed code with this number in it; a new number replaces a lost card, and revoked_at stops it.
CREATE TABLE IF NOT EXISTS `khotwa_bus_cards` (
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`nonce` text NOT NULL,
	`issued_at` text NOT NULL,
	`revoked_at` text DEFAULT '' NOT NULL,
	PRIMARY KEY (`school_id`, `student_id`)
);
--> statement-breakpoint
-- One trip is one run of a route on one day. A bus has at most one open trip, a route at most one trip a day.
CREATE TABLE IF NOT EXISTS `khotwa_bus_trips` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`route_id` text NOT NULL REFERENCES `khotwa_bus_routes`(`id`),
	`bus_id` text NOT NULL REFERENCES `khotwa_buses`(`id`),
	`direction` text NOT NULL CHECK (`direction` IN ('to_school', 'from_school')),
	`service_date` text NOT NULL CHECK (`service_date` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	`bus_name` text DEFAULT '' NOT NULL,
	`route_name` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL CHECK (`status` IN ('open', 'closed')),
	`started_at` text NOT NULL,
	`started_by` text NOT NULL,
	`started_by_name` text DEFAULT '' NOT NULL,
	-- The last time the driver scanned the sticker behind the bus. It counts only when it is later than the last boarding or leaving.
	`rear_check_at` text DEFAULT '' NOT NULL,
	`rear_check_by` text DEFAULT '' NOT NULL,
	`closed_at` text DEFAULT '' NOT NULL,
	`closed_by` text DEFAULT '' NOT NULL,
	`closed_by_name` text DEFAULT '' NOT NULL,
	`boarded` integer DEFAULT 0 NOT NULL,
	`alighted` integer DEFAULT 0 NOT NULL,
	`skipped` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_bus_trips_route_day_idx` ON `khotwa_bus_trips` (`route_id`, `service_date`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_bus_trips_one_open_idx` ON `khotwa_bus_trips` (`bus_id`) WHERE `status` = 'open';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_trips_school_day_idx` ON `khotwa_bus_trips` (`school_id`, `service_date`);
--> statement-breakpoint
-- The stops and the riders as they were when the trip started.
CREATE TABLE IF NOT EXISTS `khotwa_bus_trip_stops` (
	`trip_id` text NOT NULL REFERENCES `khotwa_bus_trips`(`id`),
	`stop_id` text NOT NULL,
	`seq` integer NOT NULL,
	`name` text NOT NULL,
	`lat` real,
	`lng` real,
	`arrived_at` text DEFAULT '' NOT NULL,
	`arrived_by` text DEFAULT '' NOT NULL,
	`arrived_lat` real,
	`arrived_lng` real,
	PRIMARY KEY (`trip_id`, `stop_id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_bus_trip_riders` (
	`trip_id` text NOT NULL REFERENCES `khotwa_bus_trips`(`id`),
	`student_id` text NOT NULL,
	`student_name` text NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`stop_id` text NOT NULL,
	PRIMARY KEY (`trip_id`, `student_id`)
);
--> statement-breakpoint
-- The evidence. kind: board, alight, skip (the child is not riding today, with the reason), void (takes an earlier row back, with the reason).
-- stop_id '' is the school. method: qr (a phone scanned the card), device (a fixed reader or camera), manual (typed with a reason).
-- flags: a comma list of not_on_route, no_board_record, late_upload, clock_skew, wrong_stop, duplicate_card.
CREATE TABLE IF NOT EXISTS `khotwa_bus_events` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`trip_id` text NOT NULL REFERENCES `khotwa_bus_trips`(`id`),
	`request_id` text NOT NULL,
	`kind` text NOT NULL CHECK (`kind` IN ('board', 'alight', 'skip', 'void')),
	`student_id` text DEFAULT '' NOT NULL,
	-- The child's name as it was when the row was written, so the log still reads after the child's record changes.
	`student_name` text DEFAULT '' NOT NULL,
	`stop_id` text DEFAULT '' NOT NULL,
	`method` text NOT NULL CHECK (`method` IN ('qr', 'device', 'manual', 'system')),
	`reason` text DEFAULT '' NOT NULL,
	`voids_event_id` text DEFAULT '' NOT NULL,
	`flags` text DEFAULT '' NOT NULL,
	`actor_kind` text NOT NULL CHECK (`actor_kind` IN ('account', 'device')),
	`actor_id` text NOT NULL,
	`actor_name` text DEFAULT '' NOT NULL,
	`occurred_at` text NOT NULL,
	`received_at` text NOT NULL,
	`device_at` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_bus_events_request_idx` ON `khotwa_bus_events` (`trip_id`, `request_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_events_trip_idx` ON `khotwa_bus_events` (`trip_id`, `occurred_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_events_student_idx` ON `khotwa_bus_events` (`school_id`, `student_id`, `occurred_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_events_actor_idx` ON `khotwa_bus_events` (`actor_id`, `received_at`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `khotwa_bus_events_never_changed` BEFORE UPDATE ON `khotwa_bus_events` BEGIN
 SELECT RAISE(ABORT, 'BUS_EVENT_IS_EVIDENCE');
END;
--> statement-breakpoint
-- What was told to the parent for an event: sent, no parent number on the child's record, or failed (tried again later, a few times).
CREATE TABLE IF NOT EXISTS `khotwa_bus_notices` (
	`event_id` text PRIMARY KEY NOT NULL REFERENCES `khotwa_bus_events`(`id`),
	`school_id` text NOT NULL,
	`status` text NOT NULL CHECK (`status` IN ('sent', 'no_parent', 'failed')),
	`attempts` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
-- Conditions somebody must answer for. One open row per kind and child on a trip; resolving keeps the row and who answered.
CREATE TABLE IF NOT EXISTS `khotwa_bus_alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`trip_id` text NOT NULL REFERENCES `khotwa_bus_trips`(`id`),
	`student_id` text DEFAULT '' NOT NULL,
	`student_name` text DEFAULT '' NOT NULL,
	`kind` text NOT NULL CHECK (`kind` IN ('left_on_bus', 'unaccounted', 'unexpected_rider', 'no_rear_check')),
	`detail` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`resolved_at` text DEFAULT '' NOT NULL,
	`resolved_by` text DEFAULT '' NOT NULL,
	`resolved_by_name` text DEFAULT '' NOT NULL,
	`resolution` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_bus_alerts_once_idx` ON `khotwa_bus_alerts` (`trip_id`, `kind`, `student_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_alerts_school_idx` ON `khotwa_bus_alerts` (`school_id`, `resolved_at`, `created_at`);
--> statement-breakpoint
-- A reader or camera fixed in a bus. It signs in with a secret shown once when the device is added (only its hash is kept) and may only send boardings
-- and leavings for its own bus's open trip. mode: entry (a boarding), exit (a leaving), toggle (one reader for both: boards when the child is off, leaves when on).
CREATE TABLE IF NOT EXISTS `khotwa_bus_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`bus_id` text NOT NULL REFERENCES `khotwa_buses`(`id`),
	`name` text NOT NULL,
	`mode` text NOT NULL CHECK (`mode` IN ('entry', 'exit', 'toggle')),
	`secret_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text DEFAULT '' NOT NULL,
	`last_seen_at` text DEFAULT '' NOT NULL,
	`revoked_at` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_bus_devices_bus_idx` ON `khotwa_bus_devices` (`bus_id`);
