import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { answerQuestions, openPanel, noMissingText, ready, slider, changePlan } from './helpers.mjs';

const HOUSEHOLDS = {
  'two parents, birth': {},
  'mother alone': { choose: { household: 1 } },
  'adoption, two parents, part-time': { choose: { event: 1, 'p0.partTime': 3, 'p1.work': 1 } },
};

for (const [name, options] of Object.entries(HOUSEHOLDS)) {
  test(`questions to plans: ${name}`, async ({ page }) => {
    await answerQuestions(page, options);
    await expect(page.locator('#top-plan')).toBeVisible();
    expect(await page.locator('#picks .plan-chip').count()).toBeGreaterThanOrEqual(1);
    await expect(page.locator('#entitled > summary')).toBeVisible();
    // No table of figures on the planner unless a section is opened.
    expect(await page.locator('#planner-main table').evaluateAll((tables) => tables.filter((table) => !table.closest('details:not([open])')).length)).toBe(0);
    await noMissingText(page);
    // Nothing wider than the screen.
    expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('the panel has no free-text field and no field for identity or contact details', async ({ page }) => {
  // Choices that bring out every kind of field: a month, dates, weeks with decimals, business income.
  await answerQuestions(page, { choose: { barnehage: 1, useBy: 1, 'p0.unpaid': 3, 'p0.return': 1, 'p1.work': 2 } });
  const { panel } = await openPanel(page);
  const seen = new Set();
  for (const input of await panel.locator('input').all()) {
    const type = await input.getAttribute('type');
    const mode = await input.getAttribute('inputmode');
    seen.add(type === 'text' ? `text:${mode}` : type);
  }
  expect([...seen].sort()).toEqual(['date', 'month', 'number', 'radio', 'text:decimal', 'text:numeric']);
  expect(await panel.locator('select').count()).toBeGreaterThan(3);
  expect(await page.locator('textarea, input[type="email"], input[type="tel"], input[type="password"], input[type="search"], [contenteditable]').count()).toBe(0);
});

test('an amount field accepts digits only', async ({ page }) => {
  await page.goto('/#/planner');
  await ready(page, 'planner');
  const { panel } = await openPanel(page);
  const amount = panel.locator('#f-p0-employee');
  await amount.pressSequentially('Kari 12345678901 x');
  expect((await amount.inputValue()).replace(/\D/g, '')).toBe('123456789');
  expect(await amount.inputValue()).not.toMatch(/[A-Za-z]/);
});

test('moving the slider changes the plan at the top', async ({ page }) => {
  await answerQuestions(page);
  await (await slider(page)).focus();
  await page.keyboard.press('Home');
  const mostTime = await page.locator('#top-plan').getAttribute('data-plan');
  await page.keyboard.press('End');
  const mostPay = await page.locator('#top-plan').getAttribute('data-plan');
  expect(mostTime).not.toBe(mostPay);
  expect(mostPay).toBe('0');
  await expect(page.locator('#top-plan .chip')).toHaveText('Høyest inntekt');
});

test('the planner opens with an example plan and says the figures are examples', async ({ page }) => {
  await page.goto('/');
  await ready(page, 'planner');
  await expect(page).toHaveURL(/#\/planner$/);
  await expect(page.locator('#example-note')).toHaveText(/eksempel med to foreldre som tjener 600\s000\skr hver/);
  await expect(page.locator('#top-plan .money-pair .amount')).toBeVisible();
  await expect(page.locator('button.tl-seg')).not.toHaveCount(0);
  // Nothing to save or share until the figures are the visitor's own, and the example is not stored as answers.
  await expect(page.locator('#save-later')).toBeVisible();
  await expect(page.locator('#save-share')).toHaveCount(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('vugge.state.v1') ?? '{}'));
  expect(saved.answers?.date ?? '').toBe('');
  expect(saved.answers?.p0?.employee ?? null).toBe(null);
  // The planner has no table of figures unless a section is opened.
  expect(await page.locator('#planner-main table').evaluateAll((tables) => tables.filter((table) => !table.closest('details:not([open])')).length)).toBe(0);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
  await noMissingText(page);
  // The addresses of the earlier questions and plans pages lead here.
  for (const old of ['#/start', '#/plans']) {
    await page.goto(`/${old}`);
    await expect(page).toHaveURL(/#\/planner$/);
  }
  // The button in the note leads to the date.
  await ready(page, 'planner');
  await page.locator('#example-fill').click();
  await expect(page.locator('#f-date')).toBeFocused();
});

test('changing a parameter redraws the plan without a button', async ({ page }) => {
  await answerQuestions(page);
  await expect(page.locator('#example-note')).toHaveCount(0);
  await expect(page.locator('#save-share')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Oppdater planene' })).toHaveCount(0);
  const marks = () => page.locator('#timeline-marks').textContent();
  expect(await marks()).toMatch(/termin, 10\.\smars\s2027/);
  const { panel } = await openPanel(page);

  // A date: the timeline follows.
  await panel.locator('#f-date').fill('2027-05-12');
  await expect.poll(marks).toMatch(/termin, 12\.\smai\s2027/);
  // A choice: with 100 % only, the entitlement has one column.
  await expect(page.locator('#entitlement thead th')).toHaveCount(4);
  await panel.locator('[data-step="rate"] select').selectOption({ index: 1 });
  await expect(page.locator('#entitlement thead th')).toHaveText(['Del av perioden', 'Hvem', '100 % dekning']);
  // An income: the income of the period follows.
  const kroner = () => page.locator('#top-plan [data-share="kroner"]').textContent();
  const before = await kroner();
  await panel.locator('#f-p1-employee').fill('900000');
  await expect.poll(kroner).not.toBe(before);

  // Something that is not filled in: the plan stays, and a note names the field.
  await panel.locator('[data-step="useBy"] select').selectOption({ index: 1 });
  await expect(page.locator('#planner-waiting')).toHaveText(/Planen oppdateres når dette er fylt ut: Når skal all permisjonen være brukt\?/);
  await expect(page.locator('#top-plan')).toHaveCount(1);
  await panel.locator('#f-useByDate').fill('2028-06-01');
  await expect(page.locator('#planner-waiting')).toHaveCount(0);
  await expect(page.locator('#use-by-shown')).toHaveText(/før 1\.\sjuni\s2028/);
  await noMissingText(page);
});

test('the parameters are beside the plan on a wide screen and open as a sheet on a phone', async ({ page }) => {
  await page.goto('/#/planner');
  await ready(page, 'planner');
  if (page.viewportSize().width >= 900) {
    await expect(page.locator('.planner-panel #panel')).toBeVisible();
    await expect(page.locator('#panel-open')).toBeHidden();
    const [panel, plan] = await Promise.all([page.locator('.planner-panel').boundingBox(), page.locator('#top-plan').boundingBox()]);
    expect(panel.x + panel.width).toBeLessThanOrEqual(plan.x);
    return;
  }
  await expect(page.locator('.planner-panel')).toBeHidden();
  await page.locator('#panel-open').click();
  const sheet = page.locator('dialog.panel-sheet');
  await expect(sheet.locator('#panel')).toBeVisible();
  await noSeriousProblems(page, 'panel sheet');
  // The plan follows behind the sheet.
  await sheet.locator('#f-date').fill('2027-05-12');
  await expect.poll(() => page.locator('#timeline-marks').textContent()).toMatch(/12\.\smai\s2027/);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('#panel-open')).toBeFocused();
  await expect(page.locator('.planner-panel')).toBeHidden();
});

test('extra days are drawn apart from ordinary leave and match the list for every kind of plan', async ({ page }) => {
  await answerQuestions(page);
  const number = async (locator) => Number((await locator.innerText()).replace(/[^\d,]/g, '').replace(',', '.'));
  const extras = [];
  for (const key of ['Home', 'End']) {
    await page.goto('/#/planner');
    await ready(page, 'planner');
    await (await slider(page)).focus();
    await page.keyboard.press(key);
    await page.locator('#top-plan a.btn').click();
    await ready(page, 'plan');
    const total = await number(page.locator('[data-group="extra"] h3 span').last());
    let listed = 0;
    for (const row of await page.locator('[data-group="extra"] li > strong').all()) listed += await number(row);
    expect(listed).toBe(total);
    expect(await number(page.locator('#pot .extra-pill'))).toBe(total);
    expect(await page.locator('#pot .ball-extra, #pot .ball-unpaid').count()).toBe(Math.round(total));
    expect(await page.locator('#pot .ball').count()).toBe(Math.round(total + await number(page.locator('[data-group="base"] h3 span').last())));
    extras.push(total);
  }
  expect(extras[0]).toBeGreaterThan(extras[1]);
});

test('the suggested plans are chips with a name and one line, and the other alternatives are behind a closed slider', async ({ page }) => {
  await answerQuestions(page);
  const chips = page.locator('#picks .plan-chip');
  expect(await chips.count()).toBeGreaterThanOrEqual(3);
  for (const text of await chips.allInnerTexts()) expect(text).toMatch(/\d+ % av lønnen · \d+ uker/);
  await expect(chips.filter({ hasText: 'Høyest inntekt' })).toHaveCount(1);
  await expect(chips.filter({ hasText: 'Lengst permisjon' })).toHaveCount(1);
  await expect(page.locator('#picks .plan-chip[aria-pressed="true"]')).toHaveCount(1);
  // No cards of figures under the timeline any more.
  await expect(page.locator('.plan-card')).toHaveCount(0);
  const last = chips.last();
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#top-plan')).toHaveAttribute('data-plan', await last.getAttribute('data-plan'));
  await expect(page.locator('#shown-name')).toHaveText((await last.locator('strong').innerText()).trim());

  const more = page.locator('#more-options');
  expect(await more.evaluate((el) => el.open)).toBe(false);
  await expect(more.locator('summary')).toHaveText('Flere alternativer');
  await more.locator('summary').click();
  await expect(page.locator('#weight')).toBeVisible();
  // The suggested plans are marked on the slider.
  expect(await page.locator('#weight-ticks option').count()).toBeGreaterThanOrEqual(2);
});

test('the whole plan fits the screen until it is zoomed in, and the panel opens with one group and says what the others hold', async ({ page }) => {
  await page.goto('/#/planner');
  await ready(page, 'planner');
  const narrow = page.viewportSize().width < 900;
  // A first visit: one group of questions open, the others closed with their answers in a few words.
  if (narrow) await page.locator('#panel-open').click();
  const groups = page.locator('#panel details.panel-group');
  expect(await groups.evaluateAll((all) => all.filter((g) => g.open).map((g) => g.dataset.group))).toEqual(['child']);
  await expect(groups.nth(1).locator('.group-summary')).toHaveText(/Arbeidstaker · eksempelinntekt/);
  if (narrow) {
    // The plan is behind the sheet: its result is at the top of the sheet.
    await expect(page.locator('dialog.panel-sheet #panel-result')).toHaveText(/\d+ % av lønnen · \d+ uker/);
    await page.keyboard.press('Escape');
  }
  // The example note is short, and the date the leave is used by is under the timeline.
  expect(await page.evaluate(() => document.getElementById('use-by-shown').compareDocumentPosition(document.getElementById('timeline-card')) & Node.DOCUMENT_POSITION_PRECEDING)).toBeTruthy();

  const scroller = page.locator('#timeline-card .timeline-scroll');
  const fits = () => scroller.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  expect(await fits()).toBe(true);
  const zoom = page.locator('#timeline-zoom');
  await expect(zoom).toHaveText('Zoom inn');
  await zoom.click();
  await expect(zoom).toHaveText('Vis hele planen');
  await expect(zoom).toBeFocused();
  expect(await fits()).toBe(false);
  await zoom.click();
  expect(await fits()).toBe(true);
  await noMissingText(page);
});

test('editing a suggested plan makes an own plan that survives a reload', async ({ page }) => {
  await answerQuestions(page);
  await expect(page.locator('#own-plans')).toHaveCount(0);
  const suggested = await page.locator('#picks .plan-chip[aria-pressed="true"]').getAttribute('data-pick');
  const blocks = page.locator('button.tl-seg');
  const count = await blocks.count();
  await changePlan(page);
  await expect(page.locator('#toast')).toContainText('Min plan 1');
  const own = page.locator('#own-plans .plan-chip[data-own="1"]');
  await expect(own).toHaveAttribute('aria-pressed', 'true');
  await expect(own).toHaveText(/Min plan 1\s*\d+ % av lønnen/);
  await expect(page.locator('#shown-name')).toHaveText('Min plan 1');
  await expect(page.locator('#picks .plan-chip[aria-pressed="true"]')).toHaveCount(0);
  await expect(blocks).toHaveCount(count + 1);
  // A second change is the same own plan, not a new one.
  await changePlan(page);
  await expect(page.locator('#own-plans .plan-chip')).toHaveCount(1);
  await expect(blocks).toHaveCount(count + 2);

  await page.reload();
  await ready(page, 'planner');
  await expect(own).toHaveAttribute('aria-pressed', 'true');
  await expect(blocks).toHaveCount(count + 2);
  // The suggested plan is still there as it was, and the own plan can be gone back to.
  await page.locator(`#picks .plan-chip[data-pick="${suggested}"]`).click();
  await expect(blocks).toHaveCount(count);
  await expect(own).toHaveAttribute('aria-pressed', 'false');
  await own.click();
  await expect(blocks).toHaveCount(count + 2);
  // It is in Mine planer, and saving it again does not make a copy.
  await page.locator('#save-scenario').click();
  await expect(page.locator('#toast')).toContainText('ligger allerede i Mine planer');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vugge.scenarios.v1')).items.map((item) => [item.scenario.version, item.scenario.own.number]))).toEqual([[2, 1]]);

  // Other answers: the plan is kept, marked, and can be fitted to them.
  await answerQuestions(page, { choose: { 'p1.partTime': 3 } });
  const stale = page.locator('#own-plans .plan-chip[data-own="1"]');
  await expect(stale).toHaveAttribute('data-stale', '');
  await expect(stale).toContainText('Laget for andre svar');
  await stale.click();
  await expect(page.locator('#own-stale')).toBeVisible();
  await expect(page.locator('#own-original')).toBeVisible();
  await page.locator('#own-adapt').click();
  await expect(page.locator('#toast')).toContainText('tilpasset');
  await expect(stale).toHaveAttribute('aria-pressed', 'true');
  await expect(stale).not.toHaveAttribute('data-stale', '');
  await noMissingText(page);
});

test('two own plans are compared', async ({ page }) => {
  test.setTimeout(90_000);
  await answerQuestions(page);
  await page.locator('#picks .plan-chip').first().click();
  await changePlan(page);
  await expect(page.locator('#own-plans .plan-chip')).toHaveCount(1);
  await page.locator('#picks .plan-chip').last().click();
  await changePlan(page);
  await expect(page.locator('#own-plans .plan-chip')).toHaveCount(2);
  await expect(page.locator('#shown-name')).toHaveText('Min plan 2');

  await page.locator('.tab[data-route="mine"]').click();
  await ready(page, 'scenarios');
  await expect(page.locator('h1')).toHaveText('Mine planer');
  const items = page.locator('#scenario-list .scenario-item');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0).locator('.scenario-name')).toHaveText(/^Min plan 1 · /);
  await expect(items.nth(1).locator('.scenario-name')).toHaveText(/^Min plan 2 · /);
  // Each says what it gives in one line and shows a small timeline.
  for (const n of [0, 1]) {
    await expect(items.nth(n).locator('.scenario-line')).toHaveText(/\d+ % av lønnen · \d+ uker/);
    await expect(items.nth(n).locator('.timeline')).toHaveCount(1);
    await expect(items.nth(n).locator('.tl-handle')).toHaveCount(0);
  }
  await items.nth(0).locator('[data-action="compare"]').click();
  await items.nth(1).locator('[data-action="compare"]').click();
  await page.locator('#scenario-compare-button').click();
  const table = page.locator('#scenario-compare-table');
  await expect(table).toBeVisible();
  // Share of normal pay, weeks at home, weeks at the same time, last day of leave, coverage.
  await expect(table.locator('tbody tr')).toHaveCount(5);
  const shares = await table.locator('tbody tr').nth(0).locator('td').allInnerTexts();
  expect(shares[0]).toMatch(/^\d+ %$/);
  expect(shares[0]).not.toEqual(shares[1]);
  await expect(page.locator('#scenario-compare .compare-timeline .timeline')).toHaveCount(2);
  await noMissingText(page);

  // The old address of the saved plans leads here.
  await page.goto('/#/scenarios');
  await expect(page).toHaveURL(/#\/mine$/);
  // Opening one shows that own plan in the planner again.
  await ready(page, 'scenarios');
  await items.nth(0).locator('[data-action="open"]').click();
  await page.locator('#replace-confirm').click();
  await ready(page, 'plan');
  await page.goto('/#/planner');
  await ready(page, 'planner');
  await expect(page.locator('#own-plans .plan-chip[data-own="1"]')).toHaveAttribute('aria-pressed', 'true');
});

test('a plan shows a source link on every line, a timeline, a chart and a to-do list', async ({ page }) => {
  await answerQuestions(page);
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  const lines = page.locator('.explain-line');
  const count = await lines.count();
  expect(count).toBeGreaterThanOrEqual(4);
  for (let i = 0; i < count; i += 1) {
    const href = await lines.nth(i).locator('a').first().getAttribute('href');
    expect(href).toMatch(/^https:\/\/(www\.)?(nav|lovdata|skatteetaten|regjeringen|stortinget)\.no\//);
  }
  expect(await page.locator('.tl-seg').count()).toBeGreaterThanOrEqual(4);
  expect(await page.locator('.chart-col').count()).toBeGreaterThanOrEqual(6);
  const todos = page.locator('.check-item');
  expect(await todos.count()).toBeGreaterThanOrEqual(2);
  for (const item of await todos.all()) await expect(item.locator('a').first()).toHaveAttribute('href', /^https:\/\//);
  await expect(page.getByText('Vugge er ikke NAV').first()).toBeVisible();
  // The chart can be read with the keyboard.
  await page.locator('.chart-plot').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.chart-readout')).toContainText('Sum');
  await noMissingText(page);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
});

async function noSeriousProblems(page, label) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${label}: ${v.id} (${v.nodes.length}) ${v.nodes[0].target.join(' ')} — ${v.nodes[0].failureSummary?.split('\n')[1] ?? ''}`);
  expect(bad).toEqual([]);
}

const openPlan = async (page) => {
  await answerQuestions(page);
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
};

test('a period shows its weeks, start and stop when pressed, and the timeline comes before the figures', async ({ page }) => {
  await openPlan(page);
  // The timeline is the first card, and starts with the weeks before the birth.
  await expect(page.locator('.view > section').first()).toHaveAttribute('aria-labelledby', 'timeline-h');
  await expect(page.locator('#timeline-marks')).toHaveText(/Permisjonen starter 17\.\sfeb\.\s2027\..*termin, 10\.\smars\s2027.*brukt før 1\.\saug\.\s2028/);
  const first = page.locator('button.tl-seg[data-period="0"]');
  await expect(first).toHaveAttribute('aria-label', /^Ukene før fødsel · 3 uker\. Mor: /);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);

  await first.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await first.click();
  const sheet = page.locator('#period-sheet');
  await expect(sheet).toBeVisible();
  await expect(page.locator('dialog.sheet h2')).toHaveText('Mor: Ukene før fødsel');
  await expect(sheet.locator('#period-summary')).toHaveText(/3 uker \(15 hverdager\), fra 17\.\sfeb\.\s2027 til 9\.\smars\s2027\./);
  await expect(sheet.locator('#period-from')).toHaveValue('2027-02-17');
  await expect(sheet.locator('#period-to')).toHaveValue('2027-03-09');
  await expect(sheet.locator('#period-quota')).toContainText('ukene før fødsel');
  await expect(sheet.locator('#period-work')).toContainText('50 % jobb i 10 uker bruker 5 uker foreldrepenger');
  await noSeriousProblems(page, 'period sheet');
  await noMissingText(page);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  // The keyboard opens it too: Enter on the period.
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#period-sheet')).toBeVisible();
});

test('a period can be split, set to part-time and removed, a period can be added, and every change can be undone', async ({ page }) => {
  await openPlan(page);
  const blocks = page.locator('button.tl-seg');
  const count = await blocks.count();
  const figures = await page.locator('#figures').innerText();
  await expect(page.locator('#plan-undo')).toBeDisabled();

  // The partner's last benefit period: half-time work makes it twice as long.
  const last = page.locator('.tl-row').last().locator('button.tl-seg.seg-benefit').last();
  await last.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await last.click();
  const sheet = page.locator('#period-sheet');
  const weekdays = async () => Number((await sheet.locator('#period-summary').innerText()).match(/\((\d+)\shverdager\)/)[1]);
  const before = await weekdays();
  await sheet.locator('label', { hasText: '50 %' }).click();
  await expect.poll(weekdays).toBe(before * 2);
  await expect(page.locator('#plan-undo')).toBeEnabled();
  // The parent's later periods have moved with it. Unpaid leave after part-time leave is not
  // allowed, so that period is now marked.
  await expect(page.locator('button.tl-seg.seg-unpaidLeave.tl-invalid')).toHaveCount(1);

  // Split in two: one more period on the timeline, each half as long.
  await sheet.locator('#period-split').click();
  await expect(blocks).toHaveCount(count + 1);
  await expect.poll(weekdays).toBe(before);

  // Remove asks once more.
  await sheet.locator('#period-remove').click();
  await expect(sheet.locator('#period-remove')).toHaveText('Bekreft sletting');
  await sheet.locator('#period-remove').click();
  await expect(sheet).toHaveCount(0);
  await expect(blocks).toHaveCount(count);

  // Add a week of unpaid leave for the partner after the leave.
  await page.locator('#period-add').click();
  const add = page.locator('#add-sheet');
  await expect(add).toBeVisible();
  await noSeriousProblems(page, 'add sheet');
  await add.locator('label', { hasText: 'Ulønnet permisjon' }).click();
  await add.locator('#add-confirm').click();
  await expect(add).toHaveCount(0);
  await expect(blocks).toHaveCount(count + 1);
  await expect(page.locator('button.tl-seg.seg-unpaidLeave').last()).toHaveAttribute('aria-label', /1 uke/);

  // Undo takes each change back, the last with the keyboard, until the plan is as suggested.
  for (let i = 0; i < 3; i += 1) await page.locator('#plan-undo').click();
  await page.locator('#timeline-h').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('#plan-undo')).toBeDisabled();
  await expect(blocks).toHaveCount(count);
  await expect(page.getByText('Justert av deg')).toHaveCount(0);
  expect(await page.locator('#figures').innerText()).toBe(figures);
  await noMissingText(page);
});

test('a change the rules do not allow is marked on the period, names the rule and can be put right', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('#figures')).toBeVisible();
  await expect(page.locator('#plan-status')).toHaveText('Planen følger reglene.');

  // Start the first period three weeks earlier with the keyboard: more days than the rules give.
  const start = page.locator('[data-handle="0-from"]');
  await start.focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('PageDown');
  await expect(page.locator('#violations')).toBeVisible();
  await expect(page.locator('#violations .violation a').first()).toHaveAttribute('href', /^https:\/\/(www\.)?(nav|lovdata)\.no\//);
  await expect(page.locator('#figures')).toHaveCount(0);
  await expect(page.locator('[data-handle="0-from"]')).toBeFocused();
  // The period is marked with more than colour: an icon and words.
  const broken = page.locator('button.tl-seg.tl-invalid');
  await expect(broken).not.toHaveCount(0);
  await expect(broken.first()).toHaveAttribute('aria-label', /Bryter en regel/);
  await noSeriousProblems(page, 'plan that breaks a rule');

  // Its sheet says why and offers to put it right.
  await broken.first().evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await broken.first().click();
  await expect(page.locator('#period-violations a').first()).toHaveAttribute('href', /^https:\/\/(www\.)?(nav|lovdata)\.no\//);
  await page.locator('#period-fix').click();
  await expect(page.locator('#period-violations')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#figures')).toBeVisible();
  await expect(page.locator('button.tl-seg.tl-invalid')).toHaveCount(0);
  await expect(page.locator('#plan-status')).toHaveText('Planen følger reglene.');

  // The same from the page: break it again, then "Rett opp" under the reasons.
  await page.locator('[data-handle="0-from"]').focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('PageDown');
  await page.locator('#plan-fix').click();
  await expect(page.locator('#figures')).toBeVisible();

  await page.getByRole('button', { name: 'Tilbakestill' }).click();
  await expect(page.getByText('Justert av deg')).toHaveCount(0);

  // Shorten the last period by dragging the grip under its end: still allowed, and the figures follow.
  const before = await page.locator('#figures').innerText();
  const handles = page.locator('.tl-handle[data-handle$="-to"]');
  const last = handles.nth((await handles.count()) - 1);
  // In the middle of the screen, clear of the top bar and the tab bar.
  await last.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  const box = await last.boundingBox();
  await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 33, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText('Justert av deg')).toBeVisible();
  expect(await page.locator('#figures').innerText()).not.toBe(before);
});

test('every language shows every view without a missing text', async ({ page }) => {
  test.setTimeout(90_000);
  await answerQuestions(page);
  const titles = { en: 'Plan the leave', fi: 'Suunnittele vapaa', sv: 'Planera ledigheten', nb: 'Planlegg permisjonen' };
  for (const language of ['en', 'fi', 'sv', 'nb']) {
    await page.goto('/#/planner');
    await ready(page, 'planner');
    await page.locator(`input[name="language"][value="${language}"]`).check({ force: true });
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    await ready(page, 'planner');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles[language]);
    await noMissingText(page);
    await page.locator('#top-plan a.btn').click();
    await ready(page, 'plan');
    await noMissingText(page);
    await page.goto('/#/rules');
    await ready(page, 'rules');
    await noMissingText(page);
    await page.goto('/#/planner');
    await ready(page, 'planner');
    // Every question in the panel, and a period's sheet.
    const { close } = await openPanel(page);
    await noMissingText(page);
    await close();
    await page.locator('button.tl-seg').first().evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
    await page.locator('button.tl-seg').first().click();
    await expect(page.locator('#period-sheet')).toBeVisible();
    await noMissingText(page);
    await page.keyboard.press('Escape');
  }
});

test('the rules view lists every rule value with its source and check date', async ({ page }) => {
  const names = ['foreldrepenger', 'uttak', 'beregning', 'permisjon', 'grunnbelop', 'kontantstotte', 'barnehage', 'holidays', 'tax', 'stotte'];
  let expected = 0;
  for (const name of names) {
    const file = JSON.parse(await readFile(new URL(`../../data/rules/no/${name}.json`, import.meta.url), 'utf8'));
    expected += file.rules.reduce((n, r) => n + r.versions.length, 0);
  }
  await page.goto('/#/rules');
  await ready(page, 'rules');
  const versions = page.locator('.rule-version');
  await expect(versions).toHaveCount(expected);
  expect(await page.locator('.rule-version a[href^="https://"]').count()).toBe(expected);
  expect(await page.locator('.rule-version blockquote').count()).toBe(expected);
  await expect(page.locator('#rules-verified')).toContainText(/\d{4}/);

  // Structured values are shown as tables and lists in words, never as raw data.
  for (const [language, title] of [['en', 'The rules the app uses'], ['nb', 'Reglene appen bruker']]) {
    await page.locator(`input[name="language"][value="${language}"]`).check({ force: true });
    await expect(page.locator('h1')).toHaveText(title);
    await ready(page, 'rules');
    const text = (await page.locator('.rule-value-row').allInnerTexts()).join(' | ');
    expect(text).not.toMatch(/[{}[\]]|"\s*:|\b(true|false|null|undefined)\b|\[object/);
    await noMissingText(page);
  }
  const quotas = page.locator('.rule').filter({ has: page.locator('code', { hasText: /^foreldrepenger\.quota/ }) }).first();
  await expect(quotas.locator('table thead th')).toHaveText(['', '100 % dekning', '80 % dekning']);
  await expect(quotas.locator('tbody tr').first()).toContainText(/Mor\s*75 dager\s*95 dager/);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a whole session makes only same-origin requests', async ({ page, baseURL }) => {
  const foreign = [];
  page.on('request', (req) => {
    if (!req.url().startsWith(baseURL) && !req.url().startsWith('data:')) foreign.push(req.url());
  });
  await answerQuestions(page);
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  await page.goto('/#/rules');
  await ready(page, 'rules');
  await page.locator('#theme-toggle').click();
  await page.locator('input[name="language"][value="en"]').check({ force: true });
  await ready(page, 'rules');
  expect(foreign).toEqual([]);
});

for (const theme of ['dark', 'light']) {
  test(`no serious accessibility problems, ${theme} theme`, async ({ page }) => {
    test.setTimeout(90_000);
    await answerQuestions(page);
    if (theme === 'light') {
      await page.locator('#theme-toggle').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }
    const scan = async (label) => {
      const results = await new AxeBuilder({ page }).analyze();
      const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${label}: ${v.id} (${v.nodes.length}) ${v.nodes[0].target.join(' ')} — ${v.nodes[0].failureSummary?.split('\n')[1] ?? ''}`);
      expect(bad).toEqual([]);
    };
    await ready(page, 'planner');
    await scan('plans');
    await page.locator('#top-plan a.btn').click();
    await ready(page, 'plan');
    await scan('plan');
    await page.locator('details summary').first().click();
    await scan('plan, adjusting');
    await page.locator('[data-handle="0-from"]').focus();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('PageDown');
    await expect(page.locator('#violations')).toBeVisible();
    await scan('plan, not allowed');
    await page.goto('/#/rules');
    await ready(page, 'rules');
    await scan('rules');
    await page.goto('/#/planner');
    await ready(page, 'planner');
    const { close } = await openPanel(page);
    await scan('planner, every group of the panel open');
    await close();
    // The example plan of a first visit.
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await ready(page, 'planner');
    await scan('planner, example');
  });
}

test('keyboard only: a parameter can be changed and a plan opened', async ({ page }) => {
  await page.goto('/#/planner');
  await ready(page, 'planner');
  const { panel, close } = await openPanel(page);
  // Norway is chosen already and the other countries cannot be chosen yet.
  await expect(panel.locator('[data-step="country"] option:disabled')).toHaveCount(4);
  // Adoption with the arrow keys; the focus stays on the choice while the panel is drawn again.
  const event = panel.locator('[data-step="event"] input[type="radio"]');
  await event.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(event.nth(1)).toBeChecked();
  await expect(event.nth(1)).toBeFocused();
  await expect(panel.locator('[data-step="takeoverDate"]')).toHaveCount(1);
  await page.keyboard.press('ArrowLeft');
  await expect(event.first()).toBeChecked();
  await expect(panel.locator('[data-step="dueDate"]')).toHaveCount(1);
  await close();
  await ready(page, 'planner');
  // A suggested plan with the keyboard, then its details.
  await page.locator('#picks button').first().focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#picks button').first()).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#picks button').first()).toBeFocused();
  await page.locator('#top-plan a.btn').focus();
  await page.keyboard.press('Enter');
  await ready(page, 'plan');
});

test('the entitlement is shown in weeks for both coverage rates, with the date it must be used by', async ({ page }) => {
  await answerQuestions(page);
  const table = page.locator('#entitlement');
  await expect(table.locator('thead th')).toHaveText(['Del av perioden', 'Hvem', '100 % dekning', '80 % dekning']);
  await expect(table.locator('tbody tr').filter({ hasText: 'Mødrekvoten' })).toContainText('15 uker');
  await expect(table.locator('tbody tr').filter({ hasText: 'Fedrekvoten' })).toContainText('19 uker');
  await expect(table.locator('tbody tr').filter({ hasText: 'Fellesperioden' })).toContainText('20 uker og 1 dag');
  await expect(table.locator('tbody tr').last()).toContainText('49 uker');
  await expect(table.locator('tbody tr').last()).toContainText('61 uker og 1 dag');
  await expect(page.locator('#entitle-deadline')).toContainText('9. mars 2030');
  // The weeks are a fixed amount; the deadline is only the window they must be placed in.
  await expect(page.locator('#entitle-fixed')).toContainText('49 uker med 100 % dekning eller 61 uker og 1 dag med 80 % dekning');
  await expect(page.locator('#entitle-fixed')).toContainText('Fristen 9. mars 2030 gir ikke flere uker');
  await expect(page.locator('#window-bars .window-bar')).toHaveCount(2);
  await expect(page.locator('#window-bars')).toContainText('157 ukene fram til fristen');
});

test('disability benefit changes the other parent’s exemption from the activity requirement', async ({ page }) => {
  await answerQuestions(page, { choose: { 'p0.work': 6, 'p0.activity': 2, motherReceivesDisability: 1 } });
  const row = page.locator('#entitlement tbody tr').filter({ hasText: /uten aktivitetskrav/i });
  await expect(row).toContainText('15 uker');
  await expect(row).toContainText('19 uker');
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  await expect(page.locator('a[href*="lovdata.no"]')).not.toHaveCount(0);
});

test('salary and plan totals are shown before and after tax, with income year by year', async ({ page }) => {
  await page.goto('/#/planner');
  await ready(page, 'planner');
  // The income field shows what the yearly salary is after estimated tax.
  const first = await openPanel(page);
  await first.panel.locator('#f-p0-employee').fill('600000');
  await expect(first.panel.locator('[data-net="p0"]')).toContainText(/600\s000\skr før skatt i året er omtrent 4\d\d\s\d{3}\skr etter skatt/);
  await first.close();

  await answerQuestions(page);
  const salary = page.locator('#salary tbody tr');
  await expect(salary).toHaveCount(2);
  await expect(salary.first().locator('td').first()).toHaveText(/^600\s000\skr$/);
  await expect(salary.first().locator('td').nth(1)).toHaveText(/^4\d\d\s\d{3}\skr$/);
  // The headline is the income in the leave period as a share of ordinary work, with the dates.
  await expect(page.locator('#period-explained')).toHaveText(/Perioden er fra 17\.\sfeb\.\s2027, da permisjonen starter, til 31\.\sjuli\s2028/);
  await expect(page.locator('#top-plan .money-pair .label')).toHaveText(['Av vanlig inntekt etter skatt (anslag)']);
  const share = Number((await page.locator('#top-plan .money-pair .amount').innerText()).replace(/[^\d]/g, ''));
  expect(share).toBeGreaterThan(70);
  expect(share).toBeLessThanOrEqual(100);
  await expect(page.locator('#top-plan [data-share="kroner"]')).toHaveText(/kr etter skatt i perioden, mot .*kr med vanlig jobb/);
  await expect(page.locator('#use-by-shown')).toHaveText(/før 1\.\saug\.\s2028/);
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  const rows = page.locator('#income-years tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('#total-explained')).toContainText('fra januar 2027 til desember 2028 (24 måneder)');
  await expect(page.locator('#figures .money-pair .label')).toHaveText(['Av vanlig inntekt etter skatt (anslag)']);
  await expect(page.locator('#income-years thead th')).toHaveText(['År', 'Før skatt', 'Etter skatt (anslag)', 'Full jobb, etter skatt', 'Forskjell']);
  // The yearly figures add up to the total.
  const digits = (text) => Number(text.replace(/[^\d]/g, ''));
  const cells = await rows.evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent)));
  for (const column of [0, 1]) {
    const sum = cells.slice(0, 2).reduce((n, row) => n + digits(row[column]), 0);
    expect(Math.abs(sum - digits(cells[2][column]))).toBeLessThanOrEqual(3);
  }
  // The dated rows are grouped by year and end up at the same yearly amounts.
  const dated = page.locator('#dated-income tbody');
  await expect(dated).toHaveCount(2);
  for (const n of [0, 1]) {
    expect(Math.abs(digits(await dated.nth(n).locator('tr.total td').last().innerText()) - digits(cells[n][0]))).toBeLessThanOrEqual(15);
  }
  await expect(dated.first().locator('tr').first()).toContainText('1. jan. 2027');
  // The difference in the tile is the one the table ends with.
  const difference = page.locator('#figures-money tr', { hasText: 'Forskjell fra full jobb' });
  await expect(difference).toContainText(cells[2][3].replace(/\s*kr$/, ''));
  await noMissingText(page);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the income from birth to kindergarten follows the start date, and tables are copied as plain numbers', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await answerQuestions(page);
  // Born 10 March 2027: a right to a place from August 2028.
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  const section = page.locator('#until-kindergarten');
  await expect(section.locator('#kindergarten-date')).toHaveValue('2028-08-01');
  await expect(section.locator('#until-months tbody tr')).toHaveCount(18); // 17 months and the total

  await section.locator('.data-table', { has: page.locator('#until-months') }).getByRole('button').click();
  await expect(section.locator('.data-table', { has: page.locator('#until-months') }).getByRole('button')).toContainText('Kopiert');
  const copied = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const read = async (type) => (await item.getType(type)).text();
    return { text: await read('text/plain'), html: await read('text/html') };
  });
  const rows = copied.text.split(/\r?\n/).map((line) => line.split('\t'));
  expect(rows).toHaveLength(19);
  expect(new Set(rows.map((r) => r.length)).size).toBe(1);
  for (const row of rows.slice(1)) for (const cell of row.slice(1)) expect(cell).toMatch(/^-?\d+$/);
  const before = rows[0].indexOf('Før skatt');
  const sum = rows.slice(1, -1).reduce((n, r) => n + Number(r[before]), 0);
  expect(Math.abs(sum - Number(rows.at(-1)[before]))).toBeLessThanOrEqual(10);
  expect(copied.html).toContain('<table>');

  // An earlier start gives a shorter period, in the figures at the top too, and is remembered.
  await section.locator('#kindergarten-date').fill('2028-03-15');
  await expect(section.locator('#until-months tbody tr')).toHaveCount(14);
  await expect(page.locator('#figures-money')).toContainText('10. mars 2027 – 14. mars 2028');
  await page.reload();
  await ready(page, 'plan');
  await expect(section.locator('#kindergarten-date')).toHaveValue('2028-03-15');
  await noMissingText(page);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('choosing 100 % gives only plans at the full rate', async ({ page }) => {
  await answerQuestions(page, { choose: { rate: 1 } });
  await expect(page.locator('#entitlement thead th')).toHaveText(['Del av perioden', 'Hvem', '100 % dekning']);
  await (await slider(page)).focus();
  for (const key of ['Home', 'End']) {
    await page.keyboard.press(key);
    await page.locator('#top-plan a.btn').click();
    await ready(page, 'plan');
    await expect(page.locator('#reconciliation .stat').first()).toContainText('100');
    await expect(page.locator('#recon-quota tbody tr').last()).toContainText('49 uker');
    await page.goBack();
    await ready(page, 'planner');
    await (await slider(page)).focus();
  }
});

test('reconciliation: weeks, public holidays and paid holiday with carry-over add up on the page', async ({ page }) => {
  await answerQuestions(page, { choose: { 'p0.publicHolidays': 1, 'p1.publicHolidays': 1, rate: 1 }, set: { 'p0.carryOver': 5 } });
  await (await slider(page)).focus();
  await page.keyboard.press('End');
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');

  const quota = page.locator('#recon-quota tbody tr');
  await expect(quota.filter({ hasText: 'Mødrekvoten' })).toContainText('15 uker');
  await expect(quota.filter({ hasText: 'Fedrekvoten' })).toContainText('15 uker');
  await expect(quota.last().locator('td').nth(1)).toHaveText('49 uker');
  await expect(quota.last().locator('td').nth(2)).toHaveText('49 uker');
  await expect(quota.last().locator('td').nth(3)).toHaveText('0 dager');
  await expect(page.locator('#reconciliation')).toContainText('9. mars 2030');

  // Due 10 March 2027: the mother's benefit pauses on Ascension Day and 17 May.
  const paused = page.locator('#recon-parents tbody tr').filter({ hasText: 'Helligdager med pause' });
  await expect(paused.locator('td').first()).toHaveText('2');
  const line = page.locator('.explain-line').filter({ hasText: 'helligdager' }).first();
  await expect(line).toContainText('6. mai 2027');
  await expect(line.locator('a').first()).toHaveAttribute('href', /^https:\/\/lovdata\.no\//);
  await expect(page.locator('.check-item').filter({ hasText: 'helligdagene' }).first()).toBeVisible();

  // Paid holiday: 25 days a year plus 5 carried over, all used with the leave.
  const first = page.locator('#recon-holiday tbody tr').first();
  await expect(first.locator('td')).toHaveText(['Mor', '25', '5', '30', '0']);

  // A period with pauses is one block on the timeline and can still be adjusted.
  const blocks = await page.locator('.tl-seg').count();
  expect(blocks).toBeLessThanOrEqual(8);
  const handles = page.locator('.tl-handle[data-edge="to"][aria-label*="foreldrepenger"]');
  await handles.nth((await handles.count()) - 1).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('Justert av deg')).toBeVisible();
  await expect(page.locator('#recon-quota tbody tr').last().locator('td').nth(3)).toHaveText('1 dag');
  await noMissingText(page);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('other benefits are listed with amounts from the rule data and official links', async ({ page }) => {
  await answerQuestions(page, { income: '400000' });
  await page.locator('#other > summary').click();
  const items = page.locator('#other-benefits li');
  await expect(items).toHaveCount(5);
  await expect(page.locator('#other-benefits [data-benefit="barnetrygd"]')).toContainText(/2\s012\skr i måneden, 24\s144\skr i året, skattefritt/);
  await expect(page.locator('#other-benefits [data-benefit="foreldrefradrag"]')).toContainText(/inntil 15\s000\skr i året/);
  await expect(page.locator('#other-benefits [data-benefit="omsorgsopptjening"]')).toContainText('hos dere mor og far');
  for (const item of await items.all()) await expect(item.locator('a[href^="https://"]').first()).toBeVisible();
  // A parent alone gets the items for single parents as well.
  await answerQuestions(page, { choose: { household: 1 } });
  await expect(page.locator('#other-benefits [data-benefit="utvidetBarnetrygd"]')).toContainText(/2\s572\skr i måneden/);
  await expect(page.locator('#other-benefits [data-benefit="overgangsstonad"]')).toHaveCount(1);
  await noMissingText(page);
});

test('the rules can be searched and filtered, and each choice shows how many rules it gives', async ({ page }) => {
  await page.goto('/#/rules');
  await ready(page, 'rules');
  const visible = page.locator('details.rule:not([hidden])');
  const total = await page.locator('details.rule').count();
  await expect(page.locator('#rules-count')).toHaveText(`Viser ${total} av ${total} regler`);
  await expect(page.locator('#rules-mine')).toBeDisabled();

  // Search: every word must match; a short list opens by itself.
  await page.locator('#rules-search').fill('fedrekvote mødrekvote');
  await expect(visible).not.toHaveCount(total);
  await page.locator('#rules-search').fill('makspris barnehageplass per måned');
  await expect(visible).toHaveCount(1);
  await expect(visible.first()).toHaveAttribute('open', '');
  await expect(visible.first().locator('blockquote')).toHaveCount(2);
  for (const quote of await visible.first().locator('blockquote').all()) await expect(quote).toBeVisible();
  await expect(visible.first().locator('a[href^="https://www.udir.no/"]')).toHaveCount(2);

  await page.locator('#rules-search').fill('finnes-ikke-xyz');
  await expect(page.locator('#rules-empty')).toBeVisible();
  await page.locator('#rules-reset').click();
  await expect(visible).toHaveCount(total);
  await expect(page.locator('#rules-search')).toBeFocused();

  // Filters combine, and the numbers on the choices follow the other filters.
  const chip = (filter, value) => page.locator(`.filter-chip[data-filter="${filter}"][data-value="${value}"]`);
  await chip('topic', 'tax').click();
  await expect(chip('topic', 'tax')).toHaveAttribute('aria-pressed', 'true');
  const inTax = await visible.count();
  expect(inTax).toBeGreaterThan(5);
  await expect(page.locator('section.card:not([hidden]) h2')).toHaveText(['Skatt']);
  await chip('kind', 'percent').click();
  const percentInTax = await visible.count();
  expect(percentInTax).toBeLessThan(inTax);
  await expect(chip('kind', 'percent').locator('.chip-count')).toHaveText(String(percentInTax));
  await expect(chip('topic', 'all').locator('.chip-count')).not.toHaveText(String(percentInTax));
  // Pressing a chosen filter again takes it away.
  await chip('kind', 'percent').click();
  await expect(visible).toHaveCount(inTax);
  await page.locator('#rules-expand').click();
  await expect(visible.first()).toHaveAttribute('open', '');
  await noMissingText(page);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);

  // With answers, the rules behind the person's own plans can be picked out, and a rule can be linked to.
  await answerQuestions(page);
  await page.goto('/#/rules');
  await ready(page, 'rules');
  await page.locator('#rules-reset').click();
  await page.locator('#rules-mine').check();
  const mine = await visible.count();
  expect(mine).toBeGreaterThan(10);
  expect(mine).toBeLessThan(total);
  await expect(visible.first().locator('summary .chip')).toHaveText('Brukt i planene dine');
  await page.goto('/#/rules/foreldrepenger.latestUseYears');
  await ready(page, 'rules');
  await expect(visible).toHaveCount(1);
  await expect(visible.first().locator('code')).toHaveText('foreldrepenger.latestUseYears');
});

test('the answers can be reset: asks first, then deletes them and shows the example again', async ({ page }) => {
  await answerQuestions(page);
  const { panel } = await openPanel(page);
  await expect(panel.locator('#f-date')).toHaveValue('2027-03-10');

  // Cancel keeps everything.
  await panel.locator('#reset-answers').click();
  await expect(page.getByRole('button', { name: 'Avbryt' })).toBeVisible();
  await page.getByRole('button', { name: 'Avbryt' }).click();
  await expect(page.locator('#reset-confirm')).toHaveCount(0);
  await expect(panel.locator('#f-date')).toHaveValue('2027-03-10');

  await panel.locator('#reset-answers').click();
  await page.locator('#reset-confirm').click();
  await expect(page.locator('#toast')).toHaveText('Svarene er slettet.');
  await ready(page, 'planner');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('vugge.state.v1')));
  expect(saved.answers.date).toBe('');
  expect(saved.answers.p0.employee).toBe(null);
  // Without answers the planner is back at the example.
  await expect(page.locator('#example-note')).toBeVisible();
  const again = await openPanel(page);
  await expect(again.panel.locator('#f-date')).toHaveValue('');
  await noMissingText(page);
});

test('answers saved under the old name are moved to Vugge once, in Norway', async ({ page }) => {
  await answerQuestions(page);
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('vugge.state.v1'));
    delete saved.answers.country;
    Object.assign(saved, { step: 2, reached: 2, language: 'en' });
    localStorage.setItem('fibr0.state.v1', JSON.stringify(saved));
    localStorage.removeItem('vugge.state.v1');
  });
  await page.goto('/#/planner');
  await page.reload();
  await ready(page, 'planner');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const stored = await page.evaluate(() => ({ old: localStorage.getItem('fibr0.state.v1'), now: JSON.parse(localStorage.getItem('vugge.state.v1')) }));
  expect(stored.old).toBe(null);
  expect(stored.now.answers.country).toBe('NO');
  expect(stored.now.answers.date).toBe('2027-03-10');
  // How far the questions had got is no longer kept.
  expect(stored.now.step).toBe(undefined);
  await expect(page.locator('#picks .plan-chip').first()).toBeVisible();
});

test('unpaid leave as a break in the leave and a chosen split of the shared period change the plans, last, and can be taken back', async ({ page }) => {
  await answerQuestions(page, { choose: { 'p0.unpaid': 3, sharedSplit: 1 }, set: { sharedSplit: 6 } });
  const { panel, close } = await openPanel(page);
  await panel.locator('#f-p0-unpaidWeeks').fill('4.4');
  await panel.locator('#f-p0-unpaidAfter').fill('3');
  await panel.locator('#f-p0-unpaidAfter').blur();
  await expect(panel.locator('#f-p0-unpaidAfter')).toHaveValue('6'); // the first six weeks cannot be paused
  await panel.locator('#f-p0-unpaidAfter').fill('10');
  await panel.locator('#f-p0-unpaidAfter').blur();
  await expect(panel.locator('#f-partnerSharedWeeks')).toHaveValue('6');
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
  await close();
  await ready(page, 'planner');
  const labels = () => page.locator('.timeline .tl-seg').evaluateAll((segments) => segments.map((s) => s.getAttribute('aria-label')));
  expect((await labels()).filter((l) => /\. Mor: ulønnet permisjon/i.test(l))).toHaveLength(1);
  expect((await labels()).filter((l) => /\. Far: .*fellesperioden/.test(l)).length).toBeGreaterThan(0);

  await page.reload();
  await ready(page, 'planner');
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  await expect(page.locator('.explain-line', { hasText: 'Foreldrepengene settes på pause' })).toHaveCount(1);
  await noMissingText(page);

  // Back to leaving both to the app.
  await answerQuestions(page, { choose: { 'p0.unpaid': 0, sharedSplit: 0 } });
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  await expect(page.locator('.explain-line', { hasText: 'Foreldrepengene settes på pause' })).toHaveCount(0);
});

test('wishes no plan can meet are explained, and can be changed on the spot', async ({ page }) => {
  // The mother back at work on the due date: no plan can meet that.
  await answerQuestions(page, { choose: { 'p0.return': 1 } });
  await expect(page.locator('#no-plans')).toContainText('Ingen plan oppfyller ønskene dere har lagt inn');
  await expect(page.locator('#top-plan')).toHaveCount(0);
  const { panel } = await openPanel(page);
  await panel.locator('[data-step="return"][data-parent="p0"] .segmented label').first().click();
  await expect(page.locator('#top-plan')).toHaveCount(1);
  await expect(page.locator('#no-plans')).toHaveCount(0);
});

test('the leave is used before barnehage starts unless another date is chosen', async ({ page }) => {
  // Due 20 August 2027: the child has a right to a place from 1 August 2028, and little else fits.
  await answerQuestions(page, { date: '2027-08-20' });
  await expect(page.locator('#use-by-shown')).toHaveText(/før 1\.\saug\.\s2028/);
  const lastDays = await page.locator('#picks .plan-chip').evaluateAll((chips) => chips.map((chip) => chip.dataset.last));
  expect(lastDays.length).toBeGreaterThan(0);
  for (const day of lastDays) expect(day).toMatch(/^2028-/);

  // A date no plan can meet: the app says which date works and offers it.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('vugge.state.v1'));
    Object.assign(saved.answers, { useBy: 'date', useByDate: '2027-12-01' });
    localStorage.setItem('vugge.state.v1', JSON.stringify(saved));
  });
  await page.reload();
  await ready(page, 'planner');
  await expect(page.locator('#use-by-too-early')).toHaveText(/Ingen plan rekker å bruke all permisjonen før 1\.\sdes\.\s2027/);
  await page.locator('#use-earliest').click();
  await expect(page.locator('#picks .plan-chip').first()).toBeVisible();
  await expect(page.locator('#use-by-too-early')).toHaveCount(0);

  // With no limit of one's own, longer plans come back.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('vugge.state.v1'));
    Object.assign(saved.answers, { useBy: 'limit', useByDate: '' });
    localStorage.setItem('vugge.state.v1', JSON.stringify(saved));
  });
  await page.reload();
  await ready(page, 'planner');
  await expect(page.locator('#use-by-shown')).toHaveCount(0);
  await expect(page.locator('#period-explained')).toHaveText(/da den lengste planen er slutt/);
  await noMissingText(page);
});

test('the use-by question offers barnehage start, a date or no limit, with barnehage start chosen', async ({ page }) => {
  await answerQuestions(page);
  const { panel } = await openPanel(page);
  const useBy = panel.locator('[data-step="useBy"]');
  await expect(useBy.locator('label')).toHaveText('Når skal all permisjonen være brukt?');
  await expect(useBy.locator('option')).toHaveText(['Før barnehagestart', 'Før en dato vi velger', 'Ingen egen grense']);
  await expect(useBy.locator('select')).toHaveValue('0');
  // A date of one's own must be given before the plan follows.
  await useBy.locator('select').selectOption({ index: 1 });
  await expect(page.locator('#planner-waiting')).toHaveCount(1);
  await panel.locator('#f-useByDate').fill('2028-06-01');
  await expect(page.locator('#planner-waiting')).toHaveCount(0);
  await noMissingText(page);
});

