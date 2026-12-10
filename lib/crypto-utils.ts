// Small encoding and comparison helpers for the sign-in, invitation and backup code (group B6 of docs/DUPLICATES-AUDIT.md).
// They were copied into eight modules; every copy that did exactly this now imports it, so the output is the same bytes.
//
// Not merged: `b64` of lib/hostinger-smtp.ts (plain base64 in chunks, for the mail protocol).

/** Lower-case hexadecimal, two characters per byte. */
export const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** URL-safe base64 without padding (`-` and `_`, no `=`), as used in session cookies and password hashes. */
export const base64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

/** The bytes of a URL-safe base64 string, or null when it is not valid base64url. */
export const fromBase64Url = (value: string): Uint8Array | null => {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};

/** Compares two secrets without stopping at the first difference, so the time taken does not say how much matched. */
export function equalSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
