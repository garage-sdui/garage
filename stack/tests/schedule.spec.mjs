// The native page /upkeep/schedule: planning a week by dragging. Its rules are tested in web/app/upkeep/schedule; this
// drives it with a pointer and with the keys, and saves through the gateway. It plans a week of its own, far ahead.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { resetTestData } from './reset-data.mjs';

const WEB = 'http://127.0.0.1:5200';
const PHONE = 'http://127.0.0.1:5250';
const WEEK = '2027-03-01';
test.beforeEach(async () => resetTestData());
test.afterAll(async () => resetTestData());

const open = async (page, name = 'Dana', week = WEEK) => {
  await page.goto(`${WEB}/sign-in`);
  await page.getByRole('button', { name: new RegExp(`Sign in as ${name}`) }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
  await page.goto(`${WEB}/upkeep/schedule?week=${week}`);
  await expect(page.getByRole('heading', { name: /^Waiting/ })).toBeVisible();
};
const job = (page, title) => page.getByRole('button', { name: new RegExp(`^${title},`) });
/** The middle of a half day of a bay, both counted from 0. */
const cell = async (page, bay, slot) => {
  const box = await page.getByTestId('week').boundingBox();
  return [box.x + ((slot + 0.5) / 10) * box.width, box.y + ((bay + 0.5) / 3) * box.height];
};
const lift = async (page, title) => {
  await job(page, title).scrollIntoViewIfNeeded();
  const box = await job(page, title).boundingBox();
  await page.mouse.move(box.x + 12, box.y + 12);
  await page.mouse.down();
};
const drag = async (page, title, bay, slot) => {
  await lift(page, title);
  await page.mouse.move(...(await cell(page, bay, slot)), { steps: 8 });
  await page.mouse.up();
};
const problems = async (page) => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze()).violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 160)}`);

test('jobs are dragged in, push each other along, are stretched, undone and saved', async ({ page }) => {
  await open(page);
  await drag(page, 'Replace the battery', 0, 0);
  await expect(job(page, 'Replace the battery')).toHaveAccessibleName(/2013 Ford F-150.*Bay 1, from Monday, March 1 in the morning, 2 half days/);

  // Landing on it moves it along. The others show where they would go before anything is let go.
  await lift(page, 'Cabin filter');
  await page.mouse.move(...(await cell(page, 0, 0)), { steps: 8 });
  await expect(job(page, 'Replace the battery')).toHaveAccessibleName(/from Tuesday, March 2 in the morning/);
  await expect(page.getByText('Bay 1, Mon, Mar 1, moves 1')).toBeVisible();
  await page.mouse.up();
  await expect(job(page, 'Cabin filter')).toHaveAccessibleName(/from Monday, March 1 in the morning/);

  // Pulling its edge makes it longer, and pushes the next one again.
  const edge = await page.locator('[data-stretch]').first().boundingBox();
  await page.mouse.move(edge.x + 4, edge.y + edge.height / 2);
  await page.mouse.down();
  const [x, y] = await cell(page, 0, 3);
  await page.mouse.move(x + 20, y, { steps: 6 });
  await page.mouse.up();
  await expect(job(page, 'Cabin filter')).toHaveAccessibleName(/4 half days/);
  await expect(job(page, 'Replace the battery')).toHaveAccessibleName(/from Wednesday, March 3/);
  expect(await problems(page)).toEqual([]);

  await page.keyboard.press('Control+z');
  await expect(job(page, 'Cabin filter')).toHaveAccessibleName(/2 half days/);
  await expect(job(page, 'Replace the battery')).toHaveAccessibleName(/from Tuesday, March 2/);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(job(page, 'Cabin filter')).toHaveAccessibleName(/4 half days/);

  await page.getByRole('button', { name: 'Save the week' }).click();
  await expect(page.getByText('The week is saved.')).toBeVisible();
  await page.reload();
  await expect(job(page, 'Cabin filter')).toHaveAccessibleName(/Bay 1, from Monday.*4 half days/);
  // Dropped on the list again, it waits.
  await job(page, 'Cabin filter').scrollIntoViewIfNeeded();
  await lift(page, 'Cabin filter');
  const tray = await page.getByRole('region', { name: /^Waiting/ }).boundingBox();
  await page.mouse.move(tray.x + tray.width - 20, tray.y + 20, { steps: 8 });
  await expect(page.getByText('Take off the week')).toBeVisible();
  await page.mouse.up();
  await expect(job(page, 'Cabin filter')).toHaveAccessibleName(/Waiting/);
});

test('one vehicle in two bays is refused while it is dragged, and the job goes back', async ({ page }) => {
  await open(page);
  await drag(page, 'Replace the battery', 0, 0);
  await lift(page, 'Windshield chip');
  await page.mouse.move(...(await cell(page, 1, 1)), { steps: 8 });
  await expect(page.getByText('The 2013 Ford F-150 is in Bay 1 then.')).toBeVisible();
  await expect(page.getByText('Not here')).toBeVisible();
  // A little further it is fine, without letting go.
  await page.mouse.move(...(await cell(page, 1, 4)), { steps: 4 });
  await expect(page.getByText('Not here')).toHaveCount(0);
  await page.mouse.move(...(await cell(page, 1, 1)), { steps: 4 });
  await page.mouse.up();
  await expect(page.getByText(/was put back/)).toBeVisible();
  await expect(job(page, 'Windshield chip')).toHaveAccessibleName(/Waiting/);
});

test('it can all be done with the keys', async ({ page }) => {
  await open(page);
  await job(page, 'Timing belt').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(job(page, 'Timing belt')).toBeFocused();
  await expect(job(page, 'Timing belt')).toHaveAccessibleName(/2003 Honda Accord.*Bay 2, from Monday, March 1 in the afternoon, 3 half days/);
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(job(page, 'Timing belt')).toHaveAccessibleName(/from Monday, March 1 in the afternoon/);
  await page.keyboard.press('Delete');
  await expect(job(page, 'Timing belt')).toHaveAccessibleName(/Waiting/);
  await expect(job(page, 'Timing belt')).toBeFocused();
});

test('the second of two people to save is told, and nothing is lost', async ({ browser }) => {
  const [one, two] = [await browser.newPage(), await browser.newPage()];
  await open(one);
  await open(two);
  await drag(one, 'Replace the battery', 0, 0);
  await drag(two, 'Timing belt', 2, 4);
  await one.getByRole('button', { name: 'Save the week' }).click();
  await expect(one.getByText('The week is saved.')).toBeVisible();
  await two.getByRole('button', { name: 'Save the week' }).click();
  await expect(two.getByText(/Someone else changed this week/)).toBeVisible();
  await expect(job(two, 'Timing belt')).toHaveAccessibleName(/Bay 3/);
  await two.getByRole('button', { name: 'Show their version' }).click();
  await expect(job(two, 'Replace the battery')).toHaveAccessibleName(/Bay 1/);
  await expect(job(two, 'Timing belt')).toHaveAccessibleName(/Waiting/);
  await one.close();
  await two.close();
});

test('it is for managers, and each business has its own week', async ({ page }) => {
  await open(page, 'Priya');
  await expect(job(page, 'Brake inspection')).toBeVisible();
  await expect(job(page, 'Timing belt')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.goto(`${WEB}/sign-in`);
  await page.getByRole('button', { name: /Sign in as Lee/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
  await expect(page.getByRole('link', { name: 'Workshop' })).toHaveCount(0);
  await page.goto(`${WEB}/upkeep/schedule`);
  await expect(page.getByText("You can't open this page")).toBeVisible();
});

test('the phone app draws a list and a plain form at the same place, and plans a job', async ({ page }) => {
  await page.goto(`${PHONE}/`);
  await page.getByRole('button', { name: /Dana/ }).first().click();
  await page.getByRole('tab', { name: 'Workshop' }).click();
  await expect(page.getByText('Nothing is planned this week.')).toBeVisible();
  await page.getByRole('radio', { name: 'Timing belt' }).click();
  // The Monday of this week, so the job shows in the list whatever day the test runs.
  const now = new Date();
  await page.getByLabel(/^Day/).fill(new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10));
  await page.getByRole('button', { name: 'Plan this job' }).click();
  await expect(page.getByText(/all day$/)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Timing belt' })).toHaveCount(0);
});
