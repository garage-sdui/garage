// The same page as the native /fuel/log, written as a screen file: domain-fuel/screens/fuel.log-steps.json. A map,
// where a person is, sums, steps and drafts, on the website and in the phone app, with no code of its own in either.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const WEB = 'http://127.0.0.1:5200';
const PHONE = 'http://127.0.0.1:5250';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
test.beforeEach(async ({ context }) => context.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: PIXEL })));

const signIn = async (page, name) => {
  await page.goto(`${WEB}/sign-in`);
  await page.getByRole('button', { name: new RegExp(`Sign in as ${name}`) }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
};
const which = 'Which vehicle did you fill up?';
/** Opens the page with nothing begun, whatever an earlier test left. */
const open = async (page) => {
  await page.goto(`${WEB}/fuel/log-steps`);
  await expect(page.getByRole('heading', { name: 'Log fuel' })).toBeVisible();
  const again = page.getByRole('button', { name: 'Start again' });
  if (await again.isVisible()) await again.click();
  await expect(again).toHaveCount(0);
  await expect(page.getByRole('heading', { name: which })).toBeVisible();
};
const next = (page) => page.getByRole('button', { name: 'Next' }).click();
const problems = async (page) => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 160)}`);

test('website: map, steps, sums, a correction from the service, and saved', async ({ page }) => {
  await signIn(page, 'Dana');
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Log fuel (SDUI)' }).click();
  await open(page);
  await next(page);
  await expect(page.getByText('Choose the vehicle you filled up.')).toBeVisible();
  await page.getByRole('radio', { name: /F-150/ }).check();
  expect(await problems(page)).toEqual([]);
  await next(page);

  await expect(page.getByRole('heading', { name: 'Where did you fill up?' })).toBeFocused();
  await expect(page.getByText('Saved as a draft.')).toBeVisible();
  const stations = page.getByRole('group', { name: /Fuel stations, nearest first/ }).getByRole('radio');
  await expect(stations.first()).toBeVisible({ timeout: 15_000 });
  const pins = page.locator('.leaflet-marker-icon');
  await expect(pins).toHaveCount(await stations.count());
  await stations.first().check();
  await expect(page.getByRole('textbox', { name: 'Station' })).not.toHaveValue('');
  const at = await pins.evaluateAll((all) => all.slice(1).map((el) => { const r = el.getBoundingClientRect(); return { el, x: r.x + r.width / 2, y: r.y + r.height / 2 }; }).filter(({ el, x, y }) => el.contains(document.elementFromPoint(x, y))).map(({ x, y }) => ({ x, y }))[0]);
  await page.mouse.click(at.x, at.y);
  await expect(stations.first()).not.toBeChecked();
  await expect(page.getByRole('group', { name: /Fuel stations/ }).getByRole('radio', { checked: true })).toHaveCount(1);
  expect(await problems(page)).toEqual([]);
  await next(page);

  const last = Number((await page.getByText(/^Last fill-up: /).textContent()).replace(/\D/g, ''));
  await page.getByLabel('Odometer').fill('12');
  await page.getByLabel('Gallons').fill('12.5');
  await page.getByLabel('Price of one gallon').fill('3.199');
  await expect(page.getByText('That comes to: $39.99')).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await next(page);
  await expect(page.getByRole('heading', { name: 'Is this right?' })).toBeFocused();
  await expect(page.getByText('2013 Ford F-150')).toBeVisible();
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Save fill-up' }).click();

  // Only the service knows the other fill-ups. The page opens the step with the box it named.
  await expect(page.getByLabel('Odometer')).toBeFocused();
  await expect(page.getByText(/lower than the fill-up before it/)).toBeVisible();
  await expect(page.getByLabel('Gallons')).toHaveValue('12.5');
  await page.getByLabel('Odometer').fill(String(last + 210));
  await next(page);
  await page.getByRole('button', { name: 'Save fill-up' }).click();
  await expect(page).toHaveURL(/\/fuel\/saved\?vehicleId=v1/);
  await expect(page.getByRole('heading', { name: 'Fill-up saved' })).toBeVisible();
  await expect(page.getByText('Spent so far')).toBeVisible();
  await page.getByRole('link', { name: 'See all fuel' }).click();
  await expect(page.getByText('$39.99').filter({ visible: true }).first()).toBeVisible();
});

test('website: finds places near the person, and never puts where they are in the address', async ({ page, context }) => {
  await context.grantPermissions(['geolocation'], { origin: WEB });
  await context.setGeolocation({ latitude: 30.3072, longitude: -97.7559 });
  await signIn(page, 'Dana');
  await open(page);
  await page.getByRole('radio', { name: /F-150/ }).check();
  await next(page);
  await expect(page.getByText(/found here/)).toBeVisible({ timeout: 15_000 });
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/graphql') && (r.postData() ?? '').includes('30.3072'));
  await page.getByRole('button', { name: 'Use where I am' }).click();
  const sent = JSON.parse((await asked).postData());
  // The app sends the name of the question and the place. It holds no fuel query.
  expect(sent.variables.input).toMatchObject({ screen: 'fuel.log-steps', lookup: 'stations', input: { lat: 30.3072, lng: -97.7559 } });
  expect(JSON.stringify(sent)).not.toContain('fuelStations');
  await expect(page.getByText(/found here/)).toBeVisible({ timeout: 15_000 });
  expect(page.url()).not.toContain('30.3');
});

test('website: a draft is kept, opens where it was left, and the native page opens the same one', async ({ page }) => {
  await signIn(page, 'Priya');
  await open(page);
  await page.getByRole('radio', { name: /Transit/ }).check();
  await next(page);
  await page.getByRole('textbox', { name: 'Station' }).fill('Corner garage');
  await page.getByRole('button', { name: 'Finish later' }).click();
  await expect(page).toHaveURL(/\/fuel\/list/);
  await page.goto(`${WEB}/fuel/log-steps`);
  await expect(page.getByRole('textbox', { name: 'Station' })).toHaveValue('Corner garage');
  await page.goto(`${WEB}/fuel/log`);
  await expect(page.getByText(/Transit, Corner garage/)).toBeVisible();
  await open(page);
  await expect(page.getByRole('radio', { name: /Transit/ })).not.toBeChecked();
  await expect(page.getByRole('radio', { name: /F-150/ })).toHaveCount(0);
});

test('website: a station can be typed when the stations cannot be loaded', async ({ page }) => {
  await signIn(page, 'Dana');
  await open(page);
  await page.route('**/api/graphql', async (r) => (r.request().postData()?.includes('"stations"') ? r.abort() : r.fallback()));
  await page.getByRole('radio', { name: /F-150/ }).check();
  await next(page);
  await expect(page.getByText('The places could not be loaded.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Station' }).fill('Corner garage');
  await next(page);
  await expect(page.getByRole('heading', { name: 'What does the receipt say?' })).toBeVisible();
});

const phone = async (page, address = '/') => {
  await page.goto(`${PHONE}${address}`);
  await page.getByRole('button', { name: /Dana/ }).first().click();
  await page.getByRole('tab', { name: 'Log fuel (SDUI)' }).click();
  await expect(page.getByText('Four short steps.')).toBeVisible();
};

test('phone app: the same file draws the map and the steps, and saves', async ({ page, context }) => {
  await context.grantPermissions(['geolocation'], { origin: PHONE });
  await context.setGeolocation({ latitude: 30.3072, longitude: -97.7559 });
  await phone(page);
  const again = page.getByRole('button', { name: 'Start again' });
  if (await again.isVisible()) await again.click();
  await expect(again).toHaveCount(0);
  await page.getByRole('radio', { name: /F-150/ }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.leaflet-container')).toBeVisible();
  await page.getByRole('button', { name: 'Use where I am' }).click();
  const list = page.getByRole('radiogroup', { name: /Fuel stations/ }).getByRole('radio');
  await expect(list.first()).toBeVisible({ timeout: 15_000 });
  await list.first().click();
  await expect(page.getByRole('textbox', { name: 'Station' })).not.toHaveValue('');
  await page.getByRole('button', { name: 'Next' }).click();
  const last = Number((await page.getByText(/^Last fill-up: /).textContent()).replace(/\D/g, ''));
  await page.getByLabel('Odometer').fill(String(last + 180));
  // Typed one key at a time: the point must stay while the number is on its way.
  await page.getByLabel('Gallons').pressSequentially('10.5');
  await expect(page.getByLabel('Gallons')).toHaveValue('10.5');
  await page.getByLabel('Price of one gallon').pressSequentially('3.05');
  await expect(page.getByText('That comes to: $32.03')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Save fill-up' }).click();
  await expect(page.getByText('Spent so far')).toBeVisible();
});

test('phone app: an app too old for steps gets one long form', async ({ page }) => {
  await phone(page, '/?renderer=1.1.0');
  await expect(page.locator('.leaflet-container')).toHaveCount(0);
  await expect(page.getByText('Update the app to pick from a map.')).toBeVisible();
  await expect(page.getByLabel('Gallons')).toBeVisible();
  await expect(page.getByLabel('Odometer')).toBeVisible();
});
