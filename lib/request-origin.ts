/**
 * CSRF origin validation for school-data mutations behind a TLS proxy.
 * In Coolify, the URL received by the Worker can be http://127.0.0.1 while
 * the browser sends Origin: https://khotwa-ksa.com. Accept ONLY explicitly
 * configured HTTPS public origins, not arbitrary Host/X-Forwarded-* headers.
 *
 * This function does not replace authentication, authorization or rate limits.
 */

/** Why an origin check said no. Only for logs and diagnostics: the rule itself is `originRefusal(...) === null`. */
export type OriginRefusal = 'cross_site' | 'no_origin' | 'bad_origin' | 'origin_not_allowed';

/** The reason the request fails the origin check, or null when it passes. `trustedBrowserOrigin` is exactly `originRefusal(...) === null`. */
export function originRefusal(
  request: Request,
  publicOrigins: string | undefined,
  allowMissingOrigin = false,
): OriginRefusal | null {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return 'cross_site';
  const supplied = request.headers.get('origin');
  if (!supplied) return allowMissingOrigin ? null : 'no_origin';
  try {
    const origin = new URL(supplied);
    // Reject opaque origins, added paths, credentials, malformed ports, etc.
    if ((origin.protocol !== 'https:' && origin.protocol !== 'http:') || origin.origin !== supplied) return 'bad_origin';
    if (origin.origin === new URL(request.url).origin) return null;
    const listed = (publicOrigins || '').split(',').some((configured) => {
      try {
        const allowed = new URL(configured.trim());
        return allowed.protocol === 'https:' &&
          allowed.origin === configured.trim() &&
          allowed.origin === origin.origin;
      } catch { return false; }
    });
    return listed ? null : 'origin_not_allowed';
  } catch { return 'bad_origin'; }
}

export function trustedBrowserOrigin(
  request: Request,
  publicOrigins: string | undefined,
  allowMissingOrigin = false,
): boolean {
  return originRefusal(request, publicOrigins, allowMissingOrigin) === null;
}
