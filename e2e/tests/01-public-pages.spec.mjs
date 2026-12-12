// Pages anyone can open: they load in a real browser, show the sign-in form, and nothing on them is broken.
import {expect, test} from '@playwright/test';
import {overflowsSideways, watch} from './support.mjs';

const SIGN_IN_PAGES = ['/login', '/parent-login', '/manager-login', '/admin-login', '/fushati-admin-login', '/fushati-agent-login'];

for (const pathname of SIGN_IN_PAGES) {
  test(`sign-in page ${pathname} loads and has the sign-in form`, async ({page, baseURL}) => {
    const problems = watch(page, baseURL);
    const response = await page.goto(pathname);
    expect(response?.status(), 'the page answers').toBeLessThan(400);
    await expect(page.locator('#identifier'), 'the user name or phone field').toBeVisible();
    await expect(page.locator('#password'), 'the password field').toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();
    expect(await page.locator('html').getAttribute('dir'), 'the page says which way it reads').toMatch(/rtl|ltr/);
    expect(await page.title()).not.toBe('');
    expect(await overflowsSideways(page), 'the page does not scroll sideways').toBe(false);
    expect(problems).toEqual([]);
  });
}

test('the password-reset request page loads', async ({page, baseURL}) => {
  const problems = watch(page, baseURL);
  const response = await page.goto('/forgot-password');
  expect(response?.status()).toBeLessThan(400);
  await expect(page.locator('form')).toBeVisible();
  expect(problems).toEqual([]);
});

test('the home page sends a visitor who is not signed in to the sign-in page', async ({page, baseURL}) => {
  const problems = watch(page, baseURL);
  await page.goto('/');
  await expect(page.locator('#password')).toBeVisible();
  expect(new URL(page.url()).pathname).toMatch(/login|gateway/);
  expect(problems).toEqual([]);
});

test('a wrong password shows the sign-in page again with a message, and signs nobody in', async ({page}) => {
  await page.goto('/login');
  await page.locator('#identifier').fill('nobody@example.invalid');
  await page.locator('#password').fill('not the right password');
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('#password')).toBeVisible();
  await expect(page.locator('.error')).toBeVisible();
  // From the browser's own cookie jar but outside the page, because the sign-in page's content-security-policy closes the page's own fetch.
  const data = await page.request.get('/api/data', {failOnStatusCode: false, maxRedirects: 0});
  expect(data.status(), 'school data is still closed').not.toBe(200);
});

test('the security headers are on a real page', async ({page}) => {
  const response = await page.goto('/login');
  const headers = response?.headers() || {};
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['content-security-policy'] || '').toContain("frame-ancestors 'none'");
  expect(headers['cache-control'] || '').toMatch(/no-store|no-cache|private/);
});
