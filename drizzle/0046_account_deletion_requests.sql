-- «حذف الحساب»: a signed-in person asks for their own account to be deleted (Apple guideline 5.1.1(v), Google Play's account-deletion
-- rule, and the Saudi PDPL right to erasure). Accounts here belong to the school, so the request goes to the system administrator, who
-- deletes or switches off the account with the existing tools and marks the request done or declined (lib/account-lifecycle.ts).
-- Additive: nothing existing is changed.
--
-- The row keeps the name and contact the person had when they asked (contact_email for staff, contact_phone for a parent), because the
-- account itself may be gone by the time the request is answered. At most one open request per account.
CREATE TABLE IF NOT EXISTS `khotwa_account_deletion_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`account_key` text NOT NULL,
	`role` text NOT NULL CHECK (`role` IN ('manager','deputy','absence_officer','parent','fushati_admin','fushati_agent')),
	`school_id` text NOT NULL DEFAULT '',
	`full_name` text NOT NULL DEFAULT '',
	`contact_email` text NOT NULL DEFAULT '',
	`contact_phone` text NOT NULL DEFAULT '',
	`reason` text NOT NULL DEFAULT '',
	`channel` text NOT NULL DEFAULT 'web',
	`status` text NOT NULL DEFAULT 'pending' CHECK (`status` IN ('pending','completed','declined','cancelled')),
	`requested_at` text NOT NULL,
	`resolved_at` text,
	`resolved_by` text NOT NULL DEFAULT '',
	`note` text NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_account_deletion_one_open` ON `khotwa_account_deletion_requests` (`account_key`) WHERE `status` = 'pending';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_account_deletion_status_idx` ON `khotwa_account_deletion_requests` (`status`, `requested_at`);
