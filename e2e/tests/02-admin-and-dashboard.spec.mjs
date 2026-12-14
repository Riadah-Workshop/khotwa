// The system administrator signs in through the page, makes a school and a student, opens the school's dashboard and every screen in it,
// then a parent signs in with the temporary password the school was given. Runs in file order on one database.
import {expect, test} from '@playwright/test';
import {ADMIN_EMAIL, ADMIN_PASSWORD, api, dashboardScreens, overflowsSideways, signIn, watch} from './support.mjs';

test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, 'E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD are not set');
test.describe.configure({mode: 'serial'});

const stamp = Date.now().toString(36);
const SCHOOL = `مدرسة المتصفح ${stamp}`;
const STUDENT = `طالب المتصفح ${stamp}`;
const PHONE = `05${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;
let schoolId = '';
let parentPassword = '';

test('the administrator signs in on the sign-in page and reaches the administration console', async ({page, baseURL}) => {
  const problems = watch(page, baseURL);
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/admin/);
  await expect(page.locator('body')).not.toBeEmpty();
  await page.waitForLoadState('networkidle');
  expect((await page.locator('body').innerText()).length, 'the console shows something').toBeGreaterThan(100);
  await expect(page.locator('main[role="alert"].app-error'), 'the crash page is not showing').toHaveCount(0);
  expect(problems).toEqual([]);
});

test('the administrator makes a school, switches into it and adds a student', async ({page, baseURL}) => {
  const problems = watch(page, baseURL);
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  const made = await api(page, '/api/admin', {op: 'create-school', data: {name: SCHOOL, region: 'riyadh', city: 'riyadh', stage: 'general'}});
  expect(made.status, JSON.stringify(made.json)).toBe(200);
  schoolId = made.json.schoolId;
  expect(schoolId).toMatch(/^[a-f0-9]{12}$/);
  const switched = await api(page, '/api/admin', {op: 'switch-school', data: {schoolId}});
  expect(switched.status, JSON.stringify(switched.json)).toBe(200);
  const student = await api(page, '/api/data', {op: 'student', data: {name: STUDENT, grade: 'الصف الأول', classroom: 'أ', guardian: 'ولي أمر الاختبار', phone: PHONE, notes: ''}});
  expect(student.status, JSON.stringify(student.json)).toBe(200);
  const all = await api(page, '/api/data');
  expect(all.status).toBe(200);
  expect(all.json.students.map((row) => row.name)).toContain(STUDENT);
  expect(problems).toEqual([]);
});

test('the school dashboard opens with the school\'s name, and the students screen opens', async ({page, baseURL}, info) => {
  test.skip(!schoolId, 'the school was not made');
  const problems = watch(page, baseURL);
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  expect((await api(page, '/api/admin', {op: 'switch-school', data: {schoolId}})).status).toBe(200);
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('main[role="alert"].app-error'), 'the crash page is not showing').toHaveCount(0);
  await expect(page.locator('body'), 'the school the administrator switched into is the one on screen').toContainText(SCHOOL);
  // The first visit opens a guided tour over the page; a person skips it.
  const skip = page.getByRole('button', {name: 'تخطي'});
  if (await skip.count()) await skip.first().click();
  const screens = dashboardScreens();
  const studentsScreen = screens.find((screen) => /student/.test(screen));
  expect(studentsScreen, 'the dashboard has a students screen').toBeTruthy();
  await page.goto(`/?screen=${studentsScreen}#${studentsScreen}`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('main[role="alert"].app-error')).toHaveCount(0);
  expect((await page.locator('body').innerText()).trim().length, 'the students screen shows something').toBeGreaterThan(100);
  // The student list is a grade / class / student finder, so the name is not always on the page: this is recorded, not required (the API check is in the test before).
  info.annotations.push({type: 'student name on the students screen', description: String(await page.getByText(STUDENT).count())});
  expect(problems).toEqual([]);
});

test('every screen of the dashboard opens without an error', async ({page, baseURL}, info) => {
  test.skip(!schoolId, 'the school was not made');
  test.setTimeout(8 * 60_000);
  const screens = dashboardScreens();
  expect(screens.length, 'the screens were found in app/dashboard.tsx').toBeGreaterThan(10);
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  expect((await api(page, '/api/admin', {op: 'switch-school', data: {schoolId}})).status).toBe(200);
  const failures = [];
  const wide = [];
  for (const screen of screens) {
    const problems = watch(page, baseURL);
    await page.goto(`/?screen=${screen}#${screen}`);
    await page.waitForLoadState('networkidle');
    if (await page.locator('main[role="alert"].app-error').count()) problems.push('the crash page is showing');
    if ((await page.locator('body').innerText()).trim().length < 50) problems.push('the page is empty');
    if (await overflowsSideways(page)) wide.push(screen);
    if (problems.length) failures.push(`${screen}: ${problems.join(' | ')}`);
    page.removeAllListeners('pageerror');
    page.removeAllListeners('console');
    page.removeAllListeners('response');
    page.removeAllListeners('requestfailed');
  }
  if (wide.length) info.annotations.push({type: 'scrolls sideways', description: wide.join(', ')});
  expect(failures, failures.join('\n')).toEqual([]);
});

test('a parent signs in with the temporary password and reaches the parent page', async ({page, browser, baseURL}) => {
  test.skip(!schoolId, 'the school was not made');
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  expect((await api(page, '/api/admin', {op: 'switch-school', data: {schoolId}})).status).toBe(200);
  const students = (await api(page, '/api/data')).json.students;
  const studentId = students.find((row) => row.name === STUDENT).id;
  const made = await api(page, '/api/parents', {op: 'activate', phone: PHONE, studentIds: [studentId]});
  expect(made.status, JSON.stringify(made.json)).toBe(200);
  parentPassword = made.json.temporaryPassword;
  expect(parentPassword, 'a temporary password is handed to the school').toBeTruthy();

  const context = await browser.newContext({baseURL, locale: 'ar-SA'});
  const parent = await context.newPage();
  const problems = watch(parent, baseURL);
  await signIn(parent, PHONE, parentPassword);
  await parent.waitForLoadState('networkidle');
  expect(new URL(parent.url()).pathname, 'the parent lands on the parent page').toMatch(/\/parent|\/gateway/);
  await expect(parent.locator('main[role="alert"].app-error')).toHaveCount(0);
  // Asked from outside the page (the page's own security policy may refuse a script's request, which would prove nothing), with the parent's cookies.
  const own = (await context.request.get('/api/data', {failOnStatusCode: false, maxRedirects: 0})).status();
  expect(own, 'a parent can not read the school\'s data').not.toBe(200);
  // The temporary password must be changed first (lib/parent-password.ts): the parent is on the password page and the parent APIs wait.
  expect(new URL(parent.url()).pathname, 'a temporary password opens the password change first').toBe('/parent/password');
  const waiting = await context.request.get('/api/parent/status', {failOnStatusCode: false, maxRedirects: 0});
  expect(waiting.status(), 'the parent APIs wait for the new password').toBe(403);
  expect((await waiting.json()).code).toBe('password_change_required');
  const chosen = 'quiet harbour lanterns drift slowly';
  await parent.getByLabel('كلمة المرور الحالية (المؤقتة)', {exact: true}).fill(parentPassword);
  await parent.getByLabel('كلمة المرور الجديدة (12 حرفاً على الأقل)', {exact: true}).fill(chosen);
  await parent.getByLabel('أعد كتابة كلمة المرور الجديدة', {exact: true}).fill(chosen);
  await Promise.all([parent.waitForURL((url) => url.pathname === '/login', {timeout: 30_000}), parent.getByRole('button', {name: 'حفظ كلمة المرور'}).click()]);
  await signIn(parent, PHONE, chosen);
  await parent.waitForLoadState('networkidle');
  expect(new URL(parent.url()).pathname, 'with the new password the parent reaches the parent page').toBe('/parent');
  expect(problems).toEqual([]);
  await context.close();
});
