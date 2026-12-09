// The school code a new school gets on its own (lib/school-code.ts, the create-school step of app/api/admin/route.ts).
//   1. The code: its shape, the characters left out, no bias, and finding a free one
//   2. The route, through the real gateway on a real database: a school made without a code, with one, with an empty one, and the refusals
import assert from 'node:assert/strict';
import {SCHOOL_CODE_ALPHABET, SCHOOL_CODE_LENGTH, SCHOOL_CODE_PREFIX, newSchoolCode, randomSchoolCode} from '../lib/school-code.ts';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const check = (name, fn) => Promise.resolve(fn()).then(() => { checks += 1; }, (error) => { error.message = `${name}: ${error.message}`; throw error; });
// The pattern the edit step and the deletion step accept for a school code: a generated code must pass it.
const ACCEPTED = /^[A-Z0-9-]{2,25}$/;

// ---- 1. The code ----------------------------------------------------------------------------------------------------------------------

await check('a code has a fixed prefix and five characters that are easy to read', () => {
  for (let i = 0; i < 500; i++) {
    const code = randomSchoolCode();
    assert.match(code, /^KH-[A-HJ-KM-NP-Z2-9]{5}$/);
    assert.equal(code.length, SCHOOL_CODE_PREFIX.length + SCHOOL_CODE_LENGTH);
    assert.match(code, ACCEPTED);
    assert.doesNotMatch(code.slice(SCHOOL_CODE_PREFIX.length), /[ILO01]/);
  }
  assert.equal(SCHOOL_CODE_ALPHABET.length, 31);
});

await check('bytes that would favour some characters are skipped, so every character is equally likely', () => {
  // 256 = 8 * 31 + 8: a byte of 248 or more has no fair place, and is thrown away.
  const bytes = [250, 255, 248, 0, 1, 2, 3, 4, 247, 31, 62, ...new Array(5).fill(0)];
  const code = randomSchoolCode((target) => { target.set(bytes.slice(0, target.length)); return target; });
  assert.equal(code, 'KH-ABCDE');
});

await check('over many codes every character shows up about equally often', () => {
  const seen = new Map();
  for (let i = 0; i < 12000; i++) for (const ch of randomSchoolCode().slice(SCHOOL_CODE_PREFIX.length)) seen.set(ch, (seen.get(ch) ?? 0) + 1);
  assert.equal(seen.size, 31);
  const expected = (12000 * SCHOOL_CODE_LENGTH) / 31; // about 1935 each; the spread is about 43, so this allows nearly seven of them
  for (const [ch, n] of seen) assert.ok(Math.abs(n - expected) < 300, `${ch} came up ${n} times, expected about ${Math.round(expected)}`);
});

await check('a code that is already used is not given again', async () => {
  const given = ['KH-AAAAA', 'KH-AAAAA', 'KH-BBBBB', 'KH-CCCCC'];
  const used = new Set(['KH-AAAAA', 'KH-BBBBB']);
  const asked = [];
  const code = await newSchoolCode(async (c) => { asked.push(c); return used.has(c); }, () => given.shift());
  assert.equal(code, 'KH-CCCCC');
  assert.deepEqual(asked, ['KH-AAAAA', 'KH-AAAAA', 'KH-BBBBB', 'KH-CCCCC']);
});

await check('with no free code in a fair number of tries it stops instead of looping', async () => {
  let tries = 0;
  await assert.rejects(() => newSchoolCode(async () => true, () => { tries += 1; return 'KH-AAAAA'; }, 7), /free school code/);
  assert.equal(tries, 7);
});

// ---- 2. The route ---------------------------------------------------------------------------------------------------------------------

const harness = await createHarness();
try {
  const {sessions, serve, DB} = harness;
  const admin = sessions.admin.default;
  const base = {name: 'مدرسة الاختبار الجديدة', region: 'riyadh', city: 'riyadh', stage: 'general'};
  const create = async (data, cookie = admin) => {
    const response = await serve(cookie, '/api/admin', {method: 'POST', body: {op: 'create-school', data}});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const school = async (id) => DB.prepare('SELECT id,code,name,region,city,stage,active FROM khotwa_schools WHERE id=?').bind(id).first();
  const schoolCount = async () => (await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_schools').first()).n;

  await check('a school made without a code gets one, and the answer tells the code', async () => {
    const before = await schoolCount();
    const made = await create(base);
    assert.equal(made.status, 200, made.text);
    assert.match(made.json.code, /^KH-[A-HJ-KM-NP-Z2-9]{5}$/);
    assert.match(made.json.schoolId, /^[a-f0-9]{12}$/);
    assert.equal(await schoolCount(), before + 1);
    const row = await school(made.json.schoolId);
    assert.equal(row.code, made.json.code);
    assert.equal(row.name, base.name);
    assert.equal(row.active, 1);
    // The school is complete: its own tables exist and its settings carry its name.
    const settings = await DB.prepare(`SELECT value FROM "tenant_${made.json.schoolId}_settings" WHERE id='school'`).first();
    assert.equal(settings.value, base.name);
  });

  await check('two schools made one after the other have different codes', async () => {
    const one = await create({...base, name: 'مدرسة أولى للاختبار'});
    const two = await create({...base, name: 'مدرسة ثانية للاختبار'});
    assert.equal(one.status, 200);
    assert.equal(two.status, 200);
    assert.notEqual(one.json.code, two.json.code);
    assert.notEqual(one.json.schoolId, two.json.schoolId);
  });

  await check('an empty code (what the old form sent) is treated as no code', async () => {
    const made = await create({...base, code: ''});
    assert.equal(made.status, 200, made.text);
    assert.match(made.json.code, /^KH-/);
  });

  await check('a code that is sent is still kept, in capitals', async () => {
    const made = await create({...base, name: 'مدرسة برمز مخصص', code: 'my-code-7'});
    assert.equal(made.status, 200, made.text);
    assert.equal(made.json.code, 'MY-CODE-7');
    assert.equal((await school(made.json.schoolId)).code, 'MY-CODE-7');
  });

  await check('a code that another school already has is refused and nothing is made', async () => {
    const first = await create({...base, name: 'مدرسة صاحبة الرمز', code: 'dup-1'});
    assert.equal(first.status, 200, first.text);
    const before = await schoolCount();
    const taken = await create({...base, code: 'DUP-1'});
    assert.equal(taken.status, 409);
    const main = await create({...base, code: 'main'}); // the original school's own code
    assert.equal(main.status, 409);
    assert.equal(await schoolCount(), before);
  });

  await check('a code that does not fit the rules is refused', async () => {
    const before = await schoolCount();
    const bad = await create({...base, code: 'a b'});
    assert.ok(bad.status >= 400 && bad.status < 500, `status ${bad.status}`);
    assert.equal(await schoolCount(), before);
  });

  await check('the other checks of the step still apply: a valid place is needed', async () => {
    const before = await schoolCount();
    const lost = await create({...base, region: 'riyadh', city: 'jeddah'});
    assert.equal(lost.status, 400);
    assert.equal(await schoolCount(), before);
  });

  await check('only the system administrator can make a school', async () => {
    const before = await schoolCount();
    const deputy = await create(base, sessions.deputy.a);
    assert.ok([302, 303, 403].includes(deputy.status), `status ${deputy.status}`);
    const manager = await create(base, sessions.manager.a);
    assert.ok([302, 303, 403].includes(manager.status), `status ${manager.status}`);
    const parent = await create(base, sessions.parent.a);
    assert.ok([302, 303, 403].includes(parent.status), `status ${parent.status}`);
    assert.equal(await schoolCount(), before);
  });

  await check('a made code works where a code is typed again: the school can be edited and its code is accepted', async () => {
    const made = await create({...base, name: 'مدرسة لتعديل الرمز'});
    assert.match(made.json.code, ACCEPTED);
    const edit = await serve(admin, '/api/admin', {method: 'POST', body: {op: 'edit-school', data: {id: made.json.schoolId, name: 'مدرسة لتعديل الرمز', code: made.json.code, active: true, region: 'riyadh', city: 'riyadh', stage: 'general'}}});
    assert.equal(edit.status, 200, await edit.text());
    assert.equal((await school(made.json.schoolId)).code, made.json.code);
  });
} finally {
  await harness.close();
}

console.log(`School code test passed: ${checks} checks (code shape and fairness, free-code search, create without/with/empty/duplicate code, refusals, edit round trip).`);
