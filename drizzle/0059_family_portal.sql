-- What a parent adds to the Parent Portal about the family (lib/family-portal.ts, docs/FAMILY-PORTAL.md):
--   * the family's situation and who holds custody («الحالة الاجتماعية وصك الحضانة»): whether the parents live together, are divorced, separated or one has died, who holds
--     custody or guardianship, the deed's details, and who may or may not collect the child; Student Affairs checks it against the deed and marks it verified or sends it back;
--   * files on a note (a medical report), on the custody record (the deed) and on a complaint (a photo): one PDF or JPG of at most 2 MB each, up to three to a subject;
--   * an ideas box («الأفكار والاقتراحات») for the school, its transport, its cafeteria and its activities, with the school's reply;
--   * the complaint kind «school transport» (the table is rebuilt because its kind list is a CHECK).
--
-- Global tables keyed by school_id and student_id, like the other things a parent sends (drizzle/0049..0052): they go with the student and with the school (lib/parent-data.ts),
-- and so do their files in R2. A parent's own account phone is on the rows so a parent reads only his own.
CREATE TABLE IF NOT EXISTS `khotwa_family_status` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`student_name` text NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`parent_phone` text NOT NULL,
	`parents_status` text NOT NULL,
	`custody` text NOT NULL,
	`guardian_name` text DEFAULT '' NOT NULL,
	`deed_note` text DEFAULT '' NOT NULL,
	`pickup_rule` text DEFAULT '' NOT NULL,
	`review_status` text DEFAULT 'submitted' NOT NULL,
	`review_note` text DEFAULT '' NOT NULL,
	`reviewed_by_name` text DEFAULT '' NOT NULL,
	`reviewed_at` text DEFAULT '' NOT NULL,
	`seen_at` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `khotwa_family_status_parents_check` CHECK(`parents_status` IN ('together','divorced','separated','widowed','other')),
	CONSTRAINT `khotwa_family_status_custody_check` CHECK(`custody` IN ('both','mother','father','guardian')),
	CONSTRAINT `khotwa_family_status_review_check` CHECK(`review_status` IN ('submitted','verified','needs_changes'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_family_status_child_idx` ON `khotwa_family_status` (`school_id`,`student_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_family_status_school_idx` ON `khotwa_family_status` (`school_id`,`review_status`,`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_family_status_parent_idx` ON `khotwa_family_status` (`parent_phone`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_family_files` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`parent_phone` text NOT NULL,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`file_key` text NOT NULL,
	`file_name` text DEFAULT '' NOT NULL,
	`file_mime` text NOT NULL,
	`file_size` integer NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `khotwa_family_files_kind_check` CHECK(`subject_kind` IN ('note','custody','complaint'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_family_files_subject_idx` ON `khotwa_family_files` (`subject_kind`,`subject_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_family_files_child_idx` ON `khotwa_family_files` (`school_id`,`student_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_family_files_parent_idx` ON `khotwa_family_files` (`parent_phone`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_ideas` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`student_name` text NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`parent_phone` text NOT NULL,
	`area` text NOT NULL,
	`title` text NOT NULL,
	`details` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`reply` text DEFAULT '' NOT NULL,
	`replied_by_name` text DEFAULT '' NOT NULL,
	`replied_at` text DEFAULT '' NOT NULL,
	`staff_unread` integer DEFAULT 1 NOT NULL,
	`parent_unread` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `khotwa_ideas_area_check` CHECK(`area` IN ('school','transport','cafeteria','activities','communication','other')),
	CONSTRAINT `khotwa_ideas_status_check` CHECK(`status` IN ('new','review','adopted','declined')),
	CONSTRAINT `khotwa_ideas_unread_check` CHECK(`staff_unread` IN (0,1) AND `parent_unread` IN (0,1))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_ideas_school_idx` ON `khotwa_ideas` (`school_id`,`status`,`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_ideas_child_idx` ON `khotwa_ideas` (`school_id`,`student_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_ideas_parent_idx` ON `khotwa_ideas` (`parent_phone`,`created_at`);
--> statement-breakpoint
-- The complaint kinds gain «transport». SQLite cannot change a CHECK, so the table is rebuilt: every row is copied as it is.
ALTER TABLE `khotwa_complaints` RENAME TO `khotwa_complaints_before_0059`;
--> statement-breakpoint
DROP INDEX IF EXISTS `khotwa_complaints_school_idx`;
--> statement-breakpoint
DROP INDEX IF EXISTS `khotwa_complaints_child_idx`;
--> statement-breakpoint
DROP INDEX IF EXISTS `khotwa_complaints_parent_idx`;
--> statement-breakpoint
CREATE TABLE `khotwa_complaints` (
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
	CONSTRAINT `khotwa_complaints_kind_check` CHECK(`kind` IN ('hit','verbal','bullying','property','safety','transport','other')),
	CONSTRAINT `khotwa_complaints_status_check` CHECK(`status` IN ('open','investigating','answered','closed')),
	CONSTRAINT `khotwa_complaints_last_by_check` CHECK(`last_by` IN ('parent','staff')),
	CONSTRAINT `khotwa_complaints_unread_check` CHECK(`staff_unread` IN (0,1) AND `parent_unread` IN (0,1))
);
--> statement-breakpoint
INSERT INTO `khotwa_complaints`(id, school_id, student_id, student_name, grade, classroom, parent_phone, kind, details, event_day, place, people, status, staff_unread, parent_unread, message_count, last_by, closed_by, created_at, updated_at, closed_at)
	SELECT id, school_id, student_id, student_name, grade, classroom, parent_phone, kind, details, event_day, place, people, status, staff_unread, parent_unread, message_count, last_by, closed_by, created_at, updated_at, closed_at FROM `khotwa_complaints_before_0059`;
--> statement-breakpoint
DROP TABLE `khotwa_complaints_before_0059`;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_complaints_school_idx` ON `khotwa_complaints` (`school_id`,`status`,`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_complaints_child_idx` ON `khotwa_complaints` (`school_id`,`student_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_complaints_parent_idx` ON `khotwa_complaints` (`parent_phone`,`created_at`);
