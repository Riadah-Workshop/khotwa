-- Visitor portal built inside Khotwa: each school has its own QR link; visitors register without an account and Student
-- Affairs handles the requests in the Visitors screen. Global tables keyed by school_id (like the cafeteria tables), so
-- no per-school table has to be created for schools that already exist. Deleting a school deletes its rows here.
CREATE TABLE `khotwa_visitor_portals` (
	`school_id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`rotated_at` text DEFAULT '' NOT NULL,
	`updated_by` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `khotwa_visitor_portals_token_idx` ON `khotwa_visitor_portals` (`token`);
--> statement-breakpoint
CREATE TABLE `khotwa_visits` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`reason` text NOT NULL,
	`target` text DEFAULT '' NOT NULL,
	`has_child` integer DEFAULT 0 NOT NULL,
	`child_name` text DEFAULT '' NOT NULL,
	`child_class` text DEFAULT '' NOT NULL,
	`details` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`created_at` text NOT NULL,
	`entered_at` text DEFAULT '' NOT NULL,
	`meeting_at` text DEFAULT '' NOT NULL,
	`left_at` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`student_id` text DEFAULT '' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`source` text DEFAULT 'gate' NOT NULL,
	CONSTRAINT `khotwa_visits_status_check` CHECK(`status` IN ('waiting','inside','met','left','cancelled')),
	CONSTRAINT `khotwa_visits_source_check` CHECK(`source` IN ('qr','gate'))
);
--> statement-breakpoint
CREATE INDEX `khotwa_visits_school_created_idx` ON `khotwa_visits` (`school_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `khotwa_visits_school_status_idx` ON `khotwa_visits` (`school_id`,`status`);
--> statement-breakpoint
CREATE TABLE `khotwa_visit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`visit_id` text NOT NULL,
	`school_id` text NOT NULL,
	`at` text NOT NULL,
	`actor` text NOT NULL,
	`summary` text NOT NULL,
	FOREIGN KEY (`visit_id`) REFERENCES `khotwa_visits`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `khotwa_visit_events_visit_idx` ON `khotwa_visit_events` (`visit_id`,`at`);
--> statement-breakpoint
CREATE TABLE `khotwa_visit_limits` (
	`id` text PRIMARY KEY NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`window_start` integer DEFAULT 0 NOT NULL
);
