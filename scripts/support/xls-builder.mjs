// Builds small Excel 97-2003 (.xls) files byte by byte, so a test can put a string exactly where a record ends, hide a sheet, protect a
// file or leave a stream in the "mini" area, none of which a spreadsheet program lets you choose. Written from the file format
// description (OLE2 compound file + BIFF8 records), separately from the reader in lib/table-file.ts. Test code only.

const u16 = (n) => [n & 255, (n >> 8) & 255];
const u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const f64 = (n) => { const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0, n, true); return [...new Uint8Array(v.buffer)]; };
const record = (type, data) => [...u16(type), ...u16(data.length), ...data];
const units = (text) => Array.from({length: text.length}, (_, i) => text.charCodeAt(i));
const encode = (list, wide) => (wide ? list.flatMap((u) => [u & 255, u >> 8]) : list);

export const BIFF = {EOF: 0x000a, BOF: 0x0809, CONTINUE: 0x003c, FORMULA: 0x0006, FILEPASS: 0x002f, BOUNDSHEET: 0x0085, MULRK: 0x00bd, SST: 0x00fc, LABELSST: 0x00fd, NUMBER: 0x0203, LABEL: 0x0204, BOOLERR: 0x0205, STRING: 0x0207, ROW: 0x0208, RK: 0x027e};

const bof = (kind, version = 0x0600) => record(BIFF.BOF, [...u16(version), ...u16(kind), ...u16(0x0dbb), ...u16(0x07cc), ...u32(0), ...u32(6)]);
const eof = () => record(BIFF.EOF, []);

/**
 * The shared strings as records. `shape[i]` says how string i is written:
 *   {at, wideAfter, wideFirst}  the record ends after `at` characters; the rest starts the next record, which begins with its own flags
 *                    byte (wide or not, which may differ from the first part)
 *   {between: true}  the record ends exactly after this string (no flags byte follows)
 *   {runs, phonetic} formatting runs (4 bytes each) and phonetic data (bytes) that come after the characters
 */
export function sstRecords(strings, shape = {}) {
  const records = [[...u32(strings.length), ...u32(strings.length)]];
  const add = (bytes) => records[records.length - 1].push(...bytes);
  strings.forEach((text, i) => {
    const list = units(text), how = shape[i] ?? {};
    const wide = how.wideFirst ?? list.some((u) => u > 255);
    add([...u16(list.length), (wide ? 1 : 0) | (how.runs ? 8 : 0) | (how.phonetic ? 4 : 0), ...(how.runs ? u16(how.runs) : []), ...(how.phonetic ? u32(how.phonetic) : [])]);
    if (how.at !== undefined) {
      add(encode(list.slice(0, how.at), wide));
      records.push([how.wideAfter ? 1 : 0]);
      add(encode(list.slice(how.at), how.wideAfter));
    } else add(encode(list, wide));
    if (how.runs) add(new Array(how.runs * 4).fill(7));
    if (how.phonetic) add(new Array(how.phonetic).fill(9));
    if (how.between) records.push([]);
  });
  return records.map((data, i) => record(i === 0 ? BIFF.SST : BIFF.CONTINUE, data));
}

/**
 * One workbook stream. sheets: [{name, hidden, kind, ops}]; an op is one of
 *   ['text', row, col, index]   a shared string (an index into `strings`)
 *   ['label', row, col, text]   text written in the cell itself
 *   ['number', row, col, n]     ['rk', row, col, raw32]     ['mulrk', row, firstCol, [raw32, ...]]
 *   ['formula', row, col, n]    ['formula-text', row, col, text, {continueAt}]    ['formula-bool', row, col, yes]
 *   ['bool', row, col, yes]     ['error', row, col]
 *   ['row', row, {hidden}]      ['raw', type, bytes]
 */
export function workbookStream({sheets, strings = [], shape = {}, protect = false, version = 0x0600}) {
  const sheetRecords = sheets.map((sheet) => {
    const out = [...bof(0x0010, version)];
    for (const op of sheet.ops ?? []) {
      const [kind, row, col, value, extra] = op;
      const head = [...u16(row), ...u16(col), ...u16(0)];
      if (kind === 'text') out.push(...record(BIFF.LABELSST, [...head, ...u32(value)]));
      else if (kind === 'label') { const list = units(value), wide = list.some((u) => u > 255); out.push(...record(BIFF.LABEL, [...head, ...u16(list.length), wide ? 1 : 0, ...encode(list, wide)])); }
      else if (kind === 'number') out.push(...record(BIFF.NUMBER, [...head, ...f64(value)]));
      else if (kind === 'rk') out.push(...record(BIFF.RK, [...head, ...u32(value)]));
      else if (kind === 'mulrk') out.push(...record(BIFF.MULRK, [...u16(row), ...u16(col), ...value.flatMap((raw) => [0, 0, ...u32(raw)]), ...u16(col + value.length - 1)]));
      else if (kind === 'formula') out.push(...record(BIFF.FORMULA, [...head, ...f64(value), 0, 0, 0, 0, 0, 0, 0, 0]));
      else if (kind === 'formula-bool') out.push(...record(BIFF.FORMULA, [...head, 1, 0, value ? 1 : 0, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 0, 0, 0, 0, 0]));
      else if (kind === 'formula-text') {
        out.push(...record(BIFF.FORMULA, [...head, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 0, 0, 0, 0, 0]));
        const list = units(value), wide = list.some((u) => u > 255), at = extra?.continueAt;
        if (at === undefined) out.push(...record(BIFF.STRING, [...u16(list.length), wide ? 1 : 0, ...encode(list, wide)]));
        else {
          out.push(...record(BIFF.STRING, [...u16(list.length), wide ? 1 : 0, ...encode(list.slice(0, at), wide)]));
          out.push(...record(BIFF.CONTINUE, [wide ? 1 : 0, ...encode(list.slice(at), wide)]));
        }
      } else if (kind === 'bool') out.push(...record(BIFF.BOOLERR, [...head, value ? 1 : 0, 0]));
      else if (kind === 'error') out.push(...record(BIFF.BOOLERR, [...head, 0x2a, 1]));
      else if (kind === 'row') out.push(...record(BIFF.ROW, [...u16(row), ...u16(0), ...u16(0), ...u16(255), ...u16(0), ...u16(0), ...u16(col?.hidden ? 0x20 : 0), ...u16(0)]));
      else if (kind === 'raw') out.push(...record(row, col));
      else throw new Error(`unknown op ${kind}`);
    }
    out.push(...eof());
    return out;
  });
  const globals = (offsets) => {
    const out = [...bof(0x0005, version)];
    if (protect) out.push(...record(BIFF.FILEPASS, [0, 0, 1, 0, 1, 0]));
    sheets.forEach((sheet, i) => {
      const list = units(sheet.name), wide = list.some((u) => u > 255);
      out.push(...record(BIFF.BOUNDSHEET, [...u32(offsets[i]), sheet.hidden ? 1 : 0, sheet.kind ?? 0, list.length, wide ? 1 : 0, ...encode(list, wide)]));
    });
    if (strings.length) for (const r of sstRecords(strings, shape)) out.push(...r);
    out.push(...eof());
    return out;
  };
  const size = globals(sheets.map(() => 0)).length;
  const offsets = [];
  let at = size;
  for (const part of sheetRecords) { offsets.push(at); at += part.length; }
  return new Uint8Array([...globals(offsets), ...sheetRecords.flat()]);
}

/** An OLE2 compound file holding the given streams (a small one is kept in the "mini stream", like Excel does for a tiny file). */
export function oleFile(streams) {
  const SECTOR = 512, MINI = 64, FREE = 0xffffffff, END = 0xfffffffe;
  const mini = streams.filter((s) => s.data.length < 4096), big = streams.filter((s) => s.data.length >= 4096);
  const miniData = [], miniFat = [], placed = new Map();
  for (const s of mini) {
    const count = Math.max(1, Math.ceil(s.data.length / MINI)), first = miniFat.length;
    for (let i = 0; i < count; i++) miniFat.push(i === count - 1 ? END : first + i + 1);
    miniData.push(...s.data, ...new Array(count * MINI - s.data.length).fill(0));
    placed.set(s, {start: first, size: s.data.length});
  }
  const containerSectors = Math.ceil(miniData.length / SECTOR);
  const fat = [0xfffffffd, END];
  const miniFatSector = miniFat.length ? fat.length : -1;
  if (miniFat.length) fat.push(END);
  const containerStart = containerSectors ? fat.length : END;
  for (let i = 0; i < containerSectors; i++) fat.push(i === containerSectors - 1 ? END : fat.length + 1);
  for (const s of big) {
    const count = Math.ceil(s.data.length / SECTOR), first = fat.length;
    for (let i = 0; i < count; i++) fat.push(i === count - 1 ? END : first + i + 1);
    placed.set(s, {start: first, size: s.data.length});
  }
  if (fat.length > 128) throw new Error('the test builder holds up to 64 KB');
  while (fat.length < 128) fat.push(FREE);

  const entry = (name, type, left, right, child, start, size) => {
    const out = new Array(128).fill(0), nameUnits = units(name);
    nameUnits.forEach((u, i) => { out[i * 2] = u & 255; out[i * 2 + 1] = u >> 8; });
    out[64] = ((nameUnits.length + 1) * 2) & 255; out[66] = type; out[67] = 1;
    out.splice(68, 12, ...u32(left), ...u32(right), ...u32(child));
    out.splice(116, 8, ...u32(start), ...u32(size));
    return out;
  };
  const dir = [entry('Root Entry', 5, FREE, FREE, streams.length ? 1 : FREE, containerStart, miniData.length)];
  streams.forEach((s, i) => dir.push(entry(s.name, 2, FREE, i + 1 < streams.length ? i + 2 : FREE, FREE, placed.get(s).start, placed.get(s).size)));
  while (dir.length < 4) dir.push(new Array(128).fill(0));
  if (dir.length > 4) throw new Error('the test builder holds up to 3 streams');

  const header = new Array(SECTOR).fill(0);
  header.splice(0, 8, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
  header.splice(0x18, 10, ...u16(0x3e), ...u16(3), ...u16(0xfffe), ...u16(9), ...u16(6));
  header.splice(0x2c, 4, ...u32(1));
  header.splice(0x30, 4, ...u32(1));
  header.splice(0x38, 4, ...u32(4096));
  header.splice(0x3c, 8, ...u32(miniFatSector >= 0 ? miniFatSector : END), ...u32(miniFat.length ? 1 : 0));
  header.splice(0x44, 8, ...u32(END), ...u32(0));
  for (let i = 0; i < 109; i++) header.splice(0x4c + i * 4, 4, ...u32(i === 0 ? 0 : FREE));

  const sectors = [fat.flatMap(u32), dir.flat()];
  if (miniFat.length) { const table = [...miniFat]; while (table.length < 128) table.push(FREE); sectors.push(table.flatMap(u32)); }
  if (containerSectors) { const padded = [...miniData]; while (padded.length < containerSectors * SECTOR) padded.push(0); sectors.push(padded); }
  for (const s of big) { const padded = [...s.data]; while (padded.length % SECTOR) padded.push(0); sectors.push(padded); }
  return new Uint8Array([...header, ...sectors.flat()]);
}

/** A whole .xls file with one "Workbook" stream. */
export const xlsFile = (options) => oleFile([{name: 'Workbook', data: workbookStream(options)}]);
