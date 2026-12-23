// The native page /fuel/log: a map and four steps, written by hand in the web app, asking the same gateway as every
// other page. The map's pictures are not fetched in a test. The stations come through the graph: from OpenStreetMap,
// or the recorded ones when it does not answer.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const WEB = 'http://127.0.0.1:5200';
const PHONE = 'http://127.0.0.1:5250';
const IDENTITY = 'http://127.0.0.1:5430';
const SCREENS = 'http://127.0.0.1:5410';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** Turns the fuel module on or off for the web app, as the Studio's Profiles page does. */
async function fuelModule(request, enabled) {
  const { token } = await (await request.post(`${IDENTITY}/token`, { data: { person: 'sam' } })).json();
  const headers = { authorization: `Bearer ${token}` };
  const { id: _id, version: _version, ...profile } = (await (await request.get(`${SCREENS}/registry/profiles`, { headers })).json()).find((p) => p.app === 'garage-web');
  const modules = [...profile.modules.filter((m) => m.id !== 'fuel'), { id: 'fuel', enabled }];
  expect((await request.put(`${SCREENS}/registry/profiles/garage-web`, { headers, data: { profile: { ...profile, modules } } })).ok()).toBe(true);
}
test.beforeAll(async ({ request }) => fuelModule(request, true));
test.beforeEach(async ({ context }) => context.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: PIXEL })));

const signIn = async (page, name) => {
  await page.goto(`${WEB}/sign-in`);
  await page.getByRole('button', { name: new RegExp(`Sign in as ${name}`) }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
};
/** Opens the page with nothing begun, whatever an earlier test left. */
const open = async (page) => {
  await page.goto(`${WEB}/fuel/log`);
  const again = page.getByRole('button', { name: 'Start again' });
  await expect(again.or(page.getByRole('heading', { name: 'Which vehicle' }))).toBeVisible();
  if (await again.isVisible()) await again.click();
};
const next = (page) => page.getByRole('button', { name: 'Next' }).click();
const problems = async (page) => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 160)}`);

test('a fill-up goes through the map and the steps, is corrected by the service, and is saved', async ({ page }) => {
  await signIn(page, 'Dana');
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Log fuel', exact: true }).click();
  await open(page);

  // Step 1: nothing chosen is said here, with no call to the server.
  await next(page);
  await expect(page.getByText('Choose the vehicle you filled up.')).toBeVisible();
  await page.getByRole('radio', { name: /F-150/ }).check();
  expect(await problems(page)).toEqual([]);
  await next(page);

  // Step 2: the same stations on the map and in the list. Choosing in one shows in the other.
  await expect(page.getByRole('heading', { name: 'Where did you fill up?' })).toBeFocused();
  const stations = page.getByRole('group', { name: /Stations, nearest first/ }).getByRole('radio');
  await expect(stations.first()).toBeVisible({ timeout: 15_000 });
  const pins = page.locator('.leaflet-marker-icon');
  await expect(pins).toHaveCount(await stations.count());
  await stations.first().check();
  await expect(page.getByRole('textbox', { name: 'Station' })).not.toHaveValue('');
  // Pins can lie over each other. Take one that is on top where it is clicked, and is not the chosen one.
  const at = await pins.evaluateAll((all) => all.slice(1).map((el) => { const r = el.getBoundingClientRect(); return { el, x: r.x + r.width / 2, y: r.y + r.height / 2 }; }).filter(({ el, x, y }) => el.contains(document.elementFromPoint(x, y))).map(({ x, y }) => ({ x, y }))[0]);
  await page.mouse.click(at.x, at.y);
  await expect(page.getByRole('group', { name: /Stations/ }).getByRole('radio', { checked: true })).toHaveCount(1);
  await expect(stations.first()).not.toBeChecked();
  expect(await problems(page)).toEqual([]);
  await next(page);

  // Step 3: an odometer that goes backwards. Only the service knows the other fill-ups.
  const last = Number((await page.getByText(/^Last fill-up: /).textContent()).replace(/\D/g, ''));
  await page.getByRole('textbox', { name: 'Odometer' }).fill('12');
  await page.getByRole('textbox', { name: 'Gallons' }).fill('12.5');
  await page.getByRole('textbox', { name: 'Price of one gallon' }).fill('3.199');
  await expect(page.getByText('That comes to $39.99.')).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await next(page);
  await expect(page.getByRole('heading', { name: 'Is this right?' })).toBeFocused();
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Save fill-up' }).click();

  // Back on the step with the problem, at the box, with everything else still there.
  const odometer = page.getByRole('textbox', { name: 'Odometer' });
  await expect(odometer).toBeFocused();
  await expect(page.getByText(/lower than the fill-up before it/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Gallons' })).toHaveValue('12.5');
  await odometer.fill(String(last + 210));
  await next(page);
  await page.getByRole('button', { name: 'Save fill-up' }).click();

  await expect(page.getByRole('heading', { name: 'Fill-up saved' })).toBeFocused();
  await expect(page.getByText(/\$39\.99 at .* for the 2013 Ford F-150/)).toBeVisible();
  await expect(page.getByText('Miles per gallon')).toBeVisible();
  // The server-driven list has it.
  await page.getByRole('link', { name: 'See all fuel' }).click();
  await expect(page).toHaveURL(/\/fuel\/list/);
  await expect(page.getByText('$39.99').filter({ visible: true }).first()).toBeVisible();
});

test('what was begun is kept for that person, and opens where it was left', async ({ page }) => {
  await signIn(page, 'Priya');
  await open(page);
  await page.getByRole('radio', { name: /Transit/ }).check();
  await next(page);
  await page.getByRole('textbox', { name: 'Station' }).fill('Corner garage');
  await page.getByRole('button', { name: 'Finish later' }).click();
  await expect(page).toHaveURL(/\/fuel\/list/);
  await page.goto(`${WEB}/fuel/log`);
  await expect(page.getByText(/Transit, Corner garage/)).toBeVisible();
  await page.getByRole('button', { name: 'Carry on' }).click();
  await expect(page.getByRole('textbox', { name: 'Station' })).toHaveValue('Corner garage');
  await page.getByRole('button', { name: /^Vehicle/ }).click();
  await expect(page.getByRole('radio', { name: /Transit/ })).toBeChecked();
  // Another business's vehicles are not offered.
  await expect(page.getByRole('radio', { name: /F-150/ })).toHaveCount(0);
});

test('a station can be typed when the stations cannot be loaded', async ({ page }) => {
  await signIn(page, 'Dana');
  await open(page);
  await page.route('**/api/graphql', async (r) => (r.request().postData()?.includes('"miles"') ? r.abort() : r.fallback()));
  await page.getByRole('radio', { name: /F-150/ }).check();
  await next(page);
  await expect(page.getByText('The stations could not be loaded.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Station' }).fill('Corner garage');
  await next(page);
  await expect(page.getByRole('heading', { name: 'What does the receipt say?' })).toBeVisible();
});

test('it asks for a sign-in and comes back, and goes away when its module is turned off', async ({ page, request }) => {
  await page.goto(`${WEB}/fuel/log?vehicleId=v1`);
  await page.getByRole('button', { name: /Sign in as Dana/ }).click();
  await expect(page).toHaveURL(/\/fuel\/log\?vehicleId=v1/);
  try {
    await fuelModule(request, false);
    expect((await page.goto(`${WEB}/fuel/log`)).status()).toBe(404);
  } finally {
    await fuelModule(request, true);
  }
  expect((await page.goto(`${WEB}/fuel/log`)).status()).toBe(200);
});

test('the phone app draws the server-driven form at the same place', async ({ page }) => {
  await page.goto(`${PHONE}/`);
  await page.getByRole('button', { name: /Dana/ }).first().click();
  await page.getByRole('tab', { name: 'Log fuel', exact: true }).click();
  await expect(page.getByText('Save fill-up')).toBeVisible();
  await expect(page.locator('.leaflet-container')).toHaveCount(0);
});
