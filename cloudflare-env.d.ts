declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    KHOTWA_ADMIN_EMAIL?: string;
    KHOTWA_ADMIN_PASSWORD_HASH?: string;
    KHOTWA_SESSION_SECRET?: string;
    KHOTWA_PUBLIC_ORIGINS?: string;
    KHOTWA_APP_URL?: string;
    /** Comma-separated sign-in addresses whose display name shows as the school registrar (lib/registrar-name.ts). Unset = none. */
    KHOTWA_REGISTRAR_ALIAS_EMAILS?: string;
    /** Moyasar secret key (sk_test_… / sk_live_…) for online wallet top-ups. Absent = the online option is off (docs/ONLINE-TOPUP.md). */
    MOYASAR_SECRET_KEY?: string;
    RESEND_API_KEY?: string;
    KHOTWA_FROM_EMAIL?: string;
    KHOTWA_SMTP_HOST?: string;
    KHOTWA_SMTP_PORT?: string;
    KHOTWA_SMTP_USER?: string;
    KHOTWA_SMTP_PASSWORD?: string;
    KHOTWA_SMTP_RELAY_URL?: string;
    KHOTWA_SMTP_RELAY_TOKEN?: string;
    KHOTWA_PUSH_RELAY_URL?: string;
    /** «on» mails a notice when an account is opened in a browser or phone that had not opened it before (lib/signin-alerts.ts). Off when absent. */
    KHOTWA_SIGNIN_ALERTS?: string;
    RESEND_WEBHOOK_SECRET?: string;
  }
}
