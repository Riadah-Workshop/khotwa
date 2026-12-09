-- Leave requests ("Istithan"): a parent asks, from the Parent Portal, for a child to leave school on a date and gives the reason;
-- Student Affairs approves or declines it, and the parent is told (lib/leave-requests.ts, app/api/parent/leave, app/api/leave).
--
-- One global table keyed by school_id, like the visitor and notification tables: a parent has children in several schools and
-- no per-school table has to be created for schools that already exist. Deleting a school or a student deletes its rows here.
-- The child's name and class are copied in when the request is made, so the list stays readable if the class changes later.
CREATE TABLE IF NOT EXISTS `khotwa_leave_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`student_name` text NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`parent_phone` text NOT NULL,
	`leave_date` text NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`decided_at` text DEFAULT '' NOT NULL,
	`decided_by` text DEFAULT '' NOT NULL,
	`decided_by_name` text DEFAULT '' NOT NULL,
	`decision_note` text DEFAULT '' NOT NULL,
	CONSTRAINT `khotwa_leave_requests_status_check` CHECK(`status` IN ('pending','approved','declined','cancelled')),
	CONSTRAINT `khotwa_leave_requests_date_check` CHECK(`leave_date` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_leave_requests_school_idx` ON `khotwa_leave_requests` (`school_id`,`status`,`leave_date`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_leave_requests_parent_idx` ON `khotwa_leave_requests` (`parent_phone`,`created_at`);
--> statement-breakpoint
-- A child has at most one open request for a day: a second one for the same day is refused until the first is declined or cancelled.
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_leave_requests_open_day_idx` ON `khotwa_leave_requests` (`school_id`,`student_id`,`leave_date`) WHERE `status` IN ('pending','approved');
