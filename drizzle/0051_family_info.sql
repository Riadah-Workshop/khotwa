-- What a parent tells the school about a child, from the Parent Portal: emergency contacts («جهات الاتصال للطوارئ»: mother, father, other family
-- members) and notes («ملاحظات ولي الأمر»: health, allergy, diet, mental or learning needs, social or family circumstances, anything else) that Student
-- Affairs reads in the student's file. A note can also be shared, by the parent's own choice, with the cafeteria (Fushati), whose agent then sees it
-- when the child's card is scanned at the counter (lib/family-info.ts, app/api/parent/child-info, app/api/child-info, docs/FAMILY-INFO.md).
--
-- Two global tables keyed by school_id and student_id, like the leave requests and absence notices: a parent has children in several schools and no
-- per-school table has to be created for schools that already exist. Deleting a school or a student deletes the rows here. The child's name and class
-- are copied in when a row is made, so Student Affairs can list the notes of the whole school without opening each student.
CREATE TABLE IF NOT EXISTS `khotwa_emergency_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`student_name` text NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`parent_phone` text NOT NULL,
	`name` text NOT NULL,
	`relation` text NOT NULL,
	`relation_text` text DEFAULT '' NOT NULL,
	`phone` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `khotwa_emergency_contacts_relation_check` CHECK(`relation` IN ('father','mother','brother','sister','grandfather','grandmother','uncle','aunt','driver','other'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_emergency_contacts_child_idx` ON `khotwa_emergency_contacts` (`school_id`,`student_id`,`phone`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_emergency_contacts_parent_idx` ON `khotwa_emergency_contacts` (`parent_phone`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_parent_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`student_name` text NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`parent_phone` text NOT NULL,
	`category` text NOT NULL,
	`note` text NOT NULL,
	`share_cafeteria` integer DEFAULT 0 NOT NULL,
	`seen_at` text DEFAULT '' NOT NULL,
	`seen_by_name` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `khotwa_parent_notes_category_check` CHECK(`category` IN ('health','allergy','diet','mental','learning','social','family','other')),
	CONSTRAINT `khotwa_parent_notes_share_check` CHECK(`share_cafeteria` IN (0,1))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_parent_notes_child_idx` ON `khotwa_parent_notes` (`school_id`,`student_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_parent_notes_unseen_idx` ON `khotwa_parent_notes` (`school_id`,`seen_at`,`updated_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_parent_notes_parent_idx` ON `khotwa_parent_notes` (`parent_phone`,`created_at`);
