// Student import and export (docs/STUDENT-IMPORT-EXPORT.md).
//   1. Reading and writing files: CSV in every shape Excel makes it, .xlsx from four different programs, and the formats that are refused
//   2. The rules: columns found by name, phones, duplicates, what happens to every row
//   3. Export: Excel, CSV and the PDF layout (drawn on a recorder), and that an export can be imported back without changes
//   4. The route, through the real gateway and a real database: nothing is written by a preview, a re-run adds nothing, one school never
//      touches another, and only Student Affairs and the administrator can import
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {createRequire} from 'node:module';
import {createHarness} from './support/school-harness.mjs';
import {FILE_LIMITS, TableFileError, crc32, csvCell, decodeText, parseCsv, readTableFile, readXlsx, toCsv, writeXlsx} from '../lib/table-file.ts';
import {
  DEFAULT_OPTIONS, FIELDS, FIELD_LABELS, IMPORT_LIMITS, PROBLEM_TEXT, STATUS_TEXT, WARNING_TEXT, WRITES, classify, cleanCell, cleanNotes, cleanRow, emptyMapping, exportFileName, exportHeading, exportRows, exportWidths,
  findHeading, gradeRank, mapHeading, mapRows, normText, sortStudents, studentKey, studentPhone, summarize, templateRows,
} from '../lib/student-import.ts';
import {PDF_LAYOUT, drawStudentsPdf, fitLines, pageSizes, rowsPerPage} from '../lib/student-export-pdf.ts';
// The visitor form (a separate change) reads numbers by the same rules; when it is in the tree the two are compared.
const visits = fs.existsSync('lib/visits.ts') ? await import('../lib/visits.ts') : null;

let checks = 0;
const check = (name, fn) => Promise.resolve(fn()).then(() => { checks += 1; });
const fixture = (name) => new Uint8Array(fs.readFileSync(`scripts/fixtures/student-import/${name}`));
const bytes = (text) => new TextEncoder().encode(text);
const refused = async (promise, code, label) => {
  await assert.rejects(promise, (error) => error instanceof TableFileError && error.code === code, label ?? code);
};

// ---- 1. Files -----------------------------------------------------------------------------------------------------------------
await check('CSV: separators, quotes, line breaks inside a cell, CRLF', () => {
  assert.deepEqual(parseCsv('a,b,c\n1,2,3\n'), [['a', 'b', 'c'], ['1', '2', '3']]);
  assert.deepEqual(parseCsv('a;b;c\r\n1;2;3\r\n'), [['a', 'b', 'c'], ['1', '2', '3']], 'Excel in Arabic and French writes semicolons');
  assert.deepEqual(parseCsv('a\tb\tc\n1\t2\t3'), [['a', 'b', 'c'], ['1', '2', '3']], 'tab separated');
  assert.deepEqual(parseCsv('name,note\n"Ali, Mohammed","said ""hi""\nsecond line"\n'), [['name', 'note'], ['Ali, Mohammed', 'said "hi"\nsecond line']]);
  assert.deepEqual(parseCsv('a,b\n\n1,2\n\n\n'), [['a', 'b'], ['', ''], ['1', '2']], 'a blank row in the middle keeps its place, so a row number in the file is a row number here; trailing blanks go');
  assert.deepEqual(parseCsv('a,b,c\n1,2\n3,4,5,6'), [['a', 'b', 'c', ''], ['1', '2', '', ''], ['3', '4', '5', '6']], 'every row is as wide as the widest');
  assert.deepEqual(parseCsv(''), []);
  assert.deepEqual(parseCsv('"a,b",c\n"1;2",3'), [['a,b', 'c'], ['1;2', '3']], 'a separator inside quotes is not a separator');
});
await check('CSV: UTF-8 with a BOM, UTF-16 and Windows-1256 (what Arabic Excel writes)', async () => {
  const text = 'اسم الطالب,الصف\nأحمد,الرابع\n';
  assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(text)])), text, 'BOM removed');
  const utf16 = new Uint8Array(2 + text.length * 2);
  utf16[0] = 0xff; utf16[1] = 0xfe;
  for (let i = 0; i < text.length; i++) { utf16[2 + i * 2] = text.charCodeAt(i) & 255; utf16[3 + i * 2] = text.charCodeAt(i) >> 8; }
  assert.equal(decodeText(utf16), text, 'UTF-16 LE');
  // Windows-1256: ا = 0xC7, ح = 0xCD, م = 0xE3, د = 0xCF
  const win = new Uint8Array([0xc7, 0xcd, 0xe3, 0xcf, 0x2c, 0x31]);
  assert.equal(decodeText(win), 'احمد,1', 'not valid UTF-8, so read as Windows-1256');
  assert.deepEqual(await readTableFile(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(text)])), [['اسم الطالب', 'الصف'], ['أحمد', 'الرابع']]);
});
await check('CSV written for Excel: BOM, quoting, and formulas cannot run', () => {
  assert.equal(csvCell('plain'), '"plain"', 'every cell is quoted');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "x"'), '"say ""x"""');
  assert.equal(csvCell('two\nlines'), '"two\nlines"');
  for (const risky of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx', '=HYPERLINK("http://evil.example","x")']) assert.ok(csvCell(risky).replace(/^"/, '').startsWith("'"), `${JSON.stringify(risky)} is stored as text`);
  assert.equal(csvCell('0501234567'), '"0501234567"');
  const out = toCsv([['اسم', 'جوال'], ['أحمد', '0501234567']]);
  assert.equal(out.charCodeAt(0), 0xfeff, 'a BOM so Excel opens Arabic correctly');
  assert.deepEqual(parseCsv(decodeText(bytes(out))), [['اسم', 'جوال'], ['أحمد', '0501234567']]);
});
await check('Excel files made by four different programs read the same', async () => {
  const expected = [
    ['اسم الطالب', 'الصف', 'الفصل', 'اسم ولي الأمر', 'جوال ولي الأمر', 'ملاحظات'],
    ['أحمد بن خالد الحربي', 'الصف الرابع', 'أ', 'خالد الحربي', '0501234567', 'يحتاج متابعة'],
    ['سارة محمد العتيبي', 'الصف الرابع', 'ب', 'محمد العتيبي', '556781234', ''],
    ['', '', '', '', '', ''],
    ['نورة سعد القحطاني', 'الصف الخامس', 'أ', 'سعد القحطاني', '+966 55 123 4567', 'ملاحظة بعلامة & < > " \''],
    ['Mohammed Ali', 'Grade 6', 'C', 'Ali', '٠٥٠٩٨٧٦٥٤٣', ''],
  ];
  const openpyxl = await readTableFile(fixture('openpyxl.xlsx'));
  assert.deepEqual(openpyxl, expected);
  assert.deepEqual(await readTableFile(fixture('openpyxl-hidden-first.xlsx')), expected, 'the hidden first sheet is skipped');
  const writer = await readTableFile(fixture('xlsxwriter.xlsx'));
  assert.deepEqual(writer.slice(0, expected.length), expected);
  const office = await readTableFile(fixture('libreoffice.xlsx'));
  assert.deepEqual(office, [expected[0], ['أحمد بن خالد الحربي', 'الصف الرابع', 'أ', 'خالد الحربي', '501234567', 'ملاحظة, بفاصلة\nوسطر ثان'], ['سارة محمد العتيبي', 'الصف الرابع', 'ب', 'محمد العتيبي', '556781234', '']]);
  assert.deepEqual(await readXlsx(fixture('openpyxl.xlsx')), expected, 'readXlsx on its own');
});
await check('formats that cannot be read are refused with the reason', async () => {
  await refused(readTableFile(bytes('%PDF-1.7\n1 0 obj\n<< >>\nendobj\n')), 'pdf');
  await refused(readTableFile(fixture('old-format.xls')), 'xls');
  await refused(readTableFile(fixture('opendocument.ods')), 'unsupported');
  await refused(readTableFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0])), 'xls', 'Word and old Excel share a header');
  await refused(readTableFile(bytes('<html><body><table><tr><td>x</td></tr></table></body></html>')), 'xls', 'an HTML page saved as .xls');
  await refused(readTableFile(new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 0, 0, 0, 0])), 'unsupported', 'a program');
  await refused(readTableFile(new Uint8Array(0)), 'empty');
  await refused(readTableFile(bytes('   \n\n  ')), 'empty', 'only white space');
  await refused(readTableFile(new Uint8Array(FILE_LIMITS.bytes + 1)), 'too_big');
});
await check('damaged, tampered and hostile Excel files fail safely', async () => {
  const good = fixture('openpyxl.xlsx');
  await refused(readTableFile(good.subarray(0, Math.floor(good.length / 2))), 'corrupt', 'cut in half');
  // A damaged byte anywhere is either harmless (a part that is not read) or an error from this reader; it is never different data.
  const original = await readTableFile(good);
  let errors = 0;
  for (let at = 0; at < good.length; at += 7) {
    const flipped = good.slice();
    flipped[at] ^= 0xff;
    try { assert.deepEqual(await readTableFile(flipped), original, `byte ${at}`); } catch (error) {
      if (!(error instanceof TableFileError)) throw error;
      errors += 1;
    }
  }
  assert.ok(errors > 50, `damage to the parts that are read is noticed (${errors} of ${Math.ceil(good.length / 7)})`);
  await refused(readTableFile(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6])), 'corrupt', 'a zip header and nothing else');
  // A small file that unpacks to far more than it says ("zip bomb"), both when it tells the truth and when it lies.
  const makeZip = (name, raw, declared) => {
    const data = zlib.deflateRawSync(raw), nameBytes = Buffer.from(name), crc = crc32(new Uint8Array(raw));
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(declared, 22); local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(declared, 24); central.writeUInt16LE(nameBytes.length, 28);
    const offset = local.length + nameBytes.length + data.length;
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + nameBytes.length, 12); end.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([local, nameBytes, data, central, nameBytes, end]));
  };
  const big = Buffer.alloc(FILE_LIMITS.unzipped + 5 * 1024 * 1024);
  assert.ok(zlib.deflateRawSync(big).length < 200_000, 'the bomb really is small');
  await refused(readTableFile(makeZip('xl/workbook.xml', big, big.length)), 'too_big', 'tells the truth');
  await refused(readTableFile(makeZip('xl/workbook.xml', big, 100)), 'too_big', 'lies about its size');
  // too many rows
  const rows = Array.from({length: FILE_LIMITS.rows + 5}, (_, i) => [`s${i}`]);
  await refused(readTableFile(bytes(toCsv(rows))), 'too_big', 'CSV with too many rows');
  await refused(readTableFile(writeXlsx({rows})), 'too_big', 'Excel with too many rows');
});
await check('what the site writes, it can read back exactly (Arabic, zeros, line breaks, formulas)', async () => {
  const rows = [['اسم', 'جوال', 'ملاحظة'], ['أحمد', '0501234567', 'a & b <c> "q" \'s\''], ['', '', ''], ['x\u0007y', '=1+1', 'سطر\nثان'], ['٠٥٠', '+966501234567', '  مسافات  ']];
  const written = writeXlsx({sheet: 'الطلاب', rows, widths: [20, 14, 30], rtl: true});
  const read = await readTableFile(written);
  assert.deepEqual(read, [rows[0], rows[1], rows[2], ['xy', '=1+1', 'سطر\nثان'], rows[4]], 'control characters are dropped, everything else is kept as text (the zero stays)');
  assert.equal(read[1][1], '0501234567');
  const text = Buffer.from(written).toString('latin1');
  assert.ok(text.includes('rightToLeft="1"'), 'right to left sheet view') ;
  assert.deepEqual(await readTableFile(writeXlsx({rows: [['a']]})), [['a']], 'defaults');
  // The same cells through CSV
  assert.deepEqual(parseCsv(decodeText(bytes(toCsv(rows)))).slice(0, 3), rows.slice(0, 3));
  // A cell cannot become a formula in the workbook: strings are written as text, never as <f>
  assert.ok(!Buffer.from(written).toString('latin1').includes('<f>'));
});

// ---- 2. The rules ---------------------------------------------------------------------------------------------------------------
await check('plain text from a cell', () => {
  assert.equal(cleanCell('  أحمد ‏  علي\u0000 '), 'أحمد علي');
  assert.equal(cleanCell('a\n b\t c'), 'a b c');
  assert.equal(cleanCell('x‮y'), 'xy', 'direction override');
  assert.equal(cleanCell(5), '');
  assert.equal(cleanCell("'=cmd|calc"), '=cmd|calc', 'the apostrophe our CSV export adds is not part of the value');
  assert.equal(cleanCell("'+201001234567"), '+201001234567');
  assert.equal(cleanCell("'عادي"), "'عادي");
  assert.equal(studentPhone(cleanCell("'+201001234567")).phone, '+201001234567');
  assert.equal(cleanCell(null), '');
  assert.equal(cleanNotes('سطر\r\n\r\n\r\n\r\nثان \n'), 'سطر\n\nثان');
  assert.equal(cleanNotes('a\u0000b'), 'ab');
  assert.equal(cleanNotes(undefined), '');
  assert.equal(normText('  أَحْمَد  آل‌ الحـربي  ٢'), 'احمد ال الحربي 2');
  assert.equal(normText('إبراهيم'), normText('ابراهيم'));
  assert.equal(normText('فاطمة'), normText('فاطمه'));
  assert.equal(normText('مصطفى'), normText('مصطفي'));
  assert.equal(normText('Ali  KHALID'), 'ali khalid');
  assert.equal(studentKey('أحمد', 'الصف الرابع', 'أ'), studentKey('احمد ', 'الصف  الرابع', 'ا'));
  assert.notEqual(studentKey('أحمد', 'الصف الرابع', 'أ'), studentKey('أحمد', 'الصف الرابع', 'ب'));
});
await check('mobile numbers: Saudi and international, as the visitor form reads them', () => {
  const cases = [
    ['0501234567', '0501234567'], ['501234567', '0501234567'], ['+966501234567', '0501234567'], ['00966501234567', '0501234567'], ['966501234567', '0501234567'],
    ['+966 50 123 4567', '0501234567'], ['(050) 123-4567', '0501234567'], ['٠٥٠١٢٣٤٥٦٧', '0501234567'], ['۰۵۰۱۲۳۴۵۶۷', '0501234567'], ['050.123.4567', '0501234567'],
    ['+201001234567', '+201001234567'], ['00201001234567', ''],
  ];
  for (const [input, phone] of cases) assert.equal(studentPhone(input).phone, phone, input);
  assert.deepEqual(studentPhone(''), {phone: '', state: 'empty'});
  assert.deepEqual(studentPhone('   '), {phone: '', state: 'empty'});
  assert.deepEqual(studentPhone(undefined), {phone: '', state: 'empty'});
  for (const bad of ['abc', '12', '0501234567 / 0555555555', '05012', '0501234567890123456', '+', '٠٥٠١٢٣٤٥٦٧٨٩٠']) assert.deepEqual(studentPhone(bad), {phone: '', state: 'invalid'}, bad);
  // The same numbers as the visitor form: Saudi ones identical, others the same digits with a plus sign, bad ones refused by both.
  if (visits) for (const input of [...cases.map((c) => c[0]), 'abc', '12', '0501234567890123456', '+20 100 123 4567']) {
    const visitor = visits.visitorPhone(input), site = studentPhone(input).phone;
    if (visitor === '') assert.equal(site, '', `both refuse ${input}`);
    else if (/^05\d{8}$/.test(visitor)) assert.equal(site, visitor, `both read ${input} as ${visitor}`);
    else assert.equal(site, `+${visitor}`, `${input}: other countries keep their digits`);
  }
});
await check('columns are found by their heading, in Arabic and English, wherever they are', () => {
  const find = (heading) => mapHeading(heading);
  assert.deepEqual(find(['م', 'اسم الطالب', 'الصف', 'الفصل', 'ولي الأمر', 'جوال ولي الأمر (للتواصل)', 'السجل المدني']), {name: 1, grade: 2, classroom: 3, guardian: 4, phone: 5, notes: -1});
  assert.deepEqual(find(['Student Name', 'Grade', 'Section', 'Guardian', 'Mobile', 'Notes']), {name: 0, grade: 1, classroom: 2, guardian: 3, phone: 4, notes: 5});
  assert.deepEqual(find(['الاسم', 'المرحلة', 'الشعبة', 'اسم الأب', 'الجوال', 'ملاحظات']), {name: 0, grade: 1, classroom: 2, guardian: 3, phone: 4, notes: 5});
  assert.deepEqual(find(['اسم الطالب', 'رقم جوال ولي الأمر', 'اسم ولي الأمر']), {...emptyMapping(), name: 0, phone: 1, guardian: 2}, 'a phone column that mentions the guardian is the phone');
  assert.deepEqual(find(['', '   ', 'عمود']), emptyMapping());
  assert.deepEqual(find(['الاسم', 'الاسم']), {...emptyMapping(), name: 0}, 'a repeated heading is used once');
  assert.deepEqual(emptyMapping(), {name: -1, grade: -1, classroom: -1, guardian: -1, phone: -1, notes: -1});
  assert.deepEqual(FIELDS, ['name', 'grade', 'classroom', 'guardian', 'phone', 'notes']);
});
await check('the heading row is found below a title, and rows keep their place in the file', async () => {
  const table = [['كشف طلاب المدرسة', '', '', ''], ['العام الدراسي 1447', '', '', ''], ['اسم الطالب', 'الصف', 'الفصل', 'جوال'], ['أحمد علي', 'الرابع', 'أ', '0501234567'], ['', '', '', ''], ['اسم الطالب', 'الصف', 'الفصل', 'جوال'], ['سعد خالد', 'الرابع', 'ب', '']];
  const found = findHeading(table);
  assert.equal(found.headerRow, 2);
  assert.deepEqual(found.mapping, {name: 0, grade: 1, classroom: 2, guardian: -1, phone: 3, notes: -1});
  const rows = mapRows(table, found.headerRow, found.mapping);
  assert.deepEqual(rows.map((r) => [r.row, r.name]), [[4, 'أحمد علي'], [7, 'سعد خالد']], 'blank rows and a repeated heading (a new page of a printed list) are left out; numbers are file rows');
  assert.equal(findHeading([['x', 'y'], ['1', '2']]).headerRow, -1, 'no heading');
  assert.equal(findHeading([['الاسم'], ['أحمد']]).headerRow, -1, 'one recognised column is not enough to be sure');
  const real = await readTableFile(fixture('openpyxl.xlsx'));
  const heading = findHeading(real);
  assert.equal(heading.headerRow, 0);
  assert.deepEqual(heading.mapping, {name: 0, grade: 1, classroom: 2, guardian: 3, phone: 4, notes: 5});
  assert.deepEqual(mapRows(real, 0, heading.mapping).map((r) => r.row), [2, 3, 5, 6], 'the blank row 4 is skipped but keeps its number');
  assert.deepEqual(mapRows([['a', 'x'], ['b', 'y']], -1, {...emptyMapping(), name: 0}).map((r) => [r.row, r.name]), [[1, 'a'], [2, 'b']], 'with no heading every row is data, from row 1');
});
await check('one row: what is required, what is only a warning', () => {
  const ok = cleanRow({name: '  أحمد  علي ', grade: 'الرابع', classroom: 'أ', guardian: 'علي', phone: '501234567', notes: 'ملاحظة'});
  assert.deepEqual(ok, {clean: {name: 'أحمد علي', grade: 'الرابع', classroom: 'أ', guardian: 'علي', phone: '0501234567', notes: 'ملاحظة'}, problems: [], warnings: []});
  assert.deepEqual(cleanRow({name: 'ا', grade: 'x', classroom: 'y'}).problems, ['name']);
  assert.deepEqual(cleanRow({name: 'أحمد', grade: '', classroom: ''}).problems, ['grade', 'classroom']);
  assert.deepEqual(cleanRow({}).problems, ['name', 'grade', 'classroom']);
  assert.deepEqual(cleanRow({name: 'ن'.repeat(151), grade: 'g', classroom: 'c'}).problems, ['long']);
  assert.deepEqual(cleanRow({name: 'أحمد', grade: 'g'.repeat(51), classroom: 'c'}).problems, ['long']);
  assert.deepEqual(cleanRow({name: 'أحمد', grade: 'g', classroom: 'c', guardian: 'و'.repeat(151)}).problems, ['long']);
  assert.deepEqual(cleanRow({name: 'ن'.repeat(150), grade: 'g'.repeat(50), classroom: 'c'.repeat(50), guardian: 'و'.repeat(150)}).problems, [], 'exactly at the limit is fine');
  const bad = cleanRow({name: 'أحمد', grade: 'g', classroom: 'c', phone: '123', notes: 'ن'.repeat(3100)});
  assert.deepEqual(bad.problems, []);
  assert.deepEqual(bad.warnings, ['phone_invalid', 'notes_trimmed']);
  assert.equal(bad.clean.phone, '');
  assert.equal(bad.clean.notes.length, IMPORT_LIMITS.notes);
  assert.equal(cleanRow({name: 'أحمد', grade: 'g', classroom: 'c', phone: 5}).warnings.length, 0, 'a number that is not text is just empty');
  for (const problem of ['name', 'grade', 'classroom', 'long']) assert.ok(PROBLEM_TEXT[problem].ar && PROBLEM_TEXT[problem].en);
  for (const warning of ['phone_invalid', 'notes_trimmed', 'new_grade', 'new_classroom', 'name_elsewhere']) assert.ok(WARNING_TEXT[warning].ar && WARNING_TEXT[warning].en);
});

const raw = (row, name, grade, classroom, guardian = '', phone = '', notes = '') => ({row, name, grade, classroom, guardian, phone, notes});
const ex = (id, name, grade, classroom, guardian = '', phone = '', active = 1) => ({id, name, grade, classroom, guardian, phone, active});
await check('every row ends up in exactly one state', () => {
  const existing = [
    ex('1', 'أحمد علي', 'الرابع', 'أ', 'علي', '0501111111'),
    ex('2', 'سارة خالد', 'الرابع', 'ب', '', ''),
    ex('3', 'نورة سعد', 'الخامس', 'أ', 'سعد', '0502222222', 0),
    ex('4', 'محمد فهد', 'الخامس', 'ب'),
  ];
  const rows = [
    raw(2, 'أحمد علي', 'الرابع', 'أ', 'علي', '0501111111'),
    raw(3, 'احمد  علي', 'الرابع', 'ا', 'علي', ''),
    raw(4, 'سارة خالد', 'الرابع', 'ب', 'خالد', '٠٥٠٣٣٣٣٣٣٣'),
    raw(5, 'نورة سعد', 'الخامس', 'أ', 'سعد'),
    raw(6, 'فهد عمر', 'الرابع', 'أ'),
    raw(7, 'فهد عمر', 'الرابع', 'أ', 'عمر'),
    raw(8, '', 'الرابع', 'أ'),
    raw(9, 'محمد فهد', 'السادس', 'أ'),
    raw(10, 'ليلى ناصر', 'الأول', 'ج', '', '12'),
    raw(11, 'ريم ناصر', 'الرابع', 'د'),
  ];
  const skip = classify(rows, existing, DEFAULT_OPTIONS);
  assert.deepEqual(skip.map((r) => r.status), ['exists', 'duplicate', 'exists', 'archived', 'add', 'duplicate', 'invalid', 'similar', 'add', 'add']);
  assert.equal(skip[0].existingId, '1');
  assert.equal(skip[3].existingId, '3', 'the archived student is found, not added again');
  assert.deepEqual(skip[6].problems, ['name']);
  assert.deepEqual(skip[7].warnings, ['new_grade', 'name_elsewhere'], 'a skipped row still says why');
  assert.ok(skip[7].warnings.includes('name_elsewhere'));
  assert.deepEqual(skip[8].warnings, ['phone_invalid', 'new_grade']);
  assert.deepEqual(skip[9].warnings, ['new_classroom']);
  assert.deepEqual(skip[4].warnings, [], 'fahd omar: known grade and class');
  const summary = summarize(skip);
  assert.deepEqual(summary, {add: 3, update: 0, same: 0, exists: 2, archived: 1, duplicate: 2, similar: 1, invalid: 1, total: 10, warnings: 3});
  assert.equal(Object.values(summary).length, 10);
  const update = classify(rows, existing, {updateExisting: true, sameName: 'add'});
  assert.deepEqual(update.map((r) => r.status), ['same', 'duplicate', 'update', 'archived', 'add', 'duplicate', 'invalid', 'add', 'add', 'add']);
  assert.deepEqual(update[2].changes, ['guardian', 'phone'], 'sara: a guardian and a number she did not have');
  assert.equal(update[2].clean.phone, '0503333333', 'Arabic digits read');
  assert.deepEqual(update[7].warnings.includes('name_elsewhere'), true, 'allowed, but flagged');
  assert.deepEqual(update.filter((r) => WRITES.includes(r.status)).map((r) => r.row), [4, 6, 9, 10, 11]);
  for (const status of Object.keys(summary).filter((k) => !['total', 'warnings'].includes(k))) assert.ok(STATUS_TEXT[status].ar && STATUS_TEXT[status].en, status);
  assert.deepEqual(classify([], existing), []);
  assert.deepEqual(classify([raw(1, 'x y', 'g', 'c')], []).map((r) => [r.status, r.warnings]), [['add', []]], 'into an empty school nothing is "new"');
});
await check('updating an existing student: only the guardian and number, only what the file has, never an empty cell over a value', () => {
  const existing = [ex('1', 'أحمد علي', 'الرابع', 'أ', 'علي', '0501111111')];
  const only = (guardian, phone) => classify([raw(2, 'أحمد علي', 'الرابع', 'أ', guardian, phone)], existing, {updateExisting: true, sameName: 'skip'})[0];
  assert.deepEqual([only('', '').status, only('', '').changes], ['same', []], 'empty cells change nothing');
  assert.deepEqual([only('علي', '0501111111').status], ['same']);
  assert.deepEqual([only('والد أحمد', '').status, only('والد أحمد', '').changes], ['update', ['guardian']]);
  assert.deepEqual([only('', '0509999999').status, only('', '0509999999').changes], ['update', ['phone']]);
  assert.deepEqual(only('', '12').status, 'same', 'an invalid number is not an update (it is only a warning)');
  assert.equal(classify([raw(2, 'أحمد علي', 'الرابع', 'أ', 'x', '0509999999')], existing, {updateExisting: false, sameName: 'skip'})[0].status, 'exists', 'off by default');
});
await check('a 3000-row file is classified fast', () => {
  const existing = Array.from({length: 3000}, (_, i) => ex(`e${i}`, `طالب ${i}`, `الصف ${i % 9}`, String(i % 7)));
  const rows = Array.from({length: 3000}, (_, i) => raw(i + 2, `طالب ${i + 1500}`, `الصف ${(i + 1500) % 9}`, String((i + 1500) % 7)));
  const started = Date.now();
  const summary = summarize(classify(rows, existing, DEFAULT_OPTIONS));
  assert.ok(Date.now() - started < 2000, 'quick');
  assert.equal(summary.total, 3000);
  assert.equal(summary.exists + summary.add + summary.similar + summary.duplicate, 3000);
});

// ---- 3. Export -------------------------------------------------------------------------------------------------------------------
const roster = [
  {name: 'سارة محمد', grade: 'الصف الخامس', classroom: 'ب', guardian: 'محمد', phone: '0551234567', notes: 'حساسية', active: 1},
  {name: 'أحمد خالد', grade: 'الصف الرابع', classroom: 'أ', guardian: 'خالد', phone: '0501234567', notes: '', active: 1},
  {name: 'باسل عمر', grade: 'الصف الرابع', classroom: 'أ', guardian: 'عمر', phone: '0509999999', notes: 'سطر\nثان', active: 1},
  {name: 'منى سعد', grade: 'الصف الرابع', classroom: 'ب', guardian: '', phone: '', notes: '', active: 0},
  {name: '=cmd|calc', grade: 'الصف الأول', classroom: '١٠', guardian: '', phone: '', notes: '', active: 1},
];
await check('the export is sorted like a school roll and says only what the screen knows', () => {
  const order = ['الصف الأول', 'الصف الثاني', 'الصف الثالث', 'الصف الرابع', 'الصف الخامس', 'الصف السادس', 'الأول المتوسط', 'الثاني المتوسط', 'الثالث المتوسط', 'الأول الثانوي', 'الثالث الثانوي'];
  assert.deepEqual([...order].reverse().sort((a, b) => gradeRank(a) - gradeRank(b)), order, 'by the order of the school years, not the alphabet');
  assert.ok(gradeRank('الصف الحادي عشر') === 11 && gradeRank('الصف الثاني عشر') === 12 && gradeRank('Grade 2') < gradeRank('Grade 10') && gradeRank('تمهيدي') === 999);
  assert.deepEqual(sortStudents([{name: 'ب', grade: 'تمهيدي', classroom: '1'}, {name: 'أ', grade: 'الصف الأول', classroom: '١٠'}, {name: 'ج', grade: 'الصف الأول', classroom: '٢'}]).map((s) => s.name), ['ج', 'أ', 'ب'], 'class 2 before class 10 even in Arabic digits; unknown grades last');
  assert.deepEqual(sortStudents(roster).map((s) => s.name), ['=cmd|calc', 'أحمد خالد', 'باسل عمر', 'منى سعد', 'سارة محمد']);
  const ar = exportRows(roster, {language: 'ar', notes: false, status: false});
  assert.deepEqual(ar[0], ['م', 'اسم الطالب', 'الصف', 'الفصل', 'ولي الأمر', 'جوال ولي الأمر']);
  assert.deepEqual(ar[2], ['2', 'أحمد خالد', 'الصف الرابع', 'أ', 'خالد', '0501234567']);
  assert.equal(ar.length, 6);
  const en = exportRows(roster, {language: 'en', notes: true, status: true});
  assert.deepEqual(en[0], ['#', 'Student name', 'Grade', 'Class', 'Guardian', 'Guardian mobile', 'Notes', 'Status']);
  assert.deepEqual(en[3], ['3', 'باسل عمر', 'الصف الرابع', 'أ', 'عمر', '0509999999', 'سطر\nثان', 'Active']);
  assert.equal(en.find((r) => r[1] === 'منى سعد')[7], 'Archived');
  assert.deepEqual(exportHeading({language: 'ar', notes: true, status: true}).slice(-2), ['ملاحظات', 'الحالة']);
  assert.equal(exportWidths({language: 'ar', notes: true, status: true}).length, exportHeading({language: 'ar', notes: true, status: true}).length);
  assert.equal(exportWidths({language: 'ar', notes: false, status: false}).length, 6);
  assert.deepEqual(exportRows([], {language: 'ar', notes: false, status: false}).length, 1, 'no students: just the heading');
  assert.equal(exportFileName('students', 'xlsx', '2026-11-30'), 'students-2026-11-30.xlsx');
  assert.equal(exportFileName('template', 'csv', ''), 'students-template.csv');
  for (const f of FIELDS) assert.ok(FIELD_LABELS[f].ar && FIELD_LABELS[f].en);
});
await check('Excel and CSV exports keep zeros, Arabic and line breaks, and CSV cannot carry a formula', async () => {
  for (const language of ['ar', 'en']) {
    const rows = exportRows(roster, {language, notes: true, status: true});
    const viaXlsx = await readTableFile(writeXlsx({sheet: 'x', rows, widths: exportWidths({language, notes: true, status: true}), rtl: language === 'ar'}));
    assert.deepEqual(viaXlsx, rows, `${language}: Excel returns exactly what was exported`);
    const viaCsv = await readTableFile(bytes(toCsv(rows)));
    const guarded = rows.map((row) => row.map((cell) => (/^[=+@\-\t\r]/.test(cell) ? `'${cell}` : cell)));
    assert.deepEqual(viaCsv, guarded, `${language}: CSV returns the export, with a leading apostrophe on anything a spreadsheet could run as a formula`);
  }
  assert.ok(toCsv(exportRows(roster, {language: 'ar', notes: false, status: false})).includes("'=cmd|calc"));
});
await check('what is exported can be imported back with nothing to do', async () => {
  const students = roster.map((s, i) => ({...s, id: String(i)}));
  for (const language of ['ar', 'en']) for (const kind of ['xlsx', 'csv']) {
    const opts = {language, notes: true, status: false};
    const rows = exportRows(students, opts);
    const table = await readTableFile(kind === 'xlsx' ? writeXlsx({rows}) : bytes(toCsv(rows)));
    const heading = findHeading(table);
    assert.equal(heading.headerRow, 0, `${language} ${kind}`);
    assert.deepEqual(heading.mapping, {name: 1, grade: 2, classroom: 3, guardian: 4, phone: 5, notes: 6}, 'the "#" column is ignored');
    const results = classify(mapRows(table, 0, heading.mapping), students, {updateExisting: true, sameName: 'skip'});
    assert.deepEqual([...new Set(results.map((r) => r.status))].sort(), ['archived', 'same'].sort(), `${language} ${kind}: nothing would be added or changed`);
  }
});
await check('the template reads as five-column input and imports cleanly', async () => {
  for (const language of ['ar', 'en']) {
    const rows = templateRows(language);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[0], FIELDS.map((f) => FIELD_LABELS[f][language]));
    for (const table of [await readTableFile(writeXlsx({rows})), await readTableFile(bytes(toCsv(rows)))]) {
      const heading = findHeading(table);
      assert.deepEqual(heading.mapping, {name: 0, grade: 1, classroom: 2, guardian: 3, phone: 4, notes: 5});
      assert.deepEqual(summarize(classify(mapRows(table, 0, heading.mapping), [])).add, 2);
    }
  }
});

// The PDF is drawn on a recorder: the layout is checked here; the real jsPDF and the Arabic font are the same ones the file-card PDF uses.
function recorder() {
  const calls = [];
  let size = 9, page = 1, fill = null;
  const doc = {
    calls, get pages() { return page; },
    setFont() {}, setTextColor() {}, setDrawColor() {}, setLineWidth() {},
    setFontSize(value) { size = value; },
    setFillColor(r, g, b) { fill = [r, g, b].join(','); },
    rect(x, y, w, h, style) { calls.push({op: 'rect', x, y, w, h, style, fill, page}); },
    line(x1, y1, x2, y2) { calls.push({op: 'line', x1, y1, x2, y2, page}); },
    text(text, x, y, options) { calls.push({op: 'text', lines: Array.isArray(text) ? text : [text], x, y, align: options?.align, size, page}); },
    addPage() { page += 1; },
    getTextWidth(text) { return [...text].length * size * 0.18; },
    splitTextToSize(text, width) {
      const lines = [];
      let line = '';
      for (const word of text.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (line && this.getTextWidth(next) > width) { lines.push(line); line = word; } else line = next;
      }
      if (line) lines.push(line);
      return lines;
    },
  };
  return doc;
}
const many = (n) => Array.from({length: n}, (_, i) => ({name: `طالب رقم ${i + 1} من الدفعة`, grade: 'الصف الرابع', classroom: String((i % 6) + 1), guardian: `ولي ${i + 1}`, phone: '05' + String(10000000 + i), notes: i % 5 === 0 ? 'ملاحظة طويلة جدًا '.repeat(12) : '', active: 1}));
const pdfOptions = (extra = {}) => ({language: 'ar', title: 'دليل الطلاب', subtitle: 'مدرسة الاختبار  •  2026-11-30  •  120 طالب', page: {width: 210, height: 297}, weights: [7, 60, 30, 14, 44, 26], pageWord: 'صفحة', ofWord: 'من', ...extra});
await check('PDF: pages, repeated heading, footer, right-to-left columns, nothing outside the page', () => {
  assert.deepEqual(pageSizes(0, 297), [0]);
  assert.deepEqual(pageSizes(5, 297), [5]);
  const per = pageSizes(120, 297);
  assert.equal(per.reduce((a, b) => a + b, 0), 120);
  assert.equal(per[0], rowsPerPage(297, true));
  assert.ok(per[0] < per[1], 'the first page carries the title, so fewer rows');
  assert.ok(rowsPerPage(297, true) >= 25 && rowsPerPage(210, true) >= 12 && rowsPerPage(1, true) === 1);
  const doc = recorder();
  const rows = exportRows(many(120), {language: 'ar', notes: false, status: false});
  const pages = drawStudentsPdf(doc, rows, pdfOptions());
  assert.equal(pages, per.length);
  assert.equal(doc.pages, pages);
  const texts = doc.calls.filter((c) => c.op === 'text');
  for (const t of texts) {
    assert.ok(t.x >= 0 && t.x <= 210 && t.y >= 0 && t.y <= 297, `inside the page: ${JSON.stringify(t.lines)} at ${t.x},${t.y}`);
    assert.ok(t.y <= 297 - 5, 'above the bottom edge');
  }
  const heads = doc.calls.filter((c) => c.op === 'rect' && c.fill === '227,240,234');
  assert.equal(heads.length, pages, 'the heading is repeated on every page');
  for (let p = 1; p <= pages; p++) assert.ok(texts.some((t) => t.page === p && t.lines[0] === `صفحة ${p} من ${pages}`), `footer on page ${p}`);
  assert.ok(texts.some((t) => t.page === 1 && t.lines[0] === 'دليل الطلاب' && t.size === 16));
  assert.ok(!texts.some((t) => t.page === 2 && t.lines[0] === 'دليل الطلاب'), 'the title is on the first page only');
  // every student is drawn once, in order, and a row is below the one before
  const names = texts.filter((t) => /^طالب رقم \d+ من الدفعة$/.test(t.lines[0]));
  assert.equal(names.length, 120);
  names.forEach((t, i) => assert.equal(t.lines[0], `طالب رقم ${rows[i + 1][1].match(/\d+/)[0]} من الدفعة`));
  for (let i = 1; i < names.length; i++) assert.ok(names[i].page > names[i - 1].page || names[i].y > names[i - 1].y, 'rows go down the page');
  // right to left: the number column is at the right edge, the mobile column at the left, texts right aligned
  const number = texts.find((t) => t.page === 1 && t.lines[0] === '1' && t.align === 'right');
  const phone = texts.find((t) => t.page === 1 && /^05\d{8}$/.test(t.lines[0]));
  assert.ok(number.x > 190 && phone.x < 60, `number at ${number.x}, phone at ${phone.x}`);
  assert.ok(texts.filter((t) => t.y > 30).every((t) => t.align === 'right' || t.align === 'center'));
  // no text is wider than its column
  const widths = [7, 60, 30, 14, 44, 26].map((w) => (w / 181) * 186);
  for (const t of texts.filter((x) => x.y > 38 && x.y < 285)) for (const line of t.lines) assert.ok([...line].length * t.size * 0.18 <= Math.max(...widths) + 0.01, `fits: ${line}`);
});
await check('PDF: English runs left to right; long values shrink then end in "…"; notes get two lines', () => {
  const doc = recorder();
  drawStudentsPdf(doc, exportRows(many(4), {language: 'en', notes: true, status: true}), pdfOptions({language: 'en', title: 'Student directory', subtitle: 'x', page: {width: 297, height: 210}, weights: [7, 60, 30, 14, 44, 26, 70, 14], pageWord: 'Page', ofWord: 'of'}));
  const texts = doc.calls.filter((c) => c.op === 'text');
  const number = texts.find((t) => t.lines[0] === '1');
  const status = texts.find((t) => t.lines[0] === 'Active');
  assert.ok(number.x < 30 && status.x > 250 && number.align === 'left', 'left to right');
  assert.ok(texts.some((t) => t.lines.length === 2 && t.lines[1].endsWith('…')), 'a long note takes two lines and ends with …');
  assert.ok(texts.some((t) => t.lines[0] === 'Page 1 of 1'));
  const doc2 = recorder();
  doc2.setFontSize(9);
  assert.deepEqual(fitLines(doc2, 'قصير', 40, 1), ['قصير']);
  assert.deepEqual(fitLines(doc2, '', 40, 1), []);
  assert.deepEqual(fitLines(doc2, '   ', 40, 1), []);
  const cut = fitLines(doc2, 'كلمة '.repeat(40), 30, 1);
  assert.equal(cut.length, 1);
  assert.ok(cut[0].endsWith('…') && doc2.getTextWidth(cut[0]) <= 30);
  assert.equal(fitLines(doc2, 'كلمة '.repeat(40), 30, 3).length, 3);
  const small = recorder();
  drawStudentsPdf(small, [exportHeading({language: 'ar', notes: false, status: false}), ['1', 'اسم طويل جدا '.repeat(9), 'الصف', 'أ', '', '']], pdfOptions());
  const longName = small.calls.find((c) => c.op === 'text' && c.lines[0].startsWith('اسم طويل'));
  assert.ok(longName.size < 9 && longName.size >= PDF_LAYOUT.minFont, 'shrunk a little before it was cut');
  assert.ok(longName.lines[0].endsWith('…'));
  const empty = recorder();
  assert.equal(drawStudentsPdf(empty, [exportHeading({language: 'ar', notes: false, status: false})], pdfOptions()), 1, 'no students: one page with the heading');
});

// ---- 4. The route, through the real gateway, on a real database ---------------------------------------------------------------------
const harness = await createHarness();
try {
  const {sessions, serve, schoolByKey, tenancy, gate, DB} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const deputyA = sessions.deputy.a, deputyB = sessions.deputy.b;
  const run = async (cookie, body, init = {}) => {
    const response = await serve(cookie, '/api/student-import', {method: 'POST', body, ...init});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const inSchool = (school, fn) => tenancy.runWithSchool({schoolId: school.id, role: 'main_admin', identity: 'test'}, fn);
  const rowsOf = (school, sql, ...params) => inSchool(school, async () => (await tenancy.getTenantDb().prepare(sql).bind(...params).all()).results);
  const studentsOf = (school) => rowsOf(school, 'SELECT * FROM students ORDER BY name, grade, classroom');
  const sendRows = (list) => list.map((r, i) => ({row: i + 2, name: '', grade: '', classroom: '', guardian: '', phone: '', notes: '', ...r}));
  const body = (op, list, options = {}) => ({op, rows: sendRows(list), options});
  const startA = await studentsOf(A), startB = await studentsOf(B);
  const startSettingsA = await rowsOf(A, "SELECT * FROM settings WHERE id='lastStudentImport'");

  await check('who may import: Student Affairs and the administrator; everyone else stopped at the gateway', async () => {
    for (const [who, cookie] of Object.entries({anonymous: '', 'parent A': sessions.parent.a, 'manager A': sessions.manager.a, 'cafeteria admin': sessions.fushatiAdmin, 'cafeteria agent': sessions.fushatiAgent})) {
      const g = await gate(cookie, '/api/student-import', {method: 'POST'});
      assert.equal(g.allowed, false, who);
      const r = await run(cookie, body('preview', [{name: 'أحمد علي', grade: 'g', classroom: 'c'}]));
      assert.ok([401, 403].includes(r.status) || r.status === 302 || r.status === 307, `${who} -> ${r.status}`);
      assert.ok(!r.text.includes(A.marker), `${who}: nothing about the school`);
    }
    for (const [who, cookie] of Object.entries({'deputy A': deputyA, 'admin in A': sessions.admin.a})) assert.equal((await gate(cookie, '/api/student-import', {method: 'POST'})).allowed, true, who);
    assert.equal((await run(deputyA, body('preview', [{name: 'أحمد علي', grade: 'g', classroom: 'c'}]))).status, 200);
    assert.equal((await run(sessions.admin.a, body('preview', [{name: 'أحمد علي', grade: 'g', classroom: 'c'}]))).status, 200);
  });
  await check('a request from another site or a malformed one is refused before anything is read', async () => {
    const ok = body('preview', [{name: 'أحمد علي', grade: 'g', classroom: 'c'}]);
    assert.equal((await run(deputyA, ok, {headers: {origin: 'https://evil.example'}})).status, 403);
    for (const bad of ['x', 5, null, [], [1], {}, {op: 'delete', rows: []}, {op: 'preview'}, {op: 'preview', rows: []}, {op: 'preview', rows: 'x'}, {op: 'preview', rows: [null]}, {op: 'preview', rows: [5]}, {op: 'preview', rows: [[]]},
      {op: 'preview', rows: [{row: 0, name: 'x y'}]}, {op: 'preview', rows: [{row: 1.5, name: 'x y'}]}, {op: 'preview', rows: [{row: '2', name: 'x y'}]}, {op: 'preview', rows: [{name: 'x y'}]},
      {op: 'preview', rows: [{row: 2}, {row: 2}]}, {op: 'import', rows: Array.from({length: IMPORT_LIMITS.rows + 1}, (_, i) => ({row: i + 1}))}]) {
      const r = await run(deputyA, bad);
      assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 80));
      assert.ok(r.json.error);
    }
    assert.equal((await run(deputyA, {op: 'preview', rows: [{row: 2, name: 'x'.repeat(IMPORT_LIMITS.body + 10)}]})).status, 413);
    assert.deepEqual((await studentsOf(A)).length, startA.length, 'nothing was written');
  });
  await check('a preview tells what would happen and writes nothing', async () => {
    const list = [
      {name: 'ليث عبدالله', grade: 'الصف الرابع', classroom: 'أ', guardian: 'عبدالله', phone: '501234567'},
      {name: 'ليث عبدالله', grade: 'الصف الرابع', classroom: 'أ'},
      {name: '', grade: 'الصف الرابع', classroom: 'أ'},
      {name: 'جود ناصر', grade: 'الصف الرابع', classroom: 'ب', phone: '12'},
    ];
    const r = await run(deputyA, body('preview', list));
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.results.map((x) => [x.row, x.status]), [[2, 'add'], [3, 'duplicate'], [4, 'invalid'], [5, 'add']]);
    assert.deepEqual(r.json.results[3].warnings.filter((w) => w === 'phone_invalid'), ['phone_invalid']);
    assert.deepEqual(r.json.results[2].problems, ['name']);
    assert.equal(r.json.summary.add, 2); assert.equal(r.json.summary.total, 4);
    assert.equal(r.json.written, undefined);
    assert.deepEqual(await studentsOf(A), startA, 'not one row changed');
    assert.deepEqual(await rowsOf(A, "SELECT * FROM settings WHERE id='lastStudentImport'"), startSettingsA, 'and no import is recorded');
    assert.ok(!r.text.includes(A.marker) && !r.text.includes(B.marker), 'the answer does not repeat the school\'s own students');
    assert.deepEqual(Object.keys(r.json.results[0]).sort(), ['problems', 'row', 'status', 'warnings'], 'only the verdict, not the data, comes back');
  });
  await check('the import adds the new students with clean values, and only those', async () => {
    const list = [
      {name: '  ليث   عبدالله ', grade: 'الصف الرابع', classroom: 'أ', guardian: ' عبدالله ', phone: '٠٥٠١٢٣٤٥٦٧', notes: 'سطر 1\r\n\r\n\r\n\r\nسطر 2'},
      {name: 'جود ناصر', grade: 'الصف الرابع', classroom: 'ب', phone: '12'},
      {name: 'ريان سالم', grade: 'الصف الخامس', classroom: 'أ', phone: '+966 55 123 4567'},
      {name: 'ريان سالم', grade: 'الصف الخامس', classroom: 'أ'},
      {name: 'x', grade: 'الصف الخامس', classroom: 'أ'},
      {name: 'عبدالرحمن <img src=x onerror=alert(1)>', grade: 'الصف الخامس', classroom: 'أ'},
    ];
    const r = await run(deputyA, body('import', list));
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.written, {added: 4, updated: 0});
    assert.deepEqual(r.json.results.map((x) => x.status), ['add', 'add', 'add', 'duplicate', 'invalid', 'add']);
    const now = await studentsOf(A);
    assert.equal(now.length, startA.length + 4);
    const added = now.filter((s) => !startA.some((o) => o.id === s.id));
    const by = (name) => added.find((s) => s.name === name);
    assert.deepEqual([by('ليث عبدالله').grade, by('ليث عبدالله').classroom, by('ليث عبدالله').guardian, by('ليث عبدالله').phone, by('ليث عبدالله').notes, by('ليث عبدالله').active], ['الصف الرابع', 'أ', 'عبدالله', '0501234567', 'سطر 1\n\nسطر 2', 1]);
    assert.equal(by('جود ناصر').phone, '', 'a bad number is saved empty');
    assert.equal(by('ريان سالم').phone, '0551234567');
    assert.equal(by('عبدالرحمن <img src=x onerror=alert(1)>').name, 'عبدالرحمن <img src=x onerror=alert(1)>', 'kept as text; the screens never render names as HTML');
    assert.equal(new Set(added.map((s) => s.id)).size, 4, 'each has its own id');
    assert.ok(added.every((s) => /^[0-9a-f-]{36}$/.test(s.id) && s.created_at && s.created_at === s.updated_at));
    for (const old of startA) assert.deepEqual(now.find((s) => s.id === old.id), old, 'every earlier student is exactly as it was');
    const note = JSON.parse((await rowsOf(A, "SELECT value FROM settings WHERE id='lastStudentImport'"))[0].value);
    assert.deepEqual([note.added, note.updated, note.rows], [4, 0, 6]);
    assert.ok(note.actor && note.at);
    assert.deepEqual(await studentsOf(B), startB, 'school B did not change');
  });
  await check('running the same file again changes nothing', async () => {
    const before = await studentsOf(A);
    const list = [{name: 'ليث عبدالله', grade: 'الصف الرابع', classroom: 'أ', guardian: 'عبدالله', phone: '501234567'}, {name: 'جود ناصر', grade: 'الصف الرابع', classroom: 'ب'}, {name: 'ريان سالم', grade: 'الصف الخامس', classroom: 'أ'}];
    const r = await run(deputyA, body('import', list));
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.results.map((x) => x.status), ['exists', 'exists', 'exists']);
    assert.deepEqual(r.json.written, {added: 0, updated: 0});
    assert.deepEqual(await studentsOf(A), before);
    const sameSpelling = await run(deputyA, body('import', [{name: 'ليث   عبدالله', grade: 'الصف  الرابع', classroom: 'ا'}]));
    assert.equal(sameSpelling.json.results[0].status, 'exists', 'the same student written with another alef or spacing is the same student');
    assert.deepEqual(await studentsOf(A), before);
  });
  await check('a student added between the preview and the import is not added twice', async () => {
    const list = [{name: 'مشعل فيصل', grade: 'الصف السادس', classroom: 'ج'}];
    const preview = await run(deputyA, body('preview', list));
    assert.equal(preview.json.results[0].status, 'add');
    assert.equal((await run(deputyA, body('import', list))).json.written.added, 1);
    const late = await run(deputyA, body('import', list));
    assert.equal(late.json.results[0].status, 'exists', 'decided again from what is in the school now');
    assert.equal((await rowsOf(A, "SELECT id FROM students WHERE name='مشعل فيصل'")).length, 1);
  });
  await check('"update existing" changes the guardian and mobile only, never the name, class, notes or an archived student', async () => {
    const [target] = await rowsOf(A, "SELECT * FROM students WHERE name='ليث عبدالله'");
    await inSchool(A, () => tenancy.getTenantDb().prepare("UPDATE students SET notes='سري: حالة صحية', guardian='', phone='' WHERE id=?").bind(target.id).run());
    await inSchool(A, async () => {
      const db = tenancy.getTenantDb();
      await db.prepare("INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES('arch-1','طالب مؤرشف','الصف الأول','أ','قديم','0500000000','',0,'2020-01-01','2020-01-01')").run();
    });
    const before = await studentsOf(A);
    const list = [
      {name: 'ليث عبدالله', grade: 'الصف الرابع', classroom: 'أ', guardian: 'عبدالله الجديد', phone: '0507654321', notes: 'ملاحظة من الملف'},
      {name: 'جود ناصر', grade: 'الصف الرابع', classroom: 'ب', guardian: '', phone: ''},
      {name: 'ريان سالم', grade: 'الصف الخامس', classroom: 'أ', guardian: 'سالم', phone: ''},
      {name: 'طالب مؤرشف', grade: 'الصف الأول', classroom: 'أ', guardian: 'جديد', phone: '0509999999'},
    ];
    const off = await run(deputyA, body('import', list));
    assert.deepEqual(off.json.results.map((x) => x.status), ['exists', 'exists', 'exists', 'archived']);
    assert.deepEqual(await studentsOf(A), before, 'off by default: nothing changes');
    const on = await run(deputyA, body('import', list, {updateExisting: true}));
    assert.equal(on.status, 200, on.text);
    assert.deepEqual(on.json.results.map((x) => x.status), ['update', 'same', 'update', 'archived']);
    assert.deepEqual(on.json.results[0].changes, ['guardian', 'phone']);
    assert.deepEqual(on.json.written, {added: 0, updated: 2});
    const after = await studentsOf(A);
    const get = (rows, name) => rows.find((s) => s.name === name);
    const l = get(after, 'ليث عبدالله');
    assert.deepEqual([l.guardian, l.phone, l.notes, l.grade, l.classroom, l.active], ['عبدالله الجديد', '0507654321', 'سري: حالة صحية', 'الصف الرابع', 'أ', 1], 'guardian and number replaced; notes, name, grade and class are not touched');
    assert.notEqual(l.updated_at, get(before, 'ليث عبدالله').updated_at);
    assert.equal(l.created_at, get(before, 'ليث عبدالله').created_at);
    assert.deepEqual(get(after, 'جود ناصر'), get(before, 'جود ناصر'), 'an empty cell does not erase');
    assert.equal(get(after, 'ريان سالم').guardian, 'سالم');
    assert.equal(get(after, 'ريان سالم').phone, get(before, 'ريان سالم').phone, 'the number was empty in the file, so the saved one stays');
    assert.deepEqual(get(after, 'طالب مؤرشف'), get(before, 'طالب مؤرشف'), 'archived stays archived and unchanged');
    assert.equal(after.length, before.length);
    const again = await run(deputyA, body('import', list, {updateExisting: true}));
    assert.deepEqual(again.json.written, {added: 0, updated: 0}, 'idempotent');
  });
  await check('the same name in another class is skipped unless asked for', async () => {
    const list = [{name: 'ليث عبدالله', grade: 'الصف السادس', classroom: 'ب'}];
    const skip = await run(deputyA, body('import', list));
    assert.equal(skip.json.results[0].status, 'similar');
    assert.ok(skip.json.results[0].warnings.includes('name_elsewhere'));
    assert.equal(skip.json.written.added, 0);
    const add = await run(deputyA, body('import', list, {sameName: 'add'}));
    assert.equal(add.json.results[0].status, 'add');
    assert.ok(add.json.results[0].warnings.includes('name_elsewhere'));
    assert.equal((await rowsOf(A, "SELECT id FROM students WHERE name='ليث عبدالله'")).length, 2);
  });
  await check('one school never reads or changes another school\'s students', async () => {
    const beforeA = await studentsOf(A);
    const sameList = [{name: 'ليث عبدالله', grade: 'الصف الرابع', classroom: 'أ', guardian: 'والد في المدرسة ب', phone: '0511111111'}];
    const previewB = await run(deputyB, body('preview', sameList));
    assert.equal(previewB.json.results[0].status, 'add', 'a student who exists in school A is new in school B');
    assert.ok(!previewB.text.includes(A.marker));
    const importB = await run(deputyB, body('import', sameList, {updateExisting: true}));
    assert.deepEqual(importB.json.written, {added: 1, updated: 0});
    assert.deepEqual(await studentsOf(A), beforeA, 'school A is exactly as it was');
    const inB = await studentsOf(B);
    assert.equal(inB.length, startB.length + 1);
    assert.equal(inB.find((s) => s.name === 'ليث عبدالله').guardian, 'والد في المدرسة ب');
    assert.equal((await rowsOf(B, "SELECT value FROM settings WHERE id='lastStudentImport'")).length, 1);
    // and the settings row of A still describes A's own last import
    assert.equal(JSON.parse((await rowsOf(A, "SELECT value FROM settings WHERE id='lastStudentImport'"))[0].value).rows >= 1, true);
  });
  await check('a real file goes from the upload to the database', async () => {
    const table = await readTableFile(fixture('openpyxl.xlsx'));
    const heading = findHeading(table);
    const rows = mapRows(table, heading.headerRow, heading.mapping);
    const r = await run(deputyA, {op: 'import', rows, options: {}});
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json.results.map((x) => [x.row, x.status]), [[2, 'add'], [3, 'add'], [5, 'add'], [6, 'add']]);
    const saved = await rowsOf(A, "SELECT name, phone, notes FROM students WHERE name IN ('أحمد بن خالد الحربي','سارة محمد العتيبي','نورة سعد القحطاني','Mohammed Ali') ORDER BY name");
    assert.deepEqual(saved.map((s) => [s.name, s.phone]).sort(), [['Mohammed Ali', '0509876543'], ['أحمد بن خالد الحربي', '0501234567'], ['سارة محمد العتيبي', '0556781234'], ['نورة سعد القحطاني', '0551234567']].sort());
    assert.equal(saved.find((s) => s.name === 'نورة سعد القحطاني').notes, 'ملاحظة بعلامة & < > " \'');
  });
  await check('a big school: 1500 students in one import', async () => {
    const list = Array.from({length: 1500}, (_, i) => ({name: `طالب كبير ${i}`, grade: `الصف ${(i % 9) + 1}`, classroom: String((i % 8) + 1), guardian: `ولي ${i}`, phone: `05${String(20000000 + i)}`}));
    const started = Date.now();
    const r = await run(deputyA, body('import', list));
    assert.equal(r.status, 200, r.text.slice(0, 200));
    assert.deepEqual(r.json.written, {added: 1500, updated: 0});
    assert.equal((await rowsOf(A, "SELECT COUNT(*) AS n FROM students WHERE name LIKE 'طالب كبير %'"))[0].n, 1500);
    assert.ok(Date.now() - started < 60_000);
    const again = await run(deputyA, body('preview', list));
    assert.equal(again.json.summary.exists, 1500);
    // 3000 is the most one request may carry
    const max = await run(deputyA, body('preview', Array.from({length: IMPORT_LIMITS.rows}, (_, i) => ({name: `كثير ${i}`, grade: 'g', classroom: 'c'}))));
    assert.equal(max.status, 200);
    assert.equal(max.json.summary.add, IMPORT_LIMITS.rows);
  });
  // The school list the rest of the site reads (/api/data) needs the database library, which not every machine has; where it is, check it too.
const hasDrizzle = (() => { try { createRequire(import.meta.url).resolve('drizzle-orm/d1'); return true; } catch { return false; } })();
if (hasDrizzle) await check('the school list is still what the rest of the site reads', async () => {
    const response = await serve(deputyA, '/api/data');
    assert.equal(response.status, 200);
    const data = await response.json();
    const names = data.students.map((s) => s.name);
    assert.ok(names.includes('ليث عبدالله') && names.includes('Mohammed Ali') && names.includes('طالب كبير 1499'));
    assert.ok(data.students.every((s) => typeof s.id === 'string' && typeof s.active === 'number'));
    assert.ok(!JSON.stringify(data.students).includes('والد في المدرسة ب'), 'and nothing of the other school');
    assert.ok(DB);
  });
} finally {
  await harness.close();
}

console.log(`Student import and export: ${checks} checks. Files (CSV in every encoding and separator, Excel from four programs, safe refusal of PDF/xls/ods/zip bombs), column detection, phones read the same way as the visitor form, every row in exactly one state, export that imports back unchanged, PDF layout, and the route: no write on preview, idempotent re-runs, update touches only guardian and mobile, archived and other schools untouched, only Student Affairs and the administrator.`);
