-- Absence notices ("إبلاغ غياب"): a parent tells the school, from the Parent Portal, that a child will be away on one day or a run of school days
-- and says why (a hospital appointment, illness, travel, a family matter, anything else), with an optional attachment (a medical report, a ticket).
-- Student Affairs sees the day's notices in the morning, the absence officer's class list starts with those children already absent, and the
-- agent does not have to phone the family (lib/absence-notices.ts, app/api/parent/absence, app/api/absence-notices, docs/ABSENCE-NOTICES.md).
--
-- One global table keyed by school_id, like the leave requests: a parent has children in several schools and no per-school table has to be
-- created for schools that already exist. Deleting a school or a student deletes its rows here (and the attachment in R2).
-- The child's name and class are copied in when the notice is made, so the list stays readable if the class changes later.
CREATE TABLE IF NOT EXISTS `khotwa_absence_notices` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`student_name` text NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`parent_phone` text NOT NULL,
	`from_day` text NOT NULL,
	`to_day` text NOT NULL,
	`kind` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`file_key` text DEFAULT '' NOT NULL,
	`file_name` text DEFAULT '' NOT NULL,
	`file_mime` text DEFAULT '' NOT NULL,
	`file_size` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`seen_at` text DEFAULT '' NOT NULL,
	`seen_by_name` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`cancelled_at` text DEFAULT '' NOT NULL,
	CONSTRAINT `khotwa_absence_notices_status_check` CHECK(`status` IN ('active','cancelled')),
	CONSTRAINT `khotwa_absence_notices_kind_check` CHECK(`kind` IN ('hospital','sick','travel','family','other')),
	CONSTRAINT `khotwa_absence_notices_days_check` CHECK(`from_day` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND `to_day` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND `to_day` >= `from_day`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_absence_notices_school_idx` ON `khotwa_absence_notices` (`school_id`,`status`,`from_day`,`to_day`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_absence_notices_parent_idx` ON `khotwa_absence_notices` (`parent_phone`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_absence_notices_student_idx` ON `khotwa_absence_notices` (`school_id`,`student_id`,`status`);
