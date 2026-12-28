-- A parent's optional e-mail, used only to get back into the account («نسيت كلمة المرور») and for security notices. Additive: nothing existing is changed.
--
-- A parent is known by a mobile number (khotwa_parent_identities.phone). Until now nothing else was kept, so a parent who forgot the password had to
-- ask the school. The parent may now add an e-mail from the portal; it counts only after the parent opens the link mailed to that address
-- (email_verified_at), and an address belongs to one parent at most (the unique index). Nothing is changed for a parent who adds none.
--
-- khotwa_parent_email_changes: the link that confirms an address (only the SHA-256 of a random 256-bit token is kept; it lasts 30 minutes and works once).
-- khotwa_parent_resets: the «forgot password» link, same shape as the other reset links (khotwa_password_resets, khotwa_admin_resets, fushati_password_resets).
--   credential_version is the identity's session_version when the link was made, and email the address it went to, so a later password change, a
--   reset by the school, «sign out everywhere» or a change or removal of the address makes an older link worthless.
-- Both tables are emptied by the code that deletes the parent's account (app/api/admin delete-parent).
ALTER TABLE khotwa_parent_identities ADD COLUMN email TEXT;
--> statement-breakpoint
ALTER TABLE khotwa_parent_identities ADD COLUMN email_verified_at TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `khotwa_parent_identities_email_idx` ON `khotwa_parent_identities` (`email`) WHERE `email` IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_parent_email_changes` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`phone` text NOT NULL,
	`new_email` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_parent_email_changes_phone_idx` ON `khotwa_parent_email_changes` (`phone`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_parent_resets` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`phone` text NOT NULL,
	`email` text NOT NULL,
	`credential_version` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` text NOT NULL,
	`used_at` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_parent_resets_phone_idx` ON `khotwa_parent_resets` (`phone`);
