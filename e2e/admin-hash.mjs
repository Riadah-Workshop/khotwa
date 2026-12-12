// Prints the KHOTWA_ADMIN_PASSWORD_HASH record for a password given in the PASSWORD environment variable (CI only: the browser tests sign in
// as the system administrator of a throwaway container). Same format as lib/account-security.ts: pbkdf2-sha256$240000$salt$hash.
import {pbkdf2Sync, randomBytes} from 'node:crypto';
const password = process.env.PASSWORD;
if (!password || password.length < 12) { console.error('PASSWORD must be set and at least 12 characters'); process.exit(1); }
const salt = randomBytes(16);
console.log(`pbkdf2-sha256$240000$${salt.toString('base64url')}$${pbkdf2Sync(password, salt, 240000, 32, 'sha256').toString('base64url')}`);
