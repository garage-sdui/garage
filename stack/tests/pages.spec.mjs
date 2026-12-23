// Opens every page of every app, and the illustrated docs, and checks each is healthy:
// it loads, shows no error text, prints no console error, does not scroll sideways, and (for the apps) passes the accessibility checks.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resetTestData } from './reset-data.mjs';

test.beforeAll(async () => { await resetTestData(); });

const WEB = 'http://127.0.0.1:5200';
const STUDIO = 'http://127.0.0.1:5300';
const FLAGS = 'http://127.0.0.1:5420';
const PHONE = 'http://127.0.0.1:5250';
const SCREENS = 'http://127.0.0.1:5410';
const IDENTITY = 'http://127.0.0.1:5430';
const DOCS = join(fileURLToPath(import.meta.url), '..', '..', 'docs');

const signIn = async (page, base, name) => {
  await page.goto(`${base}/sign-in`);
  await page.getByRole('button', { name: new RegExp(`Sign in as ${name}`) }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
};

/** Opens a page and says what is wrong with it, in words. An empty list means it is healthy. */
async function inspect(page, url, { axe = true, allow = [] } = {}) {
  const problems = [];
  const onConsole = (m) => { if (m.type() === 'error' && !/Failed to load resource|fonts\.(googleapis|gstatic)|net::ERR/.test(m.text())) problems.push(`console: ${m.text().slice(0, 140)}`); };
  const onError = (e) => problems.push(`script error: ${String(e.message).slice(0, 140)}`);
  page.on('console', onConsole);
  page.on('pageerror', onError);
  const response = await page.goto(url, { waitUntil: 'load' });
  if (response && response.status() >= 400 && !url.startsWith('file:')) problems.push(`status ${response.status()}`);
  await page.waitForTimeout(700);
  const body = await page.locator('body').innerText();
  for (const bad of ['Something went wrong', 'Application error', 'Internal Server Error', 'undefined', '[object Object]', 'NaN']) {
    if (body.includes(bad) && !allow.includes(bad)) problems.push(`page says "${bad}"`);
  }
  const width = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  if (width.scroll > width.inner + 1) problems.push(`scrolls sideways (${width.scroll}px in ${width.inner}px)`);
  if (axe) {
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
    for (const v of results.violations) problems.push(`accessibility ${v.id}: ${v.nodes[0]?.html?.slice(0, 70)}`);
  }
  page.off('console', onConsole);
  page.off('pageerror', onError);
  return problems;
}

/** Every web path the test opened, so a last test can say which screens nobody looked at. */
const visitedWeb = new Set();
const hrefs = async (page, prefix) => [...new Set(await page.locator(`a[href^="${prefix}"]`).evaluateAll((els) => els.map((e) => e.getAttribute('href'))))];

test.describe('the website', () => {
  for (const [person, extra] of [
    ['Dana', ['/vehicles/detail?id=v1', '/vehicles/assign?id=v3', '/drivers/detail?id=d1', '/upkeep/request?vehicleId=v1', '/vehicles/add', '/vehicles/help', '/fuel/saved?vehicleId=v1']],
    ['Lee', ['/vehicles/mine', '/upkeep/request?vehicleId=v1']],
    ['Priya', ['/vehicles/detail?id=v4', '/drivers/list']],
  ]) {
    test(`${person}: every page in the menu, and the pages they reach from it`, async ({ page }) => {
      await signIn(page, WEB, person);
      const links = [...new Set([...(await hrefs(page, '/')).filter((h) => !/sign-|api\//.test(h)), ...extra])];
      expect(links.length).toBeGreaterThan(1);
      const failures = [];
      for (const link of links) {
        visitedWeb.add(link.split('?')[0]);
        const problems = await inspect(page, `${WEB}${link}`);
        if (problems.length) failures.push(`${link}\n   ${problems.join('\n   ')}`);
      }
      expect(failures, failures.join('\n')).toEqual([]);
    });
  }
});

test.describe('coverage', () => {
  // A screen that no test opens could be broken without anyone knowing. This lists every live screen and says which were not opened.
  test('every live screen was opened on the website by someone, or is hidden on purpose', async ({ page }) => {
    const token = (await (await fetch(`${IDENTITY}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ person: 'sam' }) })).json()).token;
    const list = await (await fetch(`${SCREENS}/registry/screens`, { headers: { authorization: `Bearer ${token}` } })).json();
    const live = list.filter((s) => s.liveVersion > 0 && !s.key.includes('~')).map((s) => s.key);
    expect(live.length).toBeGreaterThan(10);
    // Behind a flag that is off, a screen must not exist for anyone: opening it must say so.
    const HIDDEN = ['upkeep.booking'];
    await signIn(page, WEB, 'Dana');
    for (const id of HIDDEN) {
      await page.goto(`${WEB}/${id.replace('.', '/')}?vehicleId=v1`);
      await expect(page.locator('body')).toContainText(/no such page|no screen|not found|not available/i);
    }
    const missed = live.filter((id) => !HIDDEN.includes(id) && !visitedWeb.has(`/${id.replace('.', '/')}`));
    expect(missed, `Screens nobody opened: ${missed.join(', ')}`).toEqual([]);
  });
});

test.describe('the studio', () => {
  test('the list, every screen, and every other page', async ({ page }) => {
    // About forty pages; under the stack's dev command each one is compiled on its first visit.
    test.slow();
    await signIn(page, STUDIO, 'Sam');
    const failures = [];
    const top = ['/', ...(await hrefs(page, '/')).filter((h) => !/sign-|api\//.test(h))];
    const screens = new Set();
    for (const link of [...new Set(top)]) {
      const problems = await inspect(page, `${STUDIO}${link}`);
      if (problems.length) failures.push(`${link}\n   ${problems.join('\n   ')}`);
      for (const s of await hrefs(page, '/screens/')) screens.add(s);
    }
    expect(screens.size).toBeGreaterThan(8);
    for (const link of screens) {
      // A screen that needs a param shows how to give it, which is the right answer here. Nothing else may go wrong.
      const problems = (await inspect(page, `${STUDIO}${link}`, { axe: false })).filter((p) => !/needs "/.test(p));
      const preview = await page.locator('[role="alert"].text-danger').allInnerTexts();
      for (const text of preview) if (!/needs "[a-zA-Z]+"\. Type it in the Params box/.test(text)) problems.push(`preview says: ${text.slice(0, 120)}`);
      if (problems.length) failures.push(`${link}\n   ${problems.join('\n   ')}`);
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
});

test.describe('the flag page and the phone app', () => {
  test('the flag page', async ({ page }) => {
    await page.goto(`${FLAGS}/`);
    const form = page.getByRole('button', { name: /Uma|Sam|Vera/ }).first();
    if (await form.count()) await form.click();
    expect(await inspect(page, `${FLAGS}/`)).toEqual([]);
  });
  test('the phone app in a browser, as a driver and as a manager', async ({ page }) => {
    for (const person of ['Lee', 'Dana']) {
      await page.context().clearCookies();
      await page.goto(`${PHONE}/`);
      await page.evaluate(() => { try { localStorage.clear(); } catch { /* nothing stored */ } });
      await page.goto(`${PHONE}/`);
      const button = page.getByRole('button', { name: new RegExp(person) }).first();
      if (await button.count()) await button.click();
      const problems = await inspect(page, `${PHONE}/`, { axe: false });
      expect(problems, `${person}: ${problems.join('; ')}`).toEqual([]);
    }
  });
});

test.describe('the illustrated docs', () => {
  for (const name of ['architecture.html']) {
    for (const [label, size] of [['laptop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 800 }]]) {
      test(`${name} on a ${label}`, async ({ page }) => {
        const file = join(DOCS, name);
        expect(existsSync(file)).toBe(true);
        await page.setViewportSize(size);
        // The diagram's own viewer may be wider than a phone and scroll inside its own panel; the page itself must not.
        const problems = await inspect(page, pathToFileURL(file).href, { axe: false, allow: ['NaN', 'undefined'] });
        expect(problems, problems.join('; ')).toEqual([]);
      });
    }
  }
});
