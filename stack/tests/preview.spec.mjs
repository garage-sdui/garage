import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

// A pull request's screens in a preview space of their own: shown when the address says so, and nowhere else.
const WEB = 'http://127.0.0.1:5200';
const SCREENS = 'http://127.0.0.1:5410';
const IDENTITY = 'http://127.0.0.1:5430';
const SPACE = 'demo-help';
const here = dirname(fileURLToPath(import.meta.url));
const original = JSON.parse(readFileSync(join(here, '..', '..', 'domain-vehicles', 'screens', 'vehicles', 'vehicles.help.json'), 'utf8'));
const changed = JSON.parse(JSON.stringify(original));
changed.layout.elements.head.props.text = 'Help, in preview';

const bearer = async () => (await (await fetch(`${IDENTITY}/service-token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'team-vehicles', secret: 'local-team-secret' }) })).json()).token;
const api = async (method, path, body) => {
  const r = await fetch(`${SCREENS}/registry${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${await bearer()}` }, ...(body && { body: JSON.stringify(body) }) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
/** The banner that says a preview space is on (other parts of a page are live regions too). */
const banner = (page) => page.getByRole('status').filter({ hasText: 'Preview:' });
const signIn = async (page, name) => {
  await page.goto(`${WEB}/sign-in`);
  await page.getByRole('button', { name: new RegExp(`Sign in as ${name}`) }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
};

test.beforeAll(async () => {
  await api('DELETE', `/previews/${SPACE}`);
  const put = await api('POST', `/previews/${SPACE}/screens`, { file: changed });
  expect(put.status, JSON.stringify(put.json)).toBe(200);
});
test.afterAll(async () => { await api('DELETE', `/previews/${SPACE}`); });

test.describe('a preview space', () => {
  test('shows the changed screen with a banner, leaves the others as dev has them, and can be left', async ({ page }) => {
    await signIn(page, 'Dana');
    await page.goto(`${WEB}/vehicles/help?preview=${SPACE}`);
    await expect(page).toHaveURL(`${WEB}/vehicles/help`);
    await expect(page.getByRole('heading', { name: 'Help, in preview' })).toBeVisible();
    await expect(banner(page)).toContainText(SPACE);
    mkdirSync(join(here, 'test-results', 'preview'), { recursive: true });
    await page.screenshot({ path: join(here, 'test-results', 'preview', 'help.png'), fullPage: true });

    await page.goto(`${WEB}/vehicles/list`);
    await expect(page.getByRole('link', { name: '2013 Ford F-150' })).toBeVisible();
    await expect(banner(page)).toContainText(SPACE);

    await page.getByRole('link', { name: 'Leave the preview' }).click();
    await page.goto(`${WEB}/vehicles/help`);
    await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
  });

  test('someone who did not ask for the space sees the live screen', async ({ browser }) => {
    const other = await browser.newPage();
    await signIn(other, 'Dana');
    await other.goto(`${WEB}/vehicles/help`);
    await expect(other.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
    await expect(other.getByRole('heading', { name: 'Help, in preview' })).toHaveCount(0);
    await other.close();
  });

  test('a space that does not exist, or is badly named, shows the live screen and no error', async ({ page }) => {
    await signIn(page, 'Dana');
    await page.goto(`${WEB}/vehicles/help?preview=no-such-space`);
    await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
    await page.goto(`${WEB}/vehicles/help?preview=..%2F..%2Fetc`);
    await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await page.goto(`${WEB}/vehicles/help?preview=off`);
  });

  test('closing the space removes it', async ({ page }) => {
    const gone = await api('DELETE', `/previews/${SPACE}`);
    expect(gone.json.removed).toBeGreaterThan(0);
    await signIn(page, 'Dana');
    await page.goto(`${WEB}/vehicles/help?preview=${SPACE}`);
    await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
    expect((await api('DELETE', `/previews/${SPACE}`)).json.removed).toBe(0);
  });
});
