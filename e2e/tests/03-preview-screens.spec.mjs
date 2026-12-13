// THROWAWAY (never merged): prints screenshots of the new screens into the CI log as base64 so they can be looked at.
import {test} from '@playwright/test';
import {ADMIN_EMAIL, ADMIN_PASSWORD, api, signIn} from './support.mjs';

test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, 'not configured');
test.describe.configure({mode: 'serial'});

const stamp = Date.now().toString(36);
const SCHOOL = `مدرسة العرض ${stamp}`;
const PHONE = `05${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;

async function shot(page, name, full = false) {
  try {
    const project = test.info().project.name;
    const buffer = await page.screenshot({type: 'jpeg', quality: 62, fullPage: full});
    const text = buffer.toString('base64');
    const parts = text.match(/.{1,3000}/g) || [];
    parts.forEach((part, index) => process.stdout.write(`SHOT|${project}|${name}|${index + 1}/${parts.length}|${part}\n`));
  } catch (error) { process.stdout.write(`SHOTFAIL|${name}|${String(error).slice(0, 200)}\n`); }
}
async function skipTour(page) {
  const skip = page.getByRole('button', {name: 'تخطي'});
  if (await skip.count()) await skip.first().click().catch(() => {});
}

test('screenshots of the new screens', async ({page, browser, baseURL}) => {
  test.setTimeout(6 * 60_000);
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  const made = await api(page, '/api/admin', {op: 'create-school', data: {name: SCHOOL, region: 'riyadh', city: 'riyadh', stage: 'general'}});
  const schoolId = made.json.schoolId;
  await api(page, '/api/admin', {op: 'switch-school', data: {schoolId}});
  const names = ['سلطان بن فهد العتيبي', 'ريم بنت خالد الدوسري', 'عبدالله بن ناصر القحطاني', 'لينا بنت سعد الشمري'];
  for (const [i, name] of names.entries()) await api(page, '/api/data', {op: 'student', data: {name, grade: i < 2 ? 'الصف الأول' : 'الصف الثاني', classroom: i % 2 ? 'ب' : 'أ', guardian: 'ولي أمر', phone: i < 2 ? PHONE : '0555000' + (100 + i), notes: ''}});
  // Visits: three requests, one moved forward.
  for (const [i, who] of ['محمد الغامدي', 'سارة الحربي', 'فيصل المطيري'].entries()) {
    await api(page, '/api/visits', {op: 'create', id: crypto.randomUUID(), name: who, phone: '05511122' + (30 + i), reason: i === 1 ? 'استئذان طالب' : 'سؤال عن طالب', target: i === 2 ? 'وكيل الشؤون' : '', hasChild: i < 2, childName: names[i], childClass: 'الأول'});
  }
  const list = await api(page, '/api/visits?from=&to=');
  const first = (list.json?.visits || [])[0];
  if (first) await api(page, '/api/visits', {op: 'update', id: first.id, revision: first.revision, status: 'inside'});

  await page.goto('/'); await page.waitForLoadState('networkidle'); await skipTour(page);
  for (const [screen, name] of [['services', 'agent-services'], ['visitors', 'visitors'], ['file-cards', 'file-cards-select'], ['students', 'students']]) {
    await page.goto(`/?screen=${screen}#${screen}`); await page.waitForLoadState('networkidle'); await skipTour(page);
    await page.waitForTimeout(600);
    await shot(page, name);
  }
  // The stickers: choose some and open the preview.
  await page.goto('/?screen=file-cards#file-cards'); await page.waitForLoadState('networkidle'); await skipTour(page);
  const boxes = page.locator('.student-file-roster input[type="checkbox"]');
  const count = await boxes.count();
  for (let i = 0; i < Math.min(count, 3); i++) await boxes.nth(i).check().catch(() => {});
  await shot(page, 'file-cards-chosen');
  await page.locator('button.primary', {hasText: 'معاينة'}).first().click().catch(() => {});
  await page.waitForTimeout(800);
  await shot(page, 'file-cards-preview');

  // The parent: one phone with two children.
  const students = (await api(page, '/api/data')).json.students;
  const ids = students.filter((s) => s.phone === PHONE).map((s) => s.id);
  const activated = await api(page, '/api/parents', {op: 'activate', phone: PHONE, studentIds: ids});
  const password = activated.json?.temporaryPassword;
  if (password) {
    const context = await browser.newContext({baseURL, locale: 'ar-SA', viewport: page.viewportSize(), isMobile: test.info().project.name === 'phone', hasTouch: test.info().project.name === 'phone'});
    const parent = await context.newPage();
    await signIn(parent, PHONE, password);
    await parent.waitForLoadState('networkidle');
    await skipTour(parent);
    await parent.waitForTimeout(800);
    await shot(parent, 'parent-overview');
    await parent.getByRole('button', {name: 'المزيد'}).first().click().catch(() => {});
    await parent.waitForTimeout(400);
    await shot(parent, 'parent-menu');
    await parent.keyboard.press('Escape');
    await parent.getByRole('tab', {name: /الحضور/}).first().click().catch(() => {});
    await parent.waitForTimeout(400);
    await shot(parent, 'parent-attendance');
    await context.close();
  }
});
