-- «نسيت كلمة المرور» for the cafeteria (Fushati) administrator. Additive: nothing existing is changed.
--
-- Same shape as the other reset links (khotwa_password_resets, migration 0041; khotwa_admin_resets, 0062): only the SHA-256 of a random
-- 256-bit token is stored, it lasts 30 minutes and works once. credential_version is the administrator's session_version when the link was
-- made, so any later change of his credentials (a password change, «sign out everywhere», another reset) makes an older link worthless.
-- The link belongs to the user row; if the row is deleted its links go with it. Cafeteria agents (employees) are never given a link.
CREATE TABLE IF NOT EXISTS `fushati_password_resets` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL REFERENCES `fushati_users`(`id`) ON DELETE CASCADE,
	`credential_version` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` text NOT NULL,
	`used_at` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `fushati_password_resets_user_idx` ON `fushati_password_resets` (`user_id`);
