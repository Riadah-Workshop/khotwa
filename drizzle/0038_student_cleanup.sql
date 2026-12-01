-- Deleting students from the administrator console (docs/STUDENT-DELETE.md). Global tables keyed by school_id (like the visitor
-- portal and the cafeteria tables), so no per-school table has to be created for schools that already exist.
--
-- khotwa_student_origins: who added each student and from which import file, written from now on. A student with no row here was
-- added before this was recorded; it can still be found by its date and time. Rows go with the student, and with the school.
CREATE TABLE `khotwa_student_origins` (
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`source` text NOT NULL,
	`batch_id` text DEFAULT '' NOT NULL,
	`file_name` text DEFAULT '' NOT NULL,
	`actor_id` text DEFAULT '' NOT NULL,
	`actor_name` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`school_id`, `student_id`),
	CONSTRAINT `khotwa_student_origins_source_check` CHECK(`source` IN ('import','manual'))
);
--> statement-breakpoint
CREATE INDEX `khotwa_student_origins_batch_idx` ON `khotwa_student_origins` (`school_id`,`batch_id`);
--> statement-breakpoint
CREATE INDEX `khotwa_student_origins_actor_idx` ON `khotwa_student_origins` (`school_id`,`actor_id`);
--> statement-breakpoint
-- khotwa_student_trash: a deleted student and everything deleted with them (cases, attendance, ...), kept for 30 days so the
-- deletion can be undone. One row per student; `run_id` groups the students of one deletion. `snapshot` is JSON by table.
CREATE TABLE `khotwa_student_trash` (
	`run_id` text NOT NULL,
	`school_id` text NOT NULL,
	`student_id` text NOT NULL,
	`student_name` text DEFAULT '' NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`snapshot` text NOT NULL,
	`origin` text DEFAULT '' NOT NULL,
	`deleted_by` text DEFAULT '' NOT NULL,
	`deleted_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`restored_at` text DEFAULT '' NOT NULL,
	PRIMARY KEY(`run_id`, `student_id`)
);
--> statement-breakpoint
CREATE INDEX `khotwa_student_trash_school_idx` ON `khotwa_student_trash` (`school_id`,`deleted_at`);
--> statement-breakpoint
CREATE INDEX `khotwa_student_trash_expiry_idx` ON `khotwa_student_trash` (`expires_at`);
