-- Complaints a parent raises with Student Affairs about his child («شكوى»: the child was hit, someone said bad words to him, bullying, a belonging
-- taken, a safety worry) and the conversation on the same ticket: the parent writes, the agent investigates and replies, the parent can answer back,
-- and either side can close it (lib/complaints.ts, app/api/parent/complaints, app/api/complaints, docs/COMPLAINTS.md).
--
-- Two global tables keyed by school_id and student_id, like the leave requests, absence notices and parent notes: a parent has children in several
-- schools and no per-school table has to be created for schools that already exist. Deleting a school or a student deletes the rows here. The child's
-- name and class are copied in when a ticket is made, so Student Affairs can list the tickets of the whole school without opening each student.
-- `staff_unread` is 1 while the school has something it has not opened (a new ticket, a new reply of the parent); `parent_unread` is 1 while the
-- parent has a reply he has not opened.
CREATE TABLE IF NOT EXISTS `khotwa_complaints` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`student_name` text NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`parent_phone` text NOT NULL,
	`kind` text NOT NULL,
	`details` text NOT NULL,
	`event_day` text DEFAULT '' NOT NULL,
	`place` text DEFAULT '' NOT NULL,
	`people` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`staff_unread` integer DEFAULT 1 NOT NULL,
	`parent_unread` integer DEFAULT 0 NOT NULL,
	`message_count` integer DEFAULT 0 NOT NULL,
	`last_by` text DEFAULT 'parent' NOT NULL,
	`closed_by` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`closed_at` text DEFAULT '' NOT NULL,
	CONSTRAINT `khotwa_complaints_kind_check` CHECK(`kind` IN ('hit','verbal','bullying','property','safety','other')),
	CONSTRAINT `khotwa_complaints_status_check` CHECK(`status` IN ('open','investigating','answered','closed')),
	CONSTRAINT `khotwa_complaints_last_by_check` CHECK(`last_by` IN ('parent','staff')),
	CONSTRAINT `khotwa_complaints_unread_check` CHECK(`staff_unread` IN (0,1) AND `parent_unread` IN (0,1))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_complaints_school_idx` ON `khotwa_complaints` (`school_id`,`status`,`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_complaints_child_idx` ON `khotwa_complaints` (`school_id`,`student_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_complaints_parent_idx` ON `khotwa_complaints` (`parent_phone`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_complaint_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`complaint_id` text NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`parent_phone` text NOT NULL,
	`author` text NOT NULL,
	`author_name` text DEFAULT '' NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `khotwa_complaint_messages_author_check` CHECK(`author` IN ('parent','staff','note'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_complaint_messages_ticket_idx` ON `khotwa_complaint_messages` (`complaint_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_complaint_messages_parent_idx` ON `khotwa_complaint_messages` (`parent_phone`,`created_at`);
