// THROWAWAY (never merged): prints screenshots of the report centre into the CI log as base64.
import {test} from '@playwright/test';
import {ADMIN_EMAIL, ADMIN_PASSWORD, api, signIn} from './support.mjs';

test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, 'not configured');
test.describe.configure({mode: 'serial'});
const stamp = Date.now().toString(36);

async function shot(page, name) {
  try {
    const project = test.info().project.name;
    const buffer = await page.screenshot({type: 'jpeg', quality: 62});
    const text = buffer.toString('base64');
    const parts = text.match(/.{1,3000}/g) || [];
    parts.forEach((part, index) => process.stdout.write(`SHOT|${project}|${name}|${index + 1}/${parts.length}|${part}\n`));
  } catch (error) { process.stdout.write(`SHOTFAIL|${name}|${String(error).slice(0, 200)}\n`); }
}
async function skipTour(page) {
  const skip = page.getByRole('button', {name: 'تخطي'});
  if (await skip.count()) await skip.first().click({timeout: 8000}).catch(() => {});
}

test('screenshots of the report centre', async ({page}) => {
  test.setTimeout(2 * 60_000);
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  const made = await api(page, '/api/admin', {op: 'create-school', data: {name: `مدرسة التقارير ${stamp}`, region: 'riyadh', city: 'riyadh', stage: 'general'}});
  await api(page, '/api/admin', {op: 'switch-school', data: {schoolId: made.json.schoolId}});
  for (const [i, name] of ['سلطان العتيبي', 'ريم الدوسري', 'عبدالله القحطاني'].entries()) await api(page, '/api/data', {op: 'student', data: {name, grade: 'الصف الأول', classroom: i % 2 ? 'ب' : 'أ', guardian: 'ولي أمر', phone: '055500010' + i, notes: ''}});
  await page.goto('/'); await page.waitForLoadState('networkidle'); await skipTour(page);
  await page.goto('/?screen=reports#reports'); await page.waitForLoadState('networkidle'); await skipTour(page); await page.waitForTimeout(1200);
  await shot(page, 'reports-cases');
  await page.locator('[data-report="absence-students"]').first().click({timeout: 8000}).catch(() => {});
  await page.waitForTimeout(600);
  await shot(page, 'reports-absence-students');
  await page.locator('[data-report="visitors"]').first().click({timeout: 8000}).catch(() => {});
  await page.waitForTimeout(800);
  await shot(page, 'reports-visitors');
});
