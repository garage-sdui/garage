// A team that joined later (domain-parts, made with `npm create garage-domain parts`) shows up in the web app
// and the phone app once the platform team has turned its module on, with no change to either app.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const WEB = 'http://127.0.0.1:5200';
const PHONE = 'http://127.0.0.1:5250';
const IDENTITY = 'http://127.0.0.1:5430';
const SCREENS = 'http://127.0.0.1:5410';

test.beforeAll(async ({ request }) => {
  // The platform team's step: turn the module on for the apps (the Studio's Profiles page does the same).
  const { token } = await (await request.post(`${IDENTITY}/token`, { data: { person: 'sam' } })).json();
  const headers = { authorization: `Bearer ${token}` };
  for (const app of ['garage-web', 'garage-driver']) {
    const profiles = await (await request.get(`${SCREENS}/registry/profiles`, { headers })).json();
    const profile = profiles.find((p) => p.app === app);
    if (!profile || profile.modules.some((m) => m.id === 'parts')) continue;
    const { id: _id, version: _version, ...rest } = profile;
    const put = await request.put(`${SCREENS}/registry/profiles/${app}`, { headers, data: { profile: { ...rest, modules: [...profile.modules, { id: 'parts', enabled: true }] } } });
    expect(put.ok(), await put.text()).toBe(true);
  }
});

const signIn = async (page, base, name) => {
  await page.goto(`${base}/sign-in`);
  await page.getByRole('button', { name: new RegExp(`Sign in as ${name}`) }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
};

test('the web app shows the new team in its menu, and the page with only that business\'s items', async ({ page }) => {
  await signIn(page, WEB, 'Dana');
  await page.getByRole('link', { name: 'Parts' }).first().click();
  await expect(page).toHaveURL(/\/parts\/home/);
  await expect(page.getByRole('heading', { name: 'Parts' })).toBeVisible();
  // The table is drawn once for a wide screen and once for a narrow one; only one of them is shown.
  const shown = (text) => page.getByText(text).filter({ visible: true });
  await expect(shown('First item')).toHaveCount(1);
  await expect(shown('Second item')).toHaveCount(1);
  await expect(shown('Harbor item')).toHaveCount(0);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test('another business sees its own item', async ({ page }) => {
  await signIn(page, WEB, 'Priya');
  await page.goto(`${WEB}/parts/home`);
  await expect(page.getByText('Harbor item').filter({ visible: true })).toHaveCount(1);
  await expect(page.getByText('First item').filter({ visible: true })).toHaveCount(0);
});

test('the phone app, in a browser, shows the same page', async ({ page }) => {
  await page.goto(`${PHONE}/`);
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* nothing stored */ } });
  await page.goto(`${PHONE}/`);
  await page.getByRole('button', { name: /Dana/ }).first().click();
  await page.getByText('Parts', { exact: true }).first().click();
  await expect(page.getByText('First item').filter({ visible: true })).toHaveCount(1);
});
