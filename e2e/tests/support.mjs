import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || '';
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || '';

/** What a person would call a broken screen: a script error, a server error, a missing script or style file, an error shown by the app's crash page. */
export function watch(page, baseURL) {
  const problems = [];
  const origin = new URL(baseURL).origin;
  page.on('pageerror', (error) => problems.push(`script error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (/Report Only/i.test(text)) return; // the report-only content security policy talks in the console
    if (/Failed to load resource/i.test(text)) return; // judged below, with the address and the status
    problems.push(`console error: ${text.slice(0, 300)}`);
  });
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin !== origin) return;
    const status = response.status();
    if (status >= 500) problems.push(`HTTP ${status} ${url.pathname}`);
    else if (status === 404 && /\.(js|css|woff2?|png|jpe?g|svg|ico|webp|webmanifest)$/.test(url.pathname)) problems.push(`missing file ${url.pathname}`);
  });
  page.on('requestfailed', (request) => {
    const url = new URL(request.url());
    if (url.origin === origin && !/net::ERR_ABORTED/.test(request.failure()?.errorText || '')) problems.push(`request failed ${url.pathname}: ${request.failure()?.errorText}`);
  });
  return problems;
}

/** True when the page is wider than the screen (a sideways scroll on a phone). */
export const overflowsSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

/** The dashboard's own screen ids, read from the source so a new screen is tested without touching this file. */
export function dashboardScreens() {
  const source = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'app', 'dashboard.tsx'), 'utf8');
  const nav = /const NAV=\[(.*?)\] as const;/s.exec(source)?.[1] || '';
  return [...new Set([...nav.matchAll(/\['([a-z0-9-]+)',\s*'/g)].map((match) => match[1]))];
}

/** Signs in through the real sign-in page with the typed words, as a person would. */
export async function signIn(page, identifier, password) {
  await page.goto('/login');
  await page.locator('#identifier').fill(identifier);
  await page.locator('#password').fill(password);
  await Promise.all([page.waitForURL((url) => !/\/login$/.test(url.pathname), {timeout: 30_000}), page.locator('button[type="submit"]').click()]);
}

/** A request from inside the page, so the browser adds its own origin and cookies like the site's own scripts do. */
export function api(page, pathname, body) {
  return page.evaluate(async ({pathname, body}) => {
    const response = await fetch(pathname, body === undefined ? {} : {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
    let json = null;
    try { json = await response.json(); } catch { /* not JSON */ }
    return {status: response.status, json};
  }, {pathname, body});
}
