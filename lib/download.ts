// Saving a file from the browser, and quoting a CSV cell (group B3 of docs/DUPLICATES-AUDIT.md).
// About a dozen screens each built their own link-and-click, with different waits before the file was released
// (none, 1 s, 1.5 s, 10 s); one wait is used now, long enough for a large export on a slow phone.
//
// Not merged: `csvCell` of lib/table-file.ts (it turns CRLF into LF first, for spreadsheets), `csvCell` of app/manager/manager-logic.ts
// (numbers are written bare) and the report writer of lib/fushati/reports.ts (money and percent columns).

/** Starts the download of `blob` under `name`; the browser's object URL is released after ten seconds. */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Downloads `text` as a file. Put `\uFEFF` in front of CSV text that Excel must read as UTF-8. */
export function downloadText(name: string, text: string, type = 'application/json'): void {
  downloadBlob(new Blob([text], {type}), name);
}

/** One CSV cell: quoted, quotes doubled, and a leading `= + - @ tab CR` neutralised with an apostrophe so a spreadsheet never runs it as a formula. */
export const csvQuote = (value: string): string => '"' + (/^[=+@\-\t\r]/.test(value) ? "'" : '') + value.replace(/"/g, '""') + '"';
