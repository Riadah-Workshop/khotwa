// The period chosen on a student report screen, and the query that asks the server for it (lib/student-report-query.ts reads it back). Pure.
export type ReportKind = 'year' | 'term' | 'month' | 'week' | 'custom';
export type ReportPeriodState = {kind: ReportKind; term: number; offset: number; from: string; to: string};

export const REPORT_KINDS: readonly ReportKind[] = ['year', 'term', 'month', 'week', 'custom'];
export const DEFAULT_REPORT_PERIOD: ReportPeriodState = {kind: 'year', term: 0, offset: 0, from: '', to: ''};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What the screen can ask for now: a custom range needs both days in order. */
export function periodReady(state: ReportPeriodState): boolean {
  return state.kind !== 'custom' || (DAY.test(state.from) && DAY.test(state.to) && state.from <= state.to);
}

/** The query string of a period (no leading «?»). `term` 0 means «the current term», which the server works out. */
export function periodQuery(state: ReportPeriodState): string {
  const params = new URLSearchParams({kind: state.kind});
  if (state.kind === 'term' && state.term > 0) params.set('term', String(state.term));
  if ((state.kind === 'month' || state.kind === 'week') && state.offset < 0) params.set('offset', String(state.offset));
  if (state.kind === 'custom') { params.set('from', state.from); params.set('to', state.to); }
  return params.toString();
}

/** One step back or forward for a month or a week; never past the present one, never more than a year back for the screen. */
export function stepPeriod(state: ReportPeriodState, by: -1 | 1): ReportPeriodState {
  if (state.kind !== 'month' && state.kind !== 'week') return state;
  const limit = state.kind === 'month' ? -24 : -104;
  return {...state, offset: Math.max(limit, Math.min(0, state.offset + by))};
}
