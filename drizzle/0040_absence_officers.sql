-- Absence officers ("مسؤول الغياب"): a school account that may only mark students absent, present or late for today and take the Noor
-- absence list (lib/absence-officer.ts, app/api/absence-officer, docs/ABSENCE-OFFICER.md).
--
-- Like khotwa_manager_accounts this is an additive mapping: the person signs in through the ordinary account and invitation lifecycle
-- (khotwa_accounts), and a row here makes that account an absence officer instead of a Student Affairs Agent. Nothing in khotwa_accounts
-- is rebuilt or changed. Who gave the permission is kept for the record.
CREATE TABLE IF NOT EXISTS `khotwa_absence_officer_accounts` (
	`account_id` text PRIMARY KEY NOT NULL REFERENCES `khotwa_accounts`(`id`),
	`school_id` text NOT NULL,
	`granted_by` text DEFAULT '' NOT NULL,
	`granted_by_name` text DEFAULT '' NOT NULL,
	`granted_at` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_absence_officer_school_idx` ON `khotwa_absence_officer_accounts` (`school_id`);
