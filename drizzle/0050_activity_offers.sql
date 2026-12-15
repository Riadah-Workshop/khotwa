-- Activity approvals ("موافقة الأنشطة والرحلات"): Student Affairs sends a trip, project or activity that is already on the school's list
-- (school_trips) to the parents of the children on it, with what a parent needs to decide: the price, where, when, who goes with the children,
-- what to bring and how to pay. Each parent gets a notification and accepts or declines for his own child; a decline says why (the price, the kind
-- of activity, or something else). The answer is written back to the school's own list (school_trip_students.response, source 'app'), so the
-- paper form and the app end in the same place (lib/activity-offers.ts, app/api/activity-offers, app/api/parent/activities, docs/ACTIVITY-APPROVALS.md).
--
-- Two global tables keyed by school_id, like the leave requests and absence notices: a parent has children in several schools and no per-school
-- table has to be created for schools that already exist. The details a parent sees are copied from the trip when it is sent, so the offer stays
-- as the parent saw it if the trip is edited later. Deleting a school or a student deletes the rows here.
CREATE TABLE IF NOT EXISTS `khotwa_activity_offers` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`trip_id` text NOT NULL,
	`kind` text DEFAULT 'trip' NOT NULL,
	`title` text NOT NULL,
	`destination` text DEFAULT '' NOT NULL,
	`event_date` text NOT NULL,
	`meeting_time` text DEFAULT '' NOT NULL,
	`departure_time` text DEFAULT '' NOT NULL,
	`return_time` text DEFAULT '' NOT NULL,
	`supervisor` text DEFAULT '' NOT NULL,
	`details` text DEFAULT '' NOT NULL,
	`bring` text DEFAULT '' NOT NULL,
	`price_halalas` integer DEFAULT 0 NOT NULL,
	`payment_note` text DEFAULT '' NOT NULL,
	`reply_by` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`sent_by_name` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`cancelled_at` text DEFAULT '' NOT NULL,
	`reminded_at` text DEFAULT '' NOT NULL,
	CONSTRAINT `khotwa_activity_offers_status_check` CHECK(`status` IN ('open','cancelled')),
	CONSTRAINT `khotwa_activity_offers_kind_check` CHECK(`kind` IN ('trip','project','activity')),
	CONSTRAINT `khotwa_activity_offers_price_check` CHECK(`price_halalas` >= 0 AND `price_halalas` <= 500000),
	CONSTRAINT `khotwa_activity_offers_day_check` CHECK(`event_date` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_activity_offers_school_idx` ON `khotwa_activity_offers` (`school_id`,`status`,`event_date`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_activity_offers_open_idx` ON `khotwa_activity_offers` (`school_id`,`trip_id`) WHERE `status` = 'open';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_activity_answers` (
	`id` text PRIMARY KEY NOT NULL,
	`offer_id` text NOT NULL,
	`school_id` text NOT NULL,
	`trip_id` text NOT NULL,
	`student_id` text NOT NULL,
	`student_name` text NOT NULL,
	`grade` text DEFAULT '' NOT NULL,
	`classroom` text DEFAULT '' NOT NULL,
	`parent_phone` text NOT NULL,
	`answer` text DEFAULT 'pending' NOT NULL,
	`decline_kind` text DEFAULT '' NOT NULL,
	`decline_note` text DEFAULT '' NOT NULL,
	`answered_at` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `khotwa_activity_answers_answer_check` CHECK(`answer` IN ('pending','approved','declined')),
	CONSTRAINT `khotwa_activity_answers_decline_check` CHECK(`decline_kind` IN ('','price','type','other'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_activity_answers_child_idx` ON `khotwa_activity_answers` (`offer_id`,`student_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_activity_answers_parent_idx` ON `khotwa_activity_answers` (`parent_phone`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_activity_answers_school_idx` ON `khotwa_activity_answers` (`school_id`,`student_id`);
