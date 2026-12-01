// Reading and writing tables as files: CSV and Excel (.xlsx). Nothing but what the browser (and Node) already have: no library.
// Import-free so the screen, the tests and any route share it. See docs/STUDENT-IMPORT-EXPORT.md.

export type Table = string[][];

export const FILE_LIMITS = {
  /** The biggest file read. A school's student list is far smaller. */
  bytes: 10 * 1024 * 1024,
  rows: 5000,
  columns: 60,
  /** What an .xlsx may unpack to, so a small file cannot fill the memory ("zip bomb"). */
  unzipped: 40 * 1024 * 1024,
  cell: 3000,
} as const;

export type TableErrorCode = 'too_big' | 'empty' | 'pdf' | 'xls' | 'unsupported' | 'corrupt' | 'encrypted' | 'no_sheet';
export class TableFileError extends Error {
  code: TableErrorCode;
  constructor(code: TableErrorCode) {
    super(code);
    this.name = 'TableFileError';
    this.code = code;
  }
}

// ---- Text ---------------------------------------------------------------------------------------------------------------------

/** UTF-8 when it is valid UTF-8 (a BOM is dropped), UTF-16 with a BOM, otherwise Windows-1256: what Excel in Arabic writes as "CSV". */
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  try {
    const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  } catch {
    try { return new TextDecoder('windows-1256').decode(bytes); } catch { return new TextDecoder('latin1').decode(bytes); }
  }
}

// ---- CSV ----------------------------------------------------------------------------------------------------------------------

function delimiterOf(text: string): string {
  const counts: Record<string, number[]> = {',': [], ';': [], '\t': []};
  let line = 0, quoted = false, current: Record<string, number> = {',': 0, ';': 0, '\t': 0};
  for (let i = 0; i < text.length && line < 6; i++) {
    const char = text[i];
    if (char === '"') quoted = !quoted;
    else if (!quoted && char in current) current[char]++;
    else if (!quoted && char === '\n') {
      if (current[','] + current[';'] + current['\t'] > 0) for (const key of Object.keys(counts)) counts[key].push(current[key]);
      current = {',': 0, ';': 0, '\t': 0};
      line++;
    }
  }
  let best = ',', bestScore = 0;
  for (const [delimiter, list] of Object.entries(counts)) {
    if (!list.length || list.every((n) => n === 0)) continue;
    // A delimiter that appears the same number of times on every line is the one (a comma inside a name is not).
    const consistent = list.every((n) => n === list[0]) ? 1 : 0;
    const score = consistent * 1000 + Math.min(...list) * 10 + list.length;
    if (score > bestScore) { best = delimiter; bestScore = score; }
  }
  return best;
}

/** CSV with "quoted ""cells""", line breaks inside quotes, CRLF, and a comma, semicolon or tab as the separator. */
export function parseCsv(input: string, delimiter?: string): Table {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const sep = delimiter ?? delimiterOf(text);
  const rows: Table = [];
  let row: string[] = [], cell = '', quoted = false, any = false;
  const endCell = () => { row.push(cell); cell = ''; };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = []; any = false;
    if (rows.length > FILE_LIMITS.rows + 1) throw new TableFileError('too_big');
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += char;
    } else if (char === '"' && cell === '') { quoted = true; any = true; }
    else if (char === sep) { endCell(); any = true; }
    else if (char === '\r') { if (text[i + 1] === '\n') i++; endRow(); }
    else if (char === '\n') endRow();
    else { cell += char; any = true; }
  }
  if (any || cell !== '' || row.length) endRow();
  return normalize(rows);
}

/** A cell that a spreadsheet would run as a formula is written as text (leading apostrophe), the way the rest of the site's CSV files do. */
export function csvCell(value: string): string {
  const text = String(value ?? '').replace(/\r\n?/g, '\n');
  return `"${(/^[=+@\-\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
}
/** UTF-8 with a BOM, so Excel opens Arabic correctly. */
export function toCsv(rows: Table): string {
  return `﻿${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

// ---- ZIP (just enough for .xlsx) ------------------------------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

type ZipEntry = {name: string; method: number; crc: number; compressed: number; size: number; offset: number; flags: number};
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function zipEntries(bytes: Uint8Array): Map<string, ZipEntry> {
  const data = view(bytes);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (data.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new TableFileError('corrupt');
  const count = data.getUint16(eocd + 10, true), size = data.getUint32(eocd + 12, true), start = data.getUint32(eocd + 16, true);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) throw new TableFileError('unsupported'); // zip64
  if (start + size > bytes.length) throw new TableFileError('corrupt');
  const entries = new Map<string, ZipEntry>();
  let at = start;
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || data.getUint32(at, true) !== 0x02014b50) throw new TableFileError('corrupt');
    const flags = data.getUint16(at + 8, true), method = data.getUint16(at + 10, true), crc = data.getUint32(at + 16, true);
    const compressed = data.getUint32(at + 20, true), uncompressed = data.getUint32(at + 24, true);
    const nameLength = data.getUint16(at + 28, true), extraLength = data.getUint16(at + 30, true), commentLength = data.getUint16(at + 32, true);
    const offset = data.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)).replace(/\\/g, '/').replace(/^\/+/, '');
    entries.set(name, {name, method, crc, compressed, size: uncompressed, offset, flags});
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflate(compressed: Uint8Array, limit: number): Promise<Uint8Array> {
  const stream = new Blob([compressed as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) { await reader.cancel().catch(() => undefined); throw new TableFileError('too_big'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let position = 0;
  for (const chunk of chunks) { out.set(chunk, position); position += chunk.length; }
  return out;
}

class Zip {
  private bytes: Uint8Array;
  private entries: Map<string, ZipEntry>;
  private spent = 0;
  constructor(bytes: Uint8Array) { this.bytes = bytes; this.entries = zipEntries(bytes); }
  has(name: string) { return this.entries.has(name); }
  names() { return [...this.entries.keys()]; }
  async read(name: string): Promise<Uint8Array | null> {
    const entry = this.entries.get(name);
    if (!entry) return null;
    if (entry.flags & 1) throw new TableFileError('encrypted');
    if (entry.size > FILE_LIMITS.unzipped || this.spent + entry.size > FILE_LIMITS.unzipped) throw new TableFileError('too_big');
    const data = view(this.bytes);
    if (entry.offset + 30 > this.bytes.length || data.getUint32(entry.offset, true) !== 0x04034b50) throw new TableFileError('corrupt');
    const start = entry.offset + 30 + data.getUint16(entry.offset + 26, true) + data.getUint16(entry.offset + 28, true);
    if (start + entry.compressed > this.bytes.length) throw new TableFileError('corrupt');
    const packed = this.bytes.subarray(start, start + entry.compressed);
    let out: Uint8Array;
    if (entry.method === 0) out = packed;
    else if (entry.method === 8) {
      try { out = await inflate(packed, FILE_LIMITS.unzipped - this.spent); } catch (error) {
        if (error instanceof TableFileError) throw error;
        throw new TableFileError('corrupt');
      }
    } else throw new TableFileError('unsupported');
    if (out.length !== entry.size || crc32(out) !== entry.crc) throw new TableFileError('corrupt');
    this.spent += out.length;
    return out;
  }
  async text(name: string): Promise<string | null> {
    const bytes = await this.read(name);
    return bytes ? decodeText(bytes) : null;
  }
}

// ---- XLSX: reading --------------------------------------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[body] ?? whole;
  });
}
function attribute(attributes: string, name: string): string {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return match ? unescapeXml(match[1] ?? match[2] ?? '') : '';
}
/** The text of every <t> in a piece of XML, skipping phonetic hints (<rPh>): rich text is several runs. */
function textOf(xml: string): string {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  const pattern = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
  for (let match = pattern.exec(clean); match; match = pattern.exec(clean)) out += unescapeXml(match[1] ?? '');
  return out;
}
function sharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  const list: string[] = [];
  const pattern = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
  for (let match = pattern.exec(xml); match; match = pattern.exec(xml)) list.push(textOf(match[1] ?? ''));
  return list;
}
/** "AB12" -> 27 (the zero-based column). */
function columnIndex(reference: string): number {
  const letters = /^[A-Za-z]+/.exec(reference)?.[0].toUpperCase() ?? '';
  let n = 0;
  for (const char of letters) n = n * 26 + (char.charCodeAt(0) - 64);
  return n - 1;
}
/** Excel keeps numbers as text such as 5.01234567E8; written out as the plain digits a person typed. */
function numberText(value: string): string {
  const text = value.trim();
  if (!/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(text)) return text;
  if (!/[eE]/.test(text) && !text.includes('.')) return text;
  const n = Number(text);
  if (!Number.isFinite(n)) return text;
  return Number.isInteger(n) && Math.abs(n) < 1e21 ? String(n) : text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

function sheetTable(xml: string, strings: string[]): Table {
  const rows: Table = [];
  const rowPattern = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let nextRow = 0;
  for (let rowMatch = rowPattern.exec(xml); rowMatch; rowMatch = rowPattern.exec(xml)) {
    const declared = Number(attribute(rowMatch[1], 'r'));
    const rowIndex = Number.isInteger(declared) && declared > 0 ? declared - 1 : nextRow;
    nextRow = rowIndex + 1;
    if (rowIndex > FILE_LIMITS.rows) throw new TableFileError('too_big');
    if (!rowMatch[2]) continue;
    if (/\bhidden\s*=\s*["']?(1|true)/.test(rowMatch[1])) continue;
    const cells: string[] = [];
    let nextColumn = 0;
    const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    for (let cellMatch = cellPattern.exec(rowMatch[2]); cellMatch; cellMatch = cellPattern.exec(rowMatch[2])) {
      const reference = attribute(cellMatch[1], 'r');
      const column = reference ? columnIndex(reference) : nextColumn;
      nextColumn = column + 1;
      if (column < 0 || column >= FILE_LIMITS.columns) continue;
      const kind = attribute(cellMatch[1], 't');
      const body = cellMatch[2] ?? '';
      let value = '';
      if (kind === 'inlineStr') value = textOf(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
      else {
        const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (raw !== undefined) {
          const text = unescapeXml(raw);
          if (kind === 's') value = strings[Number(text)] ?? '';
          else if (kind === 'b') value = text === '1' ? 'TRUE' : 'FALSE';
          else if (kind === 'e') value = '';
          else if (kind === 'str') value = text;
          else value = numberText(text);
        }
      }
      while (cells.length <= column) cells.push('');
      cells[column] = value.length > FILE_LIMITS.cell ? value.slice(0, FILE_LIMITS.cell) : value;
    }
    while (rows.length < rowIndex) rows.push([]);
    rows[rowIndex] = cells;
  }
  return normalize(rows);
}

function resolveTarget(target: string): string {
  const clean = target.replace(/\\/g, '/');
  if (clean.startsWith('/')) return clean.replace(/^\/+/, '');
  const parts = `xl/${clean}`.split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

type XlsxSheet = {name: string; path: string; hidden: boolean};
async function xlsxParts(bytes: Uint8Array): Promise<{zip: Zip; strings: string[]; sheets: XlsxSheet[]}> {
  const zip = new Zip(bytes);
  if (!zip.has('xl/workbook.xml') && !zip.names().some((name) => name.startsWith('xl/worksheets/'))) throw new TableFileError('unsupported');
  const strings = sharedStrings(await zip.text('xl/sharedStrings.xml'));
  const sheets: XlsxSheet[] = [];
  const workbook = await zip.text('xl/workbook.xml');
  const rels = new Map<string, string>();
  const relsXml = await zip.text('xl/_rels/workbook.xml.rels');
  if (relsXml) {
    const pattern = /<Relationship\b([^>]*?)\/?>/g;
    for (let match = pattern.exec(relsXml); match; match = pattern.exec(relsXml)) rels.set(attribute(match[1], 'Id'), resolveTarget(attribute(match[1], 'Target')));
  }
  if (workbook) {
    const pattern = /<sheet\b([^>]*?)\/?>/g;
    for (let match = pattern.exec(workbook); match; match = pattern.exec(workbook)) {
      const id = attribute(match[1], 'r:id') || attribute(match[1], 'id');
      const path = rels.get(id);
      if (path) sheets.push({name: attribute(match[1], 'name'), path, hidden: /^(hidden|veryHidden)$/.test(attribute(match[1], 'state'))});
    }
  }
  if (!sheets.length) {
    for (const name of zip.names().filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort()) sheets.push({name, path: name, hidden: false});
  }
  if (!sheets.length) throw new TableFileError('no_sheet');
  return {zip, strings, sheets};
}
const hasData = (table: Table) => table.some((row) => row.some((cell) => cell.trim() !== ''));

/** The first visible sheet that has anything in it. */
export async function readXlsx(bytes: Uint8Array): Promise<Table> {
  const {zip, strings, sheets} = await xlsxParts(bytes);
  let first: Table | null = null;
  for (const sheet of [...sheets.filter((s) => !s.hidden), ...sheets.filter((s) => s.hidden)]) {
    const xml = await zip.text(sheet.path);
    // A sheet the workbook lists but the file does not hold is damage: reading the next sheet instead could return somebody else's data.
    if (xml === null) throw new TableFileError('corrupt');
    const table = sheetTable(xml, strings);
    first ??= table;
    if (hasData(table)) return table;
  }
  return first ?? [];
}

export type NamedSheet = {name: string; table: Table};
/** Every visible sheet that has anything in it, in the workbook's order (hidden sheets only when no visible one has data). */
export async function readXlsxSheets(bytes: Uint8Array): Promise<NamedSheet[]> {
  const {zip, strings, sheets} = await xlsxParts(bytes);
  const read = async (list: XlsxSheet[]): Promise<NamedSheet[]> => {
    const out: NamedSheet[] = [];
    for (const sheet of list) {
      const xml = await zip.text(sheet.path);
      if (xml === null) throw new TableFileError('corrupt');
      const table = sheetTable(xml, strings);
      if (hasData(table)) out.push({name: sheet.name, table});
    }
    return out;
  };
  const visible = await read(sheets.filter((s) => !s.hidden));
  return visible.length ? visible : read(sheets.filter((s) => s.hidden));
}

// ---- XLS: reading (Excel 97-2003: BIFF8 records inside an OLE2 container) ---------------------------------------------------------
// Text and numbers only (what a school's list holds): no formats, dates stay serial numbers like the .xlsx reader leaves them.
// Every loop is bounded by the size of the file, so a damaged or hostile file ends in "corrupt", never in a hang.

const OLE_END = 0xfffffffe;
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

type Ole = {has: (name: string) => boolean; stream: (name: string) => Uint8Array | null};
function oleOpen(bytes: Uint8Array): Ole {
  if (bytes.length < 512 || !OLE_SIGNATURE.every((b, i) => bytes[i] === b)) throw new TableFileError('corrupt');
  const header = view(bytes);
  const shift = header.getUint16(0x1e, true), miniShift = header.getUint16(0x20, true);
  if ((shift !== 9 && shift !== 12) || miniShift !== 6) throw new TableFileError('corrupt');
  const size = 1 << shift, miniSize = 1 << miniShift;
  const sectors = Math.ceil(bytes.length / size) - 1;
  const sector = (n: number): Uint8Array => {
    const start = (n + 1) * size;
    if (n < 0 || n >= sectors || start >= bytes.length) throw new TableFileError('corrupt');
    return bytes.subarray(start, Math.min(bytes.length, start + size));
  };
  const words = (data: Uint8Array): Uint32Array => {
    const out = new Uint32Array(Math.floor(data.length / 4)), v = view(data);
    for (let i = 0; i < out.length; i++) out[i] = v.getUint32(i * 4, true);
    return out;
  };

  // The sector allocation table: its sectors are listed in the header, and in further "DIFAT" sectors for a big file.
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) { const n = header.getUint32(0x4c + i * 4, true); if (n < OLE_END) fatSectors.push(n); }
  let difat = header.getUint32(0x44, true);
  for (let i = header.getUint32(0x48, true); i > 0 && difat < OLE_END && fatSectors.length <= sectors; i--) {
    const entries = words(sector(difat));
    for (let j = 0; j < entries.length - 1; j++) if (entries[j] < OLE_END) fatSectors.push(entries[j]);
    difat = entries[entries.length - 1];
  }
  if (fatSectors.length > sectors) throw new TableFileError('corrupt');
  const fat = new Uint32Array(fatSectors.length * (size / 4));
  fatSectors.forEach((n, i) => fat.set(words(sector(n)), i * (size / 4)));

  const chain = (start: number, table: Uint32Array): number[] => {
    const out: number[] = [];
    for (let n = start; n !== OLE_END; n = table[n]) {
      if (n >= table.length || out.length > table.length) throw new TableFileError('corrupt');
      out.push(n);
    }
    return out;
  };
  const readChain = (start: number, length: number): Uint8Array => {
    const list = chain(start, fat);
    const out = new Uint8Array(list.length * size);
    list.forEach((n, i) => out.set(sector(n), i * size));
    return out.subarray(0, Math.min(length, out.length));
  };

  // The directory: 128-byte entries naming the streams.
  const directory = readChain(header.getUint32(0x30, true), Number.MAX_SAFE_INTEGER);
  const dv = view(directory);
  const entries: {name: string; type: number; start: number; length: number}[] = [];
  for (let at = 0; at + 128 <= directory.length && entries.length < 4096; at += 128) {
    const nameBytes = Math.min(64, Math.max(0, dv.getUint16(at + 64, true) - 2));
    let name = '';
    for (let i = 0; i + 1 < nameBytes; i += 2) name += String.fromCharCode(dv.getUint16(at + i, true));
    entries.push({name, type: directory[at + 66], start: dv.getUint32(at + 116, true), length: dv.getUint32(at + 120, true)});
  }
  const find = (name: string) => entries.find((e) => e.type === 2 && e.name.toLowerCase() === name.toLowerCase());

  let mini: {fat: Uint32Array; data: Uint8Array} | null = null;
  const miniStream = () => {
    if (mini) return mini;
    const root = entries[0];
    if (!root || root.type !== 5) throw new TableFileError('corrupt');
    const miniFat = header.getUint32(0x40, true) ? words(readChain(header.getUint32(0x3c, true), Number.MAX_SAFE_INTEGER)) : new Uint32Array(0);
    mini = {fat: miniFat, data: readChain(root.start, root.length)};
    return mini;
  };
  const cutoff = header.getUint32(0x38, true);
  return {
    has: (name) => !!find(name),
    stream: (name) => {
      const entry = find(name);
      if (!entry) return null;
      if (entry.length > bytes.length) throw new TableFileError('corrupt');
      if (entry.length >= cutoff) return readChain(entry.start, entry.length);
      const {fat: miniFat, data} = miniStream();
      const list = chain(entry.start, miniFat);
      const out = new Uint8Array(list.length * miniSize);
      list.forEach((n, i) => {
        const part = data.subarray(n * miniSize, (n + 1) * miniSize);
        if (part.length < miniSize && i < list.length - 1) throw new TableFileError('corrupt');
        out.set(part, i * miniSize);
      });
      return out.subarray(0, Math.min(entry.length, out.length));
    },
  };
}

/** Bytes that may be several records long. A string that goes on in the next record starts it with a new "wide or narrow" flag. */
class Chunks {
  private index = 0;
  private offset = 0;
  private readonly parts: Uint8Array[];
  constructor(parts: Uint8Array[]) { this.parts = parts; }
  private ready(): boolean {
    while (this.index < this.parts.length && this.offset >= this.parts[this.index].length) { this.index++; this.offset = 0; }
    return this.index < this.parts.length;
  }
  get done(): boolean { return !this.ready(); }
  u8(): number {
    if (!this.ready()) throw new TableFileError('corrupt');
    return this.parts[this.index][this.offset++];
  }
  u16(): number { const low = this.u8(); return low | (this.u8() << 8); }
  u32(): number { const low = this.u16(); return (low | (this.u16() << 16)) >>> 0; }
  skip(count: number): void {
    for (let left = count; left > 0;) {
      if (!this.ready()) throw new TableFileError('corrupt');
      const take = Math.min(left, this.parts[this.index].length - this.offset);
      this.offset += take; left -= take;
    }
  }
  chars(count: number, wide: boolean): string {
    let out = '', left = count, home = this.index;
    while (left > 0) {
      if (!this.ready()) throw new TableFileError('corrupt');
      if (this.index !== home) { // the string goes on in the next record, which starts with its own flags byte
        home = this.index;
        wide = (this.parts[home][0] & 1) === 1;
        this.offset = 1;
        continue;
      }
      const part = this.parts[this.index], width = wide ? 2 : 1;
      const take = Math.min(left, Math.floor((part.length - this.offset) / width));
      if (take <= 0) { this.offset = part.length; continue; }
      if (out.length < FILE_LIMITS.cell) {
        const keep = Math.min(take, FILE_LIMITS.cell - out.length);
        for (let i = 0; i < keep; i++) out += String.fromCharCode(wide ? part[this.offset + i * 2] | (part[this.offset + i * 2 + 1] << 8) : part[this.offset + i]);
      }
      this.offset += take * width; left -= take;
    }
    return out;
  }
}
/** One Excel string: its length, its flags (wide characters, formatting runs, phonetic text), the characters; the runs and phonetic text are skipped. */
function xlString(source: Chunks, longLength: boolean): string {
  const length = longLength ? source.u16() : source.u8();
  const flags = source.u8();
  const runs = flags & 8 ? source.u16() : 0;
  const phonetic = flags & 4 ? source.u32() : 0;
  const text = source.chars(length, (flags & 1) === 1);
  if (runs) source.skip(runs * 4);
  if (phonetic) source.skip(phonetic);
  return text;
}
/** What Excel shows for a number: 15 significant digits, so 0.1 + 0.2 reads 0.3 and a ten-digit ID is not turned into 2.4E+9. */
function biffNumber(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return String(value);
  return String(Number(value.toPrecision(15)));
}
function rkNumber(rk: number): number {
  let value: number;
  if (rk & 2) value = (rk | 0) >> 2;
  else {
    const buffer = new DataView(new ArrayBuffer(8));
    buffer.setUint32(4, (rk & 0xfffffffc) >>> 0, true);
    value = buffer.getFloat64(0, true);
  }
  return rk & 1 ? value / 100 : value;
}

const BIFF = {EOF: 0x000a, BOF: 0x0809, CONTINUE: 0x003c, FORMULA: 0x0006, FILEPASS: 0x002f, BOUNDSHEET: 0x0085, MULRK: 0x00bd, SST: 0x00fc, LABELSST: 0x00fd, NUMBER: 0x0203, LABEL: 0x0204, BOOLERR: 0x0205, STRING: 0x0207, ROW: 0x0208, RK: 0x027e} as const;
type BiffRecord = {type: number; data: Uint8Array; next: number; parts: Uint8Array[]};
/** The record at `at`; for the long ones (strings) the CONTINUE records that follow are gathered in `parts`. */
function biffRecord(stream: Uint8Array, at: number, gather: boolean): BiffRecord {
  const take = (from: number): {type: number; data: Uint8Array; next: number} => {
    if (from + 4 > stream.length) throw new TableFileError('corrupt');
    const type = stream[from] | (stream[from + 1] << 8), length = stream[from + 2] | (stream[from + 3] << 8);
    if (from + 4 + length > stream.length) throw new TableFileError('corrupt');
    return {type, data: stream.subarray(from + 4, from + 4 + length), next: from + 4 + length};
  };
  const first = take(at);
  const parts = [first.data];
  let next = first.next;
  if (gather) while (next + 4 <= stream.length && (stream[next] | (stream[next + 1] << 8)) === BIFF.CONTINUE) { const more = take(next); parts.push(more.data); next = more.next; }
  return {type: first.type, data: first.data, next, parts};
}

/** The records whose text can go on in a CONTINUE record. */
const gathers = (stream: Uint8Array, at: number): boolean => {
  const type = at + 2 <= stream.length ? stream[at] | (stream[at + 1] << 8) : 0;
  return type === BIFF.STRING || type === BIFF.LABEL || type === BIFF.SST;
};

function biffSheet(stream: Uint8Array, start: number, strings: string[]): Table {
  const rows: Table = [];
  const hidden = new Set<number>();
  const put = (row: number, column: number, value: string) => {
    if (value === '' || column >= FILE_LIMITS.columns) return;
    if (row > FILE_LIMITS.rows) throw new TableFileError('too_big');
    while (rows.length <= row) rows.push([]);
    const cells = rows[row];
    while (cells.length <= column) cells.push('');
    cells[column] = value.length > FILE_LIMITS.cell ? value.slice(0, FILE_LIMITS.cell) : value;
  };
  let depth = 0, pending: [number, number] | null = null;
  for (let at = start; ;) {
    if (at >= stream.length) throw new TableFileError('corrupt');
    const record = biffRecord(stream, at, gathers(stream, at));
    at = record.next;
    const {type, data} = record;
    if (type === BIFF.BOF) { depth++; continue; }
    if (type === BIFF.EOF) { if (--depth <= 0) break; continue; }
    if (depth !== 1) continue; // a chart or other substream inside the sheet
    const v = view(data);
    const row = data.length >= 2 ? v.getUint16(0, true) : 0, column = data.length >= 4 ? v.getUint16(2, true) : 0;
    switch (type) {
      case BIFF.ROW: if (data.length >= 14 && (v.getUint16(12, true) & 0x20)) hidden.add(row); break;
      case BIFF.LABELSST: if (data.length >= 10) put(row, column, strings[v.getUint32(6, true)] ?? ''); break;
      case BIFF.LABEL: if (data.length >= 8) put(row, column, xlString(new Chunks(record.parts.map((p, i) => (i === 0 ? p.subarray(6) : p))), true)); break;
      case BIFF.NUMBER: if (data.length >= 14) put(row, column, biffNumber(v.getFloat64(6, true))); break;
      case BIFF.RK: if (data.length >= 10) put(row, column, biffNumber(rkNumber(v.getUint32(6, true)))); break;
      case BIFF.MULRK: for (let i = 4, c = column; i + 6 <= data.length - 2; i += 6, c++) put(row, c, biffNumber(rkNumber(v.getUint32(i + 2, true)))); break;
      case BIFF.BOOLERR: if (data.length >= 8 && data[7] === 0) put(row, column, data[6] ? 'TRUE' : 'FALSE'); break;
      case BIFF.FORMULA: {
        pending = null;
        if (data.length < 14) break;
        if (data[12] === 0xff && data[13] === 0xff) { // not a number: a text (it follows in a STRING record), a yes/no, an error or nothing
          if (data[6] === 0) pending = [row, column];
          else if (data[6] === 1) put(row, column, data[8] ? 'TRUE' : 'FALSE');
        } else put(row, column, biffNumber(v.getFloat64(6, true)));
        break;
      }
      case BIFF.STRING: if (pending) { put(pending[0], pending[1], xlString(new Chunks(record.parts), true)); pending = null; } break;
    }
  }
  const kept = rows.map((cells, index) => (hidden.has(index) ? [] : cells));
  return normalize(kept);
}
/** Every visible sheet of an Excel 97-2003 file (and hidden ones after them), with the sheet's name. */
export function readXlsSheets(bytes: Uint8Array): (NamedSheet & {hidden: boolean})[] {
  const ole = oleOpen(bytes);
  const book = ole.stream('Workbook');
  if (!book) {
    if (ole.has('EncryptedPackage') || ole.has('EncryptionInfo')) throw new TableFileError('encrypted');
    if (ole.has('Book')) throw new TableFileError('xls'); // Excel 5 / 95
    throw new TableFileError('unsupported'); // a Word, PowerPoint or other Office file
  }
  const first = biffRecord(book, 0, false);
  if (first.type !== BIFF.BOF) throw new TableFileError('xls');
  if (first.data.length < 4 || view(first.data).getUint16(0, true) !== 0x0600 || view(first.data).getUint16(2, true) !== 0x0005) throw new TableFileError('xls');

  const listed: {offset: number; hidden: boolean; name: string}[] = [];
  let strings: string[] = [];
  for (let at = first.next, depth = 1; depth > 0;) {
    if (at >= book.length) throw new TableFileError('corrupt');
    const record = biffRecord(book, at, gathers(book, at));
    at = record.next;
    if (record.type === BIFF.BOF) depth++;
    else if (record.type === BIFF.EOF) depth--;
    else if (record.type === BIFF.FILEPASS) throw new TableFileError('encrypted');
    else if (record.type === BIFF.BOUNDSHEET && depth === 1 && record.data.length >= 8) {
      const kind = record.data[5];
      if (kind === 0 && listed.length < 256) listed.push({offset: view(record.data).getUint32(0, true), hidden: record.data[4] !== 0, name: xlString(new Chunks([record.data.subarray(6)]), false)});
    } else if (record.type === BIFF.SST && depth === 1) {
      const source = new Chunks(record.parts);
      source.skip(4);
      const unique = Math.min(source.u32(), FILE_LIMITS.rows * FILE_LIMITS.columns);
      strings = [];
      for (let i = 0; i < unique && !source.done; i++) strings.push(xlString(source, true));
    }
  }
  if (!listed.length) throw new TableFileError('no_sheet');
  return listed.map((sheet) => {
    if (sheet.offset >= book.length) throw new TableFileError('corrupt');
    return {name: sheet.name, hidden: sheet.hidden, table: biffSheet(book, sheet.offset, strings)};
  });
}

// ---- XLSX: writing --------------------------------------------------------------------------------------------------------------

function xmlText(value: string): string {
  let out = '';
  for (const char of String(value ?? '')) {
    const code = char.codePointAt(0) ?? 0;
    // XML 1.0 allows tab, line feed, carriage return and the printable planes; everything else is dropped.
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd) || (code >= 0x10000 && code <= 0x10ffff)) out += char;
  }
  return out.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
const columnName = (index: number): string => {
  let n = index + 1, name = '';
  while (n > 0) { name = String.fromCharCode(65 + ((n - 1) % 26)) + name; n = Math.floor((n - 1) / 26); }
  return name;
};

const encoder = new TextEncoder();
/** An uncompressed ZIP: files can be opened by any program, and the sizes here are small. */
function zipStore(files: {name: string; data: Uint8Array}[]): Uint8Array {
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  const DATE = (46 << 9) | (1 << 5) | 1, TIME = 0; // 2026-01-01 00:00: the same bytes for the same table
  for (const file of files) {
    const name = encoder.encode(file.name), crc = crc32(file.data);
    const header = new Uint8Array(30 + name.length), h = view(header);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, TIME, true); h.setUint16(12, DATE, true); h.setUint32(14, crc, true); h.setUint32(18, file.data.length, true); h.setUint32(22, file.data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true); header.set(name, 30);
    const entry = new Uint8Array(46 + name.length), e = view(entry);
    e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x0800, true); e.setUint16(10, 0, true);
    e.setUint16(12, TIME, true); e.setUint16(14, DATE, true); e.setUint32(16, crc, true); e.setUint32(20, file.data.length, true); e.setUint32(24, file.data.length, true);
    e.setUint16(28, name.length, true); e.setUint32(42, offset, true); entry.set(name, 46);
    local.push(header, file.data); central.push(entry);
    offset += header.length + file.data.length;
  }
  const centralSize = central.reduce((n, part) => n + part.length, 0);
  const end = new Uint8Array(22), t = view(end);
  t.setUint32(0, 0x06054b50, true); t.setUint16(8, files.length, true); t.setUint16(10, files.length, true); t.setUint32(12, centralSize, true); t.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const part of [...local, ...central, end]) { out.set(part, at); at += part.length; }
  return out;
}

export type XlsxOptions = {sheet?: string; rows: Table; widths?: number[]; rtl?: boolean};
/**
 * A workbook with one sheet. The first row is the heading (bold, frozen, filterable). Every cell is text, so a phone number keeps its
 * leading zero and nothing is ever run as a formula. `rtl` makes the sheet read from right to left.
 */
export function writeXlsx({sheet = 'Sheet1', rows, widths = [], rtl = false}: XlsxOptions): Uint8Array {
  const name = xmlText(sheet.replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Sheet1');
  const columns = Math.max(1, ...rows.map((row) => row.length));
  const body = rows.map((row, r) => {
    const cells = row.map((value, c) => {
      const text = String(value ?? '');
      return text === '' ? '' : `<c r="${columnName(c)}${r + 1}" t="inlineStr"${r === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlText(text)}</t></is></c>`;
    }).join('');
    return `<row r="${r + 1}">${cells}</row>`;
  }).join('');
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(6, Math.min(80, w))}" customWidth="1"/>`).join('')}</cols>` : '';
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${rtl ? ' rightToLeft="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${body}</sheetData>${rows.length > 1 ? `<autoFilter ref="A1:${columnName(columns - 1)}${rows.length}"/>` : ''}</worksheet>`;
  const files: Record<string, string> = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3F0EA"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml': sheetXml,
  };
  return zipStore(Object.entries(files).map(([file, text]) => ({name: file, data: encoder.encode(text)})));
}

// ---- Any file ------------------------------------------------------------------------------------------------------------------

/**
 * Every row the same width. Blank rows in the middle stay, so a row's place in the table is its row number in the file; blank rows at
 * the end are dropped.
 */
function normalize(input: Table): Table {
  const rows = [...input];
  while (rows.length && rows[rows.length - 1].every((cell) => cell.trim() === '')) rows.pop();
  if (rows.length > FILE_LIMITS.rows + 1) throw new TableFileError('too_big');
  const width = Math.min(FILE_LIMITS.columns, Math.max(0, ...rows.map((row) => row.length)));
  return rows.map((row) => Array.from({length: width}, (_, i) => (row[i] ?? '').replace(/^﻿/, '').slice(0, FILE_LIMITS.cell)));
}

const startsWith = (bytes: Uint8Array, ...signature: number[]) => signature.every((b, i) => bytes[i] === b);

/** A file with nothing in any cell is an empty file, whatever it is called. */
function nonBlank(table: Table): Table {
  if (!table.some((row) => row.some((cell) => cell.trim() !== ''))) throw new TableFileError('empty');
  return table;
}

/** The visible sheets of an .xls that have anything in them (hidden ones only when no visible one does). */
function xlsSheets(bytes: Uint8Array): NamedSheet[] {
  const all = readXlsSheets(bytes);
  const visible = all.filter((s) => !s.hidden && hasData(s.table));
  return (visible.length ? visible : all.filter((s) => hasData(s.table))).map(({name, table}) => ({name, table}));
}

/**
 * Reads a spreadsheet file by what it is, not by its name: .xlsx, .xls (Excel 97-2003) and .csv/.txt/.tsv, and gives every sheet that
 * has data (a CSV is one sheet). A PDF, a web page saved as .xls or anything else says what to do instead.
 */
export async function readTableSheets(bytes: Uint8Array): Promise<NamedSheet[]> {
  if (bytes.length === 0) throw new TableFileError('empty');
  if (bytes.length > FILE_LIMITS.bytes) throw new TableFileError('too_big');
  if (startsWith(bytes, 0x25, 0x50, 0x44, 0x46)) throw new TableFileError('pdf'); // %PDF
  if (startsWith(bytes, ...OLE_SIGNATURE)) return nonBlankSheets(xlsSheets(bytes)); // Excel 97-2003
  if (startsWith(bytes, 0x50, 0x4b, 0x03, 0x04) || startsWith(bytes, 0x50, 0x4b, 0x05, 0x06)) return nonBlankSheets(await readXlsxSheets(bytes));
  // An old .xls saved as "web page" (HTML) or a pasted table is not CSV either.
  const head = decodeText(bytes.subarray(0, 512)).trimStart().toLowerCase();
  if (head.startsWith('<')) throw new TableFileError('xls');
  if (bytes.includes(0)) {
    if (!(bytes[0] === 0xff && bytes[1] === 0xfe) && !(bytes[0] === 0xfe && bytes[1] === 0xff)) throw new TableFileError('unsupported');
  }
  return [{name: '', table: nonBlank(parseCsv(decodeText(bytes)))}];
}
function nonBlankSheets(sheets: NamedSheet[]): NamedSheet[] {
  if (!sheets.length) throw new TableFileError('empty');
  return sheets;
}

/** The first sheet of a file with data in it. */
export async function readTableFile(bytes: Uint8Array): Promise<Table> {
  return (await readTableSheets(bytes))[0].table;
}
