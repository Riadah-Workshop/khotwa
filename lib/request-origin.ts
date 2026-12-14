/**
 * CSRF origin validation for school-data mutations behind a TLS proxy.
 * In Coolify, the URL received by the Worker can be http://127.0.0.1 while
 * the browser sends Origin: https://khotwa-ksa.com. Accept ONLY explicitly
 * configured HTTPS public origins, not arbitrary Host/X-Forwarded-* headers.
 *
 * This function does not replace authentication, authorization or rate limits.
 */

/**
 * «ios/1.0.0» or «android/1.0.0» from the X-Khotwa-App header; anything else is not the app. The native app names itself with it on every call
 * (sign-in already relies on it). A web page cannot add this header to a cross-site request without a CORS preflight, which this server never answers.
 */
export function nativeAppClient(request: Request): string | null {
  const value = request.headers.get('x-khotwa-app') || '';
  return /^(ios|android)\/\d{1,3}(?:\.\d{1,3}){1,3}$/.test(value) ? value : null;
}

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
  // A browser always sends Origin on a cross-site write, so a write without one is not a browser forgery. The app's calls reach this server
  // without the Origin header it sets (the same write from a browser passes), so the app is recognised by its own header instead. An Origin that
  // IS sent is still judged below, app or not, and a request marked cross-site is refused above.
  if (!supplied) return allowMissingOrigin || nativeAppClient(request) ? null : 'no_origin';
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
