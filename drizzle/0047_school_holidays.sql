-- School holidays: the days when schools are closed besides Friday and Saturday (lib/school-calendar.ts, docs/LEAVE-REQUESTS.md).
--
-- A parent's leave request is taken only on a school day and only for a school day, so the platform keeps the list of holidays: National Day,
-- the autumn and mid-year breaks, Founding Day, Eid al-Fitr and Eid al-Adha, and the summer. One platform-wide table (the Ministry's calendar is
-- the same for every school); the platform administrator adds, changes and removes rows in the administration console. A holiday is its first
-- day, its last day and everything between (a single day has the same date in both).
--
-- Seeded with the Ministry of Education's calendar for 1448 AH (2026-2027), from the dates published for the school year. The regional extra
-- days off (set by each education department) are not included: add them in the console. Run again, it adds nothing (fixed ids, INSERT OR IGNORE).
CREATE TABLE IF NOT EXISTS `khotwa_holidays` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_en` text DEFAULT '' NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `khotwa_holidays_dates_check` CHECK(`start_date` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND `end_date` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND `end_date` >= `start_date`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_holidays_dates_idx` ON `khotwa_holidays` (`start_date`,`end_date`);
--> statement-breakpoint
INSERT OR IGNORE INTO `khotwa_holidays` (`id`,`name`,`name_en`,`start_date`,`end_date`,`created_at`,`updated_at`) VALUES
	('moe-1448-national-day','إجازة اليوم الوطني','National Day holiday','2026-09-23','2026-09-26','2026-12-14T00:00:00.000Z','2026-12-14T00:00:00.000Z'),
	('moe-1448-autumn','إجازة الخريف','Autumn break','2026-11-20','2026-11-28','2026-12-14T00:00:00.000Z','2026-12-14T00:00:00.000Z'),
	('moe-1448-mid-year','إجازة منتصف العام الدراسي','Mid-year break','2027-01-08','2027-01-16','2026-12-14T00:00:00.000Z','2026-12-14T00:00:00.000Z'),
	('moe-1448-founding-day','إجازة يوم التأسيس','Founding Day holiday','2027-02-19','2027-02-22','2026-12-14T00:00:00.000Z','2026-12-14T00:00:00.000Z'),
	('moe-1448-eid-al-fitr','إجازة عيد الفطر','Eid al-Fitr break','2027-02-26','2027-03-13','2026-12-14T00:00:00.000Z','2026-12-14T00:00:00.000Z'),
	('moe-1448-eid-al-adha','إجازة عيد الأضحى','Eid al-Adha break','2027-05-07','2027-05-22','2026-12-14T00:00:00.000Z','2026-12-14T00:00:00.000Z'),
	('moe-1448-summer','إجازة نهاية العام الدراسي','End-of-year break','2027-06-25','2027-08-21','2026-12-14T00:00:00.000Z','2026-12-14T00:00:00.000Z');
