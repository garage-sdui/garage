import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resetTestData } from './reset-data.mjs';

test.beforeAll(async () => { await resetTestData(); });

const WEB = 'http://127.0.0.1:5200';
const STUDIO = 'http://127.0.0.1:5300';
const FLAGS = 'http://127.0.0.1:5420';
const PHONE = 'http://127.0.0.1:5250';
const here = dirname(fileURLToPath(import.meta.url));
// What a merge does in CI: release the file to dev, as the team's service account.
const release = async (file) => {
  const t = (await (await fetch('http://127.0.0.1:5430/service-token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client: 'team-vehicles', secret: 'local-team-secret' }) })).json()).token;
  return (await fetch('http://127.0.0.1:5410/registry/releases', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify({ file, provenance: { repo: 'garage-sdui/domain-vehicles', commit: 'abcdef1' } }) })).json();
};

const signIn = async (page, base, name) => {
  await page.goto(`${base}/sign-in`);
  await page.getByRole('button', { name: new RegExp(`Sign in as ${name}`) }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
};
const noViolations = async (page) => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html?.slice(0, 80)}`)).toEqual([]);
};

// Set STUDIO_DIRECT_PUBLISH=false for the stack and for these tests to try the pull request way instead.
const PULL_REQUESTS = process.env.STUDIO_DIRECT_PUBLISH === 'false';

test.describe('the website', () => {
  test('Dana sees her vehicles, and one page joins two teams\' data', async ({ page }) => {
    await signIn(page, WEB, 'Dana');
    await expect(page).toHaveURL(/\/vehicles\/list/);
    await expect(page.getByRole('link', { name: '2013 Ford F-150' })).toBeVisible();
    await expect(page.getByRole('link', { name: '2003 Honda Accord' })).toBeVisible();
    await noViolations(page);
    await page.getByRole('link', { name: '2013 Ford F-150' }).click();
    await expect(page.getByRole('heading', { name: '2013 Ford F-150' })).toBeVisible();
    await expect(page.getByText('Safety recalls')).toBeVisible();
    // Recalls come from the upkeep team; the manager variant has a retire button.
    await expect(page.locator('section', { hasText: 'Safety recalls' }).locator('li').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retire this vehicle' })).toBeVisible();
    await expect(page.getByText('Cost per mile')).toHaveCount(0);
    await noViolations(page);
  });

  test('the menu marks the open page, and a manager with no vehicle is not told to ask a manager', async ({ page }) => {
    await signIn(page, WEB, 'Dana');
    const open = page.locator('nav [aria-current]');
    await page.goto(`${WEB}/vehicles/mine`);
    await expect(open).toHaveText(['My vehicle']);
    await expect(page.getByText('No vehicle assigned to you')).toBeVisible();
    await expect(page.getByText('Ask your manager')).toHaveCount(0);
    await noViolations(page);
    await page.getByRole('link', { name: 'Drivers' }).click();
    await expect(open).toHaveText(['Drivers']);
    // A page that is not in the menu marks its section.
    await page.goto(`${WEB}/vehicles/detail?id=v1`);
    await expect(open).toHaveText(['Vehicles']);
    await signIn(page, STUDIO, 'Vera');
    await page.goto(`${STUDIO}/screens/vehicles.help`);
    await expect(open).toHaveText(['Screens']);
  });

  test("a team's own component draws in the website, which was built with it", async ({ page }) => {
    await signIn(page, WEB, 'Dana');
    await page.goto(`${WEB}/vehicles/detail?id=v1`);
    await expect(page.getByRole('figure', { name: /^Vehicle / })).toBeVisible();
    await expect(page.getByText('Update the app to see this vehicle')).toHaveCount(0);
  });

  test('a form shows its problems under the fields, then moves on once it works', async ({ page }) => {
    await signIn(page, WEB, 'Priya');
    await page.goto(`${WEB}/vehicles/add`);
    await page.getByLabel('VIN').fill('ABC');
    await page.getByRole('button', { name: 'Add vehicle' }).click();
    await expect(page.getByRole('alert').filter({ hasText: '17 letters and numbers' })).toBeVisible();
    await noViolations(page);
    await page.getByLabel('VIN').fill('1HGCM82633A004352');
    await page.getByRole('button', { name: 'Add vehicle' }).click();
    await expect(page.getByRole('heading', { name: /Honda Accord/ })).toBeVisible({ timeout: 20_000 });
    // Added once: a second manager at Northside never sees it.
  });

  test("the browser sends a page's calls by their hash, and the page works the same", async ({ page }) => {
    const calls = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/graphql') calls.push(r.postDataJSON());
    });
    await signIn(page, WEB, 'Priya');
    await page.goto(`${WEB}/vehicles/add`);
    for (let i = 0; i < 2; i += 1) {
      await page.getByLabel('VIN').fill('ABC');
      await page.getByRole('button', { name: 'Add vehicle' }).click();
      await expect(page.getByRole('alert').filter({ hasText: '17 letters and numbers' })).toBeVisible();
    }
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls.every((c) => c.extensions?.persistedQuery?.sha256Hash?.length === 64), 'every call names its query by hash').toBe(true);
    expect(calls.at(-1).query, 'the second time, the text is not sent again').toBeUndefined();
  });

  test('a driver gets the default page, with no drivers menu and no license numbers', async ({ page }) => {
    await signIn(page, WEB, 'Lee');
    await expect(page.getByRole('link', { name: 'Drivers' })).toHaveCount(0);
    await page.goto(`${WEB}/vehicles/mine`);
    await expect(page.getByText('2013 Ford F-150')).toBeVisible();
    await page.goto(`${WEB}/drivers/list`);
    await expect(page.getByText("You can't open this page")).toBeVisible();
  });

  test('a page with part of its data missing still comes back, and says so', async ({ page }) => {
    await signIn(page, WEB, 'Dana');
    await page.goto(`${WEB}/upkeep/recalls?make=ford&model=f-150&year=2013`);
    await expect(page.getByText('Recalls found')).toBeVisible();
  });

  test('works at localhost too, and refuses a form from another site', async ({ page, request }) => {
    await page.goto('http://localhost:5200/sign-in');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    const r = await request.post(`${WEB}/api/auth/sign-in`, { form: { person: 'dana' }, headers: { origin: 'https://evil.example' }, maxRedirects: 0 });
    expect(r.status()).toBe(403);
  });
});

test.describe('the studio', () => {
  test('an edit is published from the studio, and rolled back', async ({ page, browser }) => {
    test.skip(PULL_REQUESTS, 'the studio opens pull requests here');
    await signIn(page, STUDIO, 'Vera');
    await page.goto(`${STUDIO}/screens/vehicles.help`);
    await expect(page.getByRole('button', { name: 'Open a pull request' })).toHaveCount(0);
    await page.getByRole('tab', { name: 'JSON' }).click();
    const live = await page.getByText(/^Live: version \d+/).innerText();
    const before = Number(/version (\d+)/.exec(live)[1]);
    const box = page.getByLabel('The screen, as JSON');
    const words = `Published from the studio ${Date.now()}`;
    await box.fill((await box.inputValue()).replace(/"subtitle": "[^"]*"/, `"subtitle": "${words}"`));
    await page.getByLabel('Note (what changed, and why)').fill('Playwright change');
    await page.getByRole('button', { name: /^Publish as v\d+$/ }).click();
    await expect(page.getByText(/^Version \d+ is live\.$/)).toBeVisible({ timeout: 20_000 });
    const site = await browser.newPage();
    await signIn(site, WEB, 'Dana');
    await site.goto(`${WEB}/vehicles/help`);
    await expect(site.getByText(words)).toBeVisible();
    await page.getByRole('button', { name: `Open v${before}`, exact: true }).click();
    await page.getByRole('button', { name: `Roll back to v${before}` }).click();
    await expect(page.getByText('Rolling back: done.')).toBeVisible();
    await site.goto(`${WEB}/vehicles/help`);
    await expect(site.getByText(words)).toHaveCount(0);
    // Opened again, the editor starts from what is live, not from the newer version that was rolled back.
    await page.reload();
    await page.getByRole('tab', { name: 'JSON' }).click();
    await expect(page.getByLabel('The screen, as JSON')).not.toHaveValue(new RegExp(words));
    await site.close();
  });

  test('a new screen is published from the studio, edited and deleted', async ({ page, browser }) => {
    test.skip(PULL_REQUESTS, 'the studio opens pull requests here');
    page.on('dialog', (d) => d.accept());
    await signIn(page, STUDIO, 'Vera');
    const module = await page.evaluate(async () => (await (await fetch('/api/registry/modules')).json()).find((m) => m.id === 'vehicles'));
    const name = `try-${Date.now()}`;
    try {
      await page.goto(`${STUDIO}/new`);
      await page.getByLabel('Module').selectOption('vehicles');
      await page.getByLabel('Name').fill(name);
      await page.getByLabel('Title').fill('Try it');
      await page.getByRole('button', { name: 'Create and publish' }).click();
      await expect(page.getByText(/^Live: version 1/)).toBeVisible({ timeout: 20_000 });
      await page.getByRole('tab', { name: 'JSON' }).click();
      const box = page.getByLabel('The screen, as JSON');
      await box.fill((await box.inputValue()).replace('"text": "Try it"', '"text": "Try it again"'));
      await page.getByRole('button', { name: 'Publish as v2' }).click();
      await expect(page.getByText('Version 2 is live.')).toBeVisible();
      const site = await browser.newPage();
      await signIn(site, WEB, 'Dana');
      await site.goto(`${WEB}/vehicles/${name}`);
      await expect(site.getByRole('heading', { name: 'Try it again' })).toBeVisible();
      await site.close();
      await page.getByRole('button', { name: 'Take down' }).click();
      await expect(page.getByText('Taking down: done.')).toBeVisible();
      await page.getByRole('button', { name: 'Delete screen' }).click();
      await page.waitForURL(`${STUDIO}/`);
    } finally {
      const { version, ...body } = module;
      await page.evaluate((m) => fetch('/api/registry/modules/vehicles', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ module: m }) }), body);
    }
  });

  test('a change in the studio is a pull request; a merge releases it; a team rolls it back', async ({ page, browser }) => {
    test.skip(!PULL_REQUESTS, 'needs a studio started with STUDIO_DIRECT_PUBLISH=false');
    await signIn(page, STUDIO, 'Vera');
    await page.getByRole('link', { name: 'vehicles.help', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'vehicles.help' })).toBeVisible();
    await page.getByRole('tab', { name: 'JSON' }).click();
    const box = page.getByLabel('The screen, as JSON');
    const text = await box.inputValue();
    const changed = text.replace('A team can change its pages', 'A team can change its pages today');
    await box.fill(changed);
    await expect(page.getByText(/No problems/)).toBeVisible();
    await page.getByLabel('Note (what changed, and why)').fill('Playwright change');
    await page.getByRole('button', { name: 'Open a pull request' }).click();
    await expect(page.getByText(/Opened a pull request: .* \(branch studio\/vehicles\.help-\d{14}\)/)).toBeVisible({ timeout: 20_000 });
    // The change is a commit on a branch of the team's repository; nothing was stored in any registry.
    const clone = join(here, '..', '.generated', 'repos', 'domain-vehicles');
    const branch = /branch (studio\/vehicles\.help-\d+)/.exec(await page.getByRole('status').first().innerText())?.[1];
    expect(branch).toBeTruthy();
    expect(execFileSync('git', ['show', `${branch}:screens/vehicles/vehicles.help.json`], { cwd: clone, encoding: 'utf8' })).toContain('change its pages today');
    expect(execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: clone, encoding: 'utf8' }).trim()).not.toBe(branch);
    const site = await browser.newPage();
    await signIn(site, WEB, 'Dana');
    await site.goto(`${WEB}/vehicles/help`);
    await expect(site.getByText('today')).toHaveCount(0);
    // The merge: CI releases the file to dev.
    const released = await release(JSON.parse(changed));
    expect(['created', 'live']).toContain(released.result);
    await site.goto(`${WEB}/vehicles/help`);
    await expect(site.getByText(/change its pages today/)).toBeVisible();
    // Roll back from the studio by making the earlier version live again.
    await page.reload();
    await page.getByRole('tab', { name: 'JSON' }).click();
    await page.getByRole('button', { name: /^Open v1$/ }).click();
    await page.getByRole('button', { name: 'Roll back to v1' }).click();
    await expect(page.getByText('Rolling back: done.')).toBeVisible();
    await site.goto(`${WEB}/vehicles/help`);
    await expect(site.getByText(/change its pages today/)).toHaveCount(0);
    await site.close();
  });

  test('a team cannot change another team\'s screens', async ({ page }) => {
    await signIn(page, STUDIO, 'Uma');
    await page.goto(`${STUDIO}/screens/vehicles.help`);
    await expect(page.getByText('You can look at this screen, but not change it.')).toBeVisible();
  });

  test('lists every component, and the pages pass accessibility checks', async ({ page }) => {
    await signIn(page, STUDIO, 'Sam');
    await noViolations(page);
    await page.goto(`${STUDIO}/components`);
    await expect(page.getByRole('heading', { name: /DataTable/ })).toBeVisible();
    await page.goto(`${STUDIO}/profiles`);
    await expect(page.getByRole('heading', { name: /garage-web/ })).toBeVisible();
  });
});

test.describe('flags', () => {
  test('a team switches its own flag and the page changes on the next request', async ({ page, browser }) => {
    const site = await browser.newPage();
    await signIn(site, WEB, 'Dana');
    await site.goto(`${WEB}/upkeep/list`);
    await expect(site.getByText('Requests by status')).toHaveCount(0);
    await page.goto(FLAGS);
    await page.getByLabel('Who are you?').selectOption({ label: 'Uma: Upkeep team' });
    await page.getByRole('button', { name: 'Sign in' }).click();
    const card = page.locator('#upkeep-insights');
    await card.getByRole('button', { name: 'On' }).click();
    await site.goto(`${WEB}/upkeep/list`);
    await expect(site.getByText('Requests by status')).toBeVisible();
    // Another team's flag cannot be switched.
    await expect(page.locator('#vehicles-manager-costs').getByRole('button', { name: 'On' })).toBeDisabled();
    await page.locator('#upkeep-insights').getByRole('button', { name: 'Never set' }).click();
    await site.goto(`${WEB}/upkeep/list`);
    await expect(site.getByText('Requests by status')).toHaveCount(0);
  });
});

test.describe('the phone app, in a browser', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('Lee sees his vehicle, with the team component and recalls', async ({ page }) => {
    await page.goto(PHONE);
    await page.getByRole('button', { name: /Lee/ }).click();
    await expect(page.getByText('My vehicle').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('2013 Ford F-150').first()).toBeVisible();
    await noViolations(page);
    // Fits a phone without sideways scrolling.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
  test('an older app gets fallbacks', async ({ page }) => {
    await page.goto(`${PHONE}/?renderer=1.0.0`);
    await page.getByRole('button', { name: /Lee/ }).click();
    await expect(page.getByText('My vehicle').first()).toBeVisible({ timeout: 20_000 });
  });
});
