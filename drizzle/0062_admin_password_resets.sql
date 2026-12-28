-- «نسيت كلمة المرور» for the system administrator. Additive: nothing existing is changed.
--
-- The administrator's e-mail and password hash live in the server settings, or in khotwa_admin_credentials once changed in the console, so
-- his reset link cannot point at a khotwa_accounts row like the other accounts' (khotwa_password_resets, migration 0041). This table keeps
-- his link the same way: only the SHA-256 of a random 256-bit token, 30 minutes, once. credential_version is the administrator's
-- session_version at the time the link was made: any later change of his credentials (a console change, another reset) makes an older link
-- worthless. Asking again replaces the older link; the requests are counted in khotwa_reset_limits like everybody else's.
CREATE TABLE IF NOT EXISTS `khotwa_admin_resets` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`credential_version` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` text NOT NULL,
	`used_at` text
);
