// The student list as a PDF table (see docs/STUDENT-IMPORT-EXPORT.md). Pure and import-free: it draws on any object that has the few jsPDF
// methods below, so the tests can check the layout with a recorder and the screen gives it a real jsPDF document (app/student-transfer.tsx).

export type PdfLike = {
  setFont(name: string): unknown;
  setFontSize(size: number): unknown;
  setTextColor(r: number, g?: number, b?: number): unknown;
  setFillColor(r: number, g?: number, b?: number): unknown;
  setDrawColor(r: number, g?: number, b?: number): unknown;
  setLineWidth(width: number): unknown;
  rect(x: number, y: number, w: number, h: number, style?: string): unknown;
  line(x1: number, y1: number, x2: number, y2: number): unknown;
  text(text: string | string[], x: number, y: number, options?: {align?: 'left' | 'right' | 'center'}): unknown;
  addPage(): unknown;
  splitTextToSize(text: string, width: number): string[];
  getTextWidth(text: string): number;
};
export type PdfOptions = {
  language: 'ar' | 'en';
  title: string;
  /** The school name, the scope ("all", "Grade 4 / A") and the date, shown under the title. */
  subtitle: string;
  page: {width: number; height: number};
  /** Per-column share of the width, in the order of the heading row. */
  weights: number[];
  /** The "page 1 of 3" words. */
  pageWord: string;
  ofWord: string;
};
export const PDF_LAYOUT = {margin: 12, top: 34, bottom: 14, rowHeight: 8, headRowHeight: 9, maxLines: 2, minFont: 7, font: 9} as const;

/** What fits: at most `maxLines` lines of `width` mm, the last one shortened with "…" when there is more. */
export function fitLines(doc: PdfLike, text: string, width: number, maxLines: number): string[] {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!value) return [];
  const lines = doc.splitTextToSize(value, width).filter((line) => line !== '');
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && doc.getTextWidth(`${last}…`) > width) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

/** How many students one page holds below the title (the first page) and below the heading (the next ones). */
export function rowsPerPage(pageHeight: number, first: boolean, rowHeight: number = PDF_LAYOUT.rowHeight): number {
  const start = first ? PDF_LAYOUT.top : PDF_LAYOUT.margin + 4;
  return Math.max(1, Math.floor((pageHeight - PDF_LAYOUT.bottom - start - PDF_LAYOUT.headRowHeight) / rowHeight));
}
/** The pages a table needs: how many rows each one carries. */
export function pageSizes(total: number, pageHeight: number, rowHeight: number = PDF_LAYOUT.rowHeight): number[] {
  const sizes: number[] = [];
  let left = total, first = true;
  while (left > 0) {
    const take = Math.min(left, rowsPerPage(pageHeight, first, rowHeight));
    sizes.push(take);
    left -= take;
    first = false;
  }
  return sizes.length ? sizes : [0];
}

/** rows[0] is the heading. Arabic is laid out right to left (the first column is at the right edge). Returns the number of pages. */
export function drawStudentsPdf(doc: PdfLike, rows: readonly (readonly string[])[], options: PdfOptions): number {
  const {margin, top, headRowHeight, maxLines} = PDF_LAYOUT;
  const rtl = options.language === 'ar';
  const heading = rows[0] ?? [];
  const body = rows.slice(1);
  const columns = heading.length;
  const usable = options.page.width - margin * 2;
  const total = options.weights.slice(0, columns).reduce((a, b) => a + b, 0) || 1;
  const widths = Array.from({length: columns}, (_, i) => ((options.weights[i] ?? 10) / total) * usable);
  // The notes column (the last wide one) may take two lines; everything else keeps one line and shrinks a little before it is cut.
  const rowHeight = widths.some((w) => w > 45) && columns > 6 ? 10 : PDF_LAYOUT.rowHeight;
  const edges: {left: number; width: number}[] = [];
  let cursor = rtl ? options.page.width - margin : margin;
  for (const width of widths) {
    if (rtl) { cursor -= width; edges.push({left: cursor, width}); } else { edges.push({left: cursor, width}); cursor += width; }
  }
  const sizes = pageSizes(body.length, options.page.height, rowHeight);
  const pages = sizes.length;
  const align = rtl ? 'right' : 'left';
  const cellX = (i: number) => (rtl ? edges[i].left + edges[i].width - 1.6 : edges[i].left + 1.6);

  const footer = (page: number) => {
    doc.setFont('Arabic'); doc.setFontSize(8); doc.setTextColor(110, 110, 110);
    const label = `${options.pageWord} ${page} ${options.ofWord} ${pages}`;
    doc.text(label, options.page.width / 2, options.page.height - 7, {align: 'center'});
  };
  const drawHeading = (y: number) => {
    doc.setFillColor(227, 240, 234); doc.rect(margin, y, usable, headRowHeight, 'F');
    doc.setDrawColor(150, 170, 160); doc.setLineWidth(0.3); doc.line(margin, y + headRowHeight, margin + usable, y + headRowHeight);
    doc.setFont('Arabic'); doc.setFontSize(PDF_LAYOUT.font + 1); doc.setTextColor(20, 60, 45);
    heading.forEach((cell, i) => doc.text(fitLines(doc, cell, edges[i].width - 3.2, 1), cellX(i), y + 6, {align}));
  };

  let at = 0;
  sizes.forEach((count, page) => {
    if (page) doc.addPage();
    let y: number;
    if (page === 0) {
      doc.setFont('Arabic'); doc.setTextColor(25, 25, 25); doc.setFontSize(16);
      doc.text(fitLines(doc, options.title, usable, 1), rtl ? options.page.width - margin : margin, margin + 8, {align});
      doc.setFontSize(9.5); doc.setTextColor(90, 90, 90);
      doc.text(fitLines(doc, options.subtitle, usable, 1), rtl ? options.page.width - margin : margin, margin + 15, {align});
      y = top - 4;
    } else {
      y = margin + 4;
    }
    drawHeading(y);
    y += headRowHeight;
    for (let r = 0; r < count; r++, at++) {
      const row = body[at];
      if (r % 2 === 1) { doc.setFillColor(247, 249, 248); doc.rect(margin, y, usable, rowHeight, 'F'); }
      doc.setFont('Arabic'); doc.setTextColor(30, 30, 30);
      row.forEach((cell, i) => {
        const room = edges[i].width - 3.2;
        let size: number = PDF_LAYOUT.font;
        doc.setFontSize(size);
        // A long value shrinks first (down to 7 pt), and is cut with "…" only if it still does not fit.
        const limit = rowHeight > PDF_LAYOUT.rowHeight && widths[i] > 45 ? maxLines : 1;
        while (size > PDF_LAYOUT.minFont && doc.getTextWidth(String(cell)) > room * limit) { size -= 0.5; doc.setFontSize(size); }
        const lines = fitLines(doc, cell, room, limit);
        if (lines.length) doc.text(lines, cellX(i), y + (limit > 1 && lines.length > 1 ? 4.2 : 5.4), {align});
      });
      y += rowHeight;
    }
    doc.setDrawColor(200, 210, 205); doc.setLineWidth(0.2); doc.line(margin, y, margin + usable, y);
    footer(page + 1);
  });
  return pages;
}
