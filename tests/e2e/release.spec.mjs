import { expect, test } from '@playwright/test';
import { answerQuestions, noMissingText, ready } from './helpers.mjs';

test('Norway questionnaire, dated income and local scenario round trip', async ({ context, page, baseURL }, testInfo) => {
  test.setTimeout(60_000);
  const outgoing = [];
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== new URL(baseURL).origin || url.search || request.method() !== 'GET') outgoing.push(request.url());
  });
  await answerQuestions(page, { income: '555000' });
  await page.goto('/#/plan/0');
  await ready(page, 'plan');
  const date = page.locator('#kindergarten-date');
  await date.fill('2028-09-01');
  await date.blur();
  await expect(date).toHaveValue('2028-09-01');
  const income = await page.locator('#dated-income').innerText();
  const untilKindergarten = await page.locator('#until-kindergarten').innerText();

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save-download').click()]);
  const file = testInfo.outputPath('norway.json');
  await download.saveAs(file);
  const fresh = await context.newPage();
  await fresh.goto('/#/plan/0');
  await ready(fresh, 'plan');
  await fresh.locator('#kindergarten-date').fill('2028-08-01');
  await fresh.locator('#kindergarten-date').blur();
  await fresh.locator('#save-share input.scenario-file').setInputFiles(file);
  await expect(fresh.locator('#incoming-sheet[data-ready="true"]')).toBeVisible();
  await fresh.locator('#incoming-open').click();
  await fresh.locator('#replace-confirm').click();
  await ready(fresh, 'plan');
  await expect(fresh.locator('#kindergarten-date')).toHaveValue('2028-09-01');
  await expect.poll(() => fresh.locator('#dated-income').innerText()).toBe(income);
  await expect.poll(() => fresh.locator('#until-kindergarten').innerText()).toBe(untilKindergarten);
  expect(outgoing).toEqual([]);
});

test('rules freshness banner appears without a network check', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-24T12:00:00Z'));
  await page.goto('/#/rules');
  await ready(page, 'rules');
  await expect(page.locator('#rules-stale')).toBeHidden();
  await page.clock.setFixedTime(new Date('2027-03-01T12:00:00Z'));
  await page.locator('a.tab[data-route="start"]').click();
  await ready(page, 'start');
  await expect(page.locator('#rules-stale')).toBeVisible();
  await expect(page.locator('#rules-stale a')).toHaveAttribute('href', '#/rules');
});

// Timeline labels of the plan on show, one per segment.
const timeline = (page) => page.locator('.timeline .tl-seg').evaluateAll((segments) => segments.map((s) => s.getAttribute('aria-label')));

test('Norway shared-period split and the most-time-together plan, saved and reopened', async ({ page }) => {
  test.setTimeout(90_000);
  await answerQuestions(page);
  const together = page.locator('.plan-card[data-label="mostTogether"]');
  await expect(together).toBeVisible();
  await expect(together.locator('.chip')).toHaveText('Mest tid sammen');
  await expect(together.locator('[data-together=""] strong')).toHaveText(/\d+ uke/);
  await expect(together.locator('[data-together="note"]')).toHaveText(/Dere er hjemme sammen lenger/);
  const index = await together.getAttribute('data-plan');
  await together.locator(`a[href="#/plan/${index}"]`).click();
  await ready(page, 'plan');
  await expect(page.locator('#plan-together strong')).toHaveText(/\d+ uke/);
  const figures = await page.locator('#figures').innerText();
  await page.locator('#save-scenario').click();
  await expect(page.locator('#toast')).toContainText('A');
  await page.goto('/#/scenarios');
  await ready(page, 'scenarios');
  await page.locator('#scenario-list .scenario-item[data-letter="A"] [data-action="open"]').click();
  await page.locator('#replace-confirm').click();
  await ready(page, 'plan');
  expect(page.url()).toContain(`#/plan/${index}`);
  await expect.poll(() => page.locator('#figures').innerText()).toBe(figures);

  // The partner takes none of the shared period, then six weeks of it.
  const fellesFar = (labels) => labels.filter((l) => /\. far: .*fellesperiode/i.test(l));
  for (const [weeks, count] of [['0', 0], ['6', 1]]) {
    await page.goto('/#/plans');
    await ready(page, 'plans');
    const box = page.locator('#custom-shared-box');
    await box.getByText('Velg uker').click();
    await page.locator('#custom-split-weeks').fill(weeks);
    await expect(page.locator('#custom-split-summary')).toContainText(`${weeks} uker til den andre forelderen`);
    await page.locator('#customize').getByRole('button', { name: 'Oppdater planene' }).click();
    await expect(page.locator('#custom-comparison')).toBeVisible();
    await page.locator('#top-plan a.btn').click();
    await ready(page, 'plan');
    const shared = fellesFar(await timeline(page));
    if (count === 0) expect(shared).toEqual([]);
    else expect(shared.length).toBeGreaterThan(0);
  }
  await page.reload();
  await page.goto('/#/plans');
  await ready(page, 'plans');
  await expect(page.locator('#custom-split-weeks')).toHaveValue('6');
  await noMissingText(page);
});

test('other countries are on the roadmap, and so are two fathers', async ({ page }) => {
  await page.goto('/#/start');
  const country = page.locator('form.step[data-step="country"]');
  await expect(country).toContainText('På veikartet');
  // Options are numbered in the order Norway, Finland, Sweden, Denmark, Iceland.
  const radios = country.locator('input[type="radio"]');
  await expect(radios).toHaveCount(5);
  await expect(radios.nth(0)).toBeEnabled();
  for (const n of [1, 2, 3, 4]) await expect(radios.nth(n)).toBeDisabled();
  await expect(country.locator('label.choice.is-disabled small', { hasText: 'På veikartet' })).toHaveCount(4);
  for (let i = 0; i < 5; i += 1) {
    const form = page.locator('form.step');
    if ((await form.getAttribute('data-step')) === 'household') break;
    await form.locator('button.primary').click();
  }
  await expect(page.locator('form.step[data-step="household"]')).toContainText('To fedre som planlegger adopsjon eller surrogati');
});
