// The "Switch page" link of the sign-in gateway.
//
// One person can hold more than one account that opens with the same details (for example a parent who is also
// cafeteria staff). When that happens the gateway (lib/standalone-auth.ts) sets this small marker cookie next to its
// signed list of pages, and the link in the corner (app/portal-switch.tsx) shows itself. The marker holds NO secret and
// grants nothing: it only says "this browser has more than one page to choose from". The gateway page checks everything
// again, from the signed list and the database, before it opens a page.
export const PORTAL_MARKER_COOKIE = 'khotwa_portals';

/** True when a `document.cookie` string carries the marker. */
export function hasPortalMarker(cookie: string): boolean {
  return cookie.split(';').some((part) => part.trim() === `${PORTAL_MARKER_COOKIE}=1`);
}
