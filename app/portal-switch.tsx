'use client';
// "Switch page": a small link in the corner, shown only when the details a person signed in with open more than one page
// (for example a parent who is also cafeteria staff). It goes to the gateway page (/gateway), which lists the pages and
// opens the one chosen, without asking for the password again. The cookie it reads is a plain marker set by the gateway
// (lib/portal-switch.ts); it holds no secret, and the gateway checks everything again before it opens a page.
import {useSyncExternalStore} from 'react';
import {hasPortalMarker} from '../lib/portal-switch';
import './portal-switch.css';

const subscribe = () => () => {};

export default function PortalSwitch() {
  // The server (and the first paint) show nothing; the browser then reads the marker, so there is no mismatch to repair.
  const visible = useSyncExternalStore(subscribe, () => hasPortalMarker(document.cookie), () => false);
  if (!visible) return null;
  return (
    <a className="portal-switch no-print" href="/gateway" aria-label="تبديل الصفحة — Switch page">
      <span aria-hidden="true">⇄</span>
      <span>تبديل الصفحة · Switch page</span>
    </a>
  );
}
