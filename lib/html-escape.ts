// HTML escaping for the pages and e-mails the server builds as strings (group B4 of docs/DUPLICATES-AUDIT.md).
// Four modules each carried this one-liner (`escapeAuthHtml`, `safeHtml`, two `escapeHtml`); they now share it.
// lib/table-file.ts has its own, which leaves the apostrophe alone (it escapes for table cells, not for attributes): not merged.

const ENTITIES: Record<string, string> = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};

/** `& < > " '` become entities, so the text is safe inside an element and inside a quoted attribute. */
export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ENTITIES[char] || '');
