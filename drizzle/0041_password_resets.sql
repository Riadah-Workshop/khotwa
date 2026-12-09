-- Self-service password reset («نسيت كلمة المرور») for the accounts that sign in with an e-mail: Student Affairs agent, school manager
-- and absence officer (all rows of khotwa_accounts). Additive: nothing existing is changed.
--
-- A reset link carries a random 256-bit token; only its SHA-256 is stored, it lasts 30 minutes and works once. Asking again replaces
-- the older link. khotwa_reset_limits counts requests per e-mail and per network source in an hour, so the form cannot be used to
-- flood someone's inbox; the answer the person sees is the same whether or not the address is registered.
CREATE TABLE IF NOT EXISTS `khotwa_password_resets` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL REFERENCES `khotwa_accounts`(`id`),
	`expires_at` integer NOT NULL,
	`created_at` text NOT NULL,
	`used_at` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `khotwa_password_resets_account_idx` ON `khotwa_password_resets` (`account_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `khotwa_reset_limits` (
	`id` text PRIMARY KEY NOT NULL,
	`window_start` integer NOT NULL,
	`requests` integer NOT NULL
);
