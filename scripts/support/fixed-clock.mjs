// Test-only: moves the clock to a chosen moment and lets it run from there, so a test that needs "a school day, inside school hours" gives the
// same answer on a Friday night as on a Monday morning. Import it FIRST, before anything that reads the time:
//
//   import {SCHOOL_MORNING} from './support/fixed-clock.mjs';
//
// The default is Monday 7 December 2026, 10:00 in Riyadh (07:00Z): a school day, two and a half hours into the school day. A test can pick
// another moment with `setClock('2026-12-11T07:00:00Z')` (a Friday); the clock runs on from there. Only `new Date()` and `Date.now()` are
// moved: a date built from a value (`new Date('2026-12-09')`) is untouched.
const RealDate = Date;
let offset = 0;
class MovedDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...args);
  }
  static now() { return RealDate.now() + offset; }
}
export const SCHOOL_MORNING = '2026-12-07T07:00:00Z';
export function setClock(iso) {
  offset = RealDate.parse(iso) - RealDate.now();
  globalThis.Date = MovedDate;
}
setClock(SCHOOL_MORNING);
