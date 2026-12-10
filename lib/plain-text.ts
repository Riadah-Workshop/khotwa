// Plain text from a form field (group B8 of docs/DUPLICATES-AUDIT.md). The leave-request reason and the notification
// title/body were cleaned by two identical functions (`cleanLeaveText`, `cleanText`); both names now point here.
// `cleanText` of lib/app-report.ts also removes web addresses, so it is a different function and stays.
// No imports, so scripts can load this file on its own.

/** Plain text only: control characters and direction marks go, line breaks stay, runs of blank lines collapse, ends are trimmed. */
export function cleanPlainText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‎‏‪-‮⁦-⁩]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}
