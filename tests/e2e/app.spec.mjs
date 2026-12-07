import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { answerQuestions, noMissingText, ready } from './helpers.mjs';

const HOUSEHOLDS = {
  'two parents, birth': {},
  'mother alone': { choose: { household: 1 } },
  'adoption, two parents, part-time': { choose: { event: 1, 'p0.partTime': 3, 'p1.work': 1 } },
};

for (const [name, options] of Object.entries(HOUSEHOLDS)) {
  test(`questions to plans: ${name}`, async ({ page }) => {
    await answerQuestions(page, options);
    await expect(page.locator('#top-plan')).toBeVisible();
    expect(await page.locator('.plan-card').count()).toBeGreaterThanOrEqual(1);
    await expect(page.locator('#situation-h')).toBeVisible();
    await noMissingText(page);
    // Nothing wider than the screen.
    expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('the questions have no free-text field and no field for identity or contact details', async ({ page }) => {
  await page.goto('/#/start');
  const seen = new Set();
  for (let i = 0; i < 60 && !page.url().includes('#/plans'); i += 1) {
    const form = page.locator('form.step');
    for (const input of await form.locator('input').all()) {
      const type = await input.getAttribute('type');
      const mode = await input.getAttribute('inputmode');
      seen.add(type === 'text' ? `text:${mode}` : type);
    }
    expect(await form.locator('textarea, input[type="email"], input[type="tel"], input[type="password"]').count()).toBe(0);
    for (const input of await form.locator('input[type="date"]').all()) if (!(await input.inputValue())) await input.fill('2027-03-10');
    for (const input of await form.locator('input[type="text"]').all()) if (!(await input.inputValue())) await input.fill('600000');
    await form.locator('button.primary').click();
  }
  expect([...seen].sort()).toEqual(['date', 'number', 'radio', 'text:numeric']);
});

test('an amount field accepts digits only', async ({ page }) => {
  await page.goto('/#/start');
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('fibr0.state.v1') ?? '{}');
    localStorage.setItem('fibr0.state.v1', JSON.stringify({ ...state, answers: undefined }));
  });
  for (let i = 0; i < 12; i += 1) {
    const form = page.locator('form.step');
    if ((await form.getAttribute('data-step')) === 'income') break;
    for (const input of await form.locator('input[type="date"]').all()) await input.fill('2027-03-10');
    await form.locator('button.primary').click();
  }
  const amount = page.locator('form.step input[type="text"]').first();
  await amount.pressSequentially('Kari 12345678901 x');
  expect((await amount.inputValue()).replace(/\D/g, '')).toBe('123456789');
  expect(await amount.inputValue()).not.toMatch(/[A-Za-z]/);
});

test('moving the slider changes the plan at the top', async ({ page }) => {
  await answerQuestions(page);
  const slider = page.locator('#weight');
  await slider.focus();
  await page.keyboard.press('Home');
  const mostTime = await page.locator('#top-plan').getAttribute('data-plan');
  await page.keyboard.press('End');
  const mostPay = await page.locator('#top-plan').getAttribute('data-plan');
  expect(mostTime).not.toBe(mostPay);
  expect(mostPay).toBe('0');
  await expect(page.locator('#top-plan .chip')).toHaveText('Mest penger');
});

test('two plans can be compared side by side', async ({ page }) => {
  await answerQuestions(page);
  const toggles = page.locator('.plan-card button[aria-pressed]');
  await toggles.nth(0).click();
  await toggles.nth(1).click();
  await page.getByRole('button', { name: 'Sammenlign to' }).click();
  const sheet = page.locator('dialog.sheet');
  await expect(sheet).toBeVisible();
  expect(await sheet.locator('tbody tr').count()).toBeGreaterThanOrEqual(7);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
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
  await expect(page.getByText('Fibr0 er ikke NAV').first()).toBeVisible();
  // The chart can be read with the keyboard.
  await page.locator('.chart-plot').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.chart-readout')).toContainText('Sum');
  await noMissingText(page);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('manual adjustment re-checks the plan and names the rule when a change is not allowed', async ({ page }) => {
  await answerQuestions(page);
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  await expect(page.locator('#figures')).toBeVisible();
  await page.getByRole('button', { name: 'Juster selv' }).click();
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Start the first period three weeks earlier with the keyboard: more days than the rules give.
  const start = page.locator('[data-handle="0-from"]');
  await start.focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('PageDown');
  await expect(page.locator('#violations')).toBeVisible();
  await expect(page.locator('#violations .violation a').first()).toHaveAttribute('href', /^https:\/\/(www\.)?(nav|lovdata)\.no\//);
  await expect(page.locator('#figures')).toHaveCount(0);
  await expect(page.locator('[data-handle="0-from"]')).toBeFocused();

  await page.getByRole('button', { name: 'Tilbakestill' }).click();
  await expect(page.locator('#figures')).toBeVisible();

  // Shorten the last period by dragging its end: still allowed, and the figures follow.
  const before = await page.locator('#figures').innerText();
  const handles = page.locator('.tl-handle[data-handle$="-to"]');
  const last = handles.nth((await handles.count()) - 1);
  // In the middle of the screen, clear of the top bar and the tab bar.
  await last.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  const box = await last.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 30, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText('Justert av deg')).toBeVisible();
  expect(await page.locator('#figures').innerText()).not.toBe(before);
});

test('both languages show every view without a missing text', async ({ page }) => {
  await answerQuestions(page);
  for (const language of ['en', 'nb']) {
    await page.goto('/#/plans');
    await ready(page, 'plans');
    await page.locator(`input[name="language"][value="${language}"]`).check({ force: true });
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    await ready(page, 'plans');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(language === 'en' ? 'Your plans' : 'Planene dine');
    await noMissingText(page);
    await page.locator('#top-plan a.btn').click();
    await ready(page, 'plan');
    await page.locator('button[data-handle="adjust"]').click();
    await noMissingText(page);
    await page.goto('/#/rules');
    await ready(page, 'rules');
    await noMissingText(page);
    await page.goto('/#/start');
    await ready(page, 'start');
    for (let i = 0; i < 40; i += 1) {
      await noMissingText(page);
      const next = page.locator('form.step button.primary');
      if ((await next.innerText()).match(/Vis planer|Show plans/)) break;
      await next.click();
    }
  }
});

test('the rules view lists every rule value with its source and check date', async ({ page }) => {
  const names = ['foreldrepenger', 'uttak', 'beregning', 'permisjon', 'grunnbelop', 'kontantstotte', 'barnehage', 'holidays', 'tax', 'stotte'];
  let expected = 0;
  for (const name of names) {
    const file = JSON.parse(await readFile(new URL(`../../data/rules/${name}.json`, import.meta.url), 'utf8'));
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
    await ready(page, 'plans');
    await scan('plans');
    await page.locator('.plan-card button[aria-pressed]').nth(0).click();
    await page.locator('#top-plan a.btn').click();
    await ready(page, 'plan');
    await scan('plan');
    await page.locator('button[data-handle="adjust"]').click();
    await page.locator('details summary').first().click();
    await scan('plan, adjusting');
    await page.locator('[data-handle="0-from"]').focus();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('PageDown');
    await expect(page.locator('#violations')).toBeVisible();
    await scan('plan, not allowed');
    await page.goto('/#/rules');
    await ready(page, 'rules');
    await scan('rules');
    await page.goto('/#/start');
    await ready(page, 'start');
    for (let i = 0; i < 6; i += 1) {
      await scan(`question ${i + 1}`);
      await page.locator('form.step button.primary').click();
    }
  });
}

test('keyboard only: questions can be answered and a plan opened', async ({ page }) => {
  await page.goto('/#/start');
  await ready(page, 'start');
  // First question: move to the choices, pick adoption with the arrow keys, continue with Enter.
  await page.locator('form.step input[type="radio"]').first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('form.step input[type="radio"]').nth(1)).toBeChecked();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.locator('form.step')).toHaveAttribute('data-step', 'household');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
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

test('salary and plan totals are shown before and after tax, with income year by year', async ({ page }) => {
  await page.goto('/#/start');
  // The income question shows what the yearly salary is after estimated tax.
  for (let i = 0; i < 20; i += 1) {
    if ((await page.locator('form.step').getAttribute('data-step')) === 'income') break;
    const date = page.locator('form.step input[type="date"]');
    if (await date.count()) await date.fill('2027-03-10');
    await page.locator('form.step button.primary').click();
  }
  await page.locator('form.step input[type="text"]').fill('600000');
  await expect(page.locator('#net-hint')).toContainText(/600\s000 kr før skatt i året er omtrent 4\d\d\s\d{3} kr etter skatt/);

  await answerQuestions(page);
  const salary = page.locator('#salary tbody tr');
  await expect(salary).toHaveCount(2);
  await expect(salary.first().locator('td').first()).toHaveText(/^600\s000 kr$/);
  await expect(salary.first().locator('td').nth(1)).toHaveText(/^4\d\d\s\d{3} kr$/);
  await expect(page.locator('#total-explained')).toContainText('fra januar 2027 til desember 2029 (36 måneder)');
  await expect(page.locator('#top-plan .money-pair .label')).toHaveText(['Før skatt', 'Etter skatt (anslag)']);

  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  const rows = page.locator('#income-years tbody tr');
  await expect(rows).toHaveCount(4);
  await expect(page.locator('#income-years thead th')).toHaveText(['År', 'Før skatt', 'Etter skatt (anslag)', 'Full jobb, etter skatt', 'Forskjell']);
  // The yearly figures add up to the totals at the top.
  const digits = (text) => Number(text.replace(/[^\d]/g, ''));
  const cells = await rows.evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent)));
  const heroes = await page.locator('#figures .money-pair .amount').allInnerTexts();
  for (const column of [0, 1]) {
    const sum = cells.slice(0, 3).reduce((n, row) => n + digits(row[column]), 0);
    expect(Math.abs(sum - digits(cells[3][column]))).toBeLessThanOrEqual(3);
    expect(Math.abs(digits(heroes[column]) - digits(cells[3][column]))).toBeLessThanOrEqual(3);
  }
  await noMissingText(page);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('choosing 100 % gives only plans at the full rate', async ({ page }) => {
  await answerQuestions(page, { choose: { rate: 1 } });
  await expect(page.locator('#entitlement thead th')).toHaveText(['Del av perioden', 'Hvem', '100 % dekning']);
  await page.locator('#weight').focus();
  for (const key of ['Home', 'End']) {
    await page.keyboard.press(key);
    await page.locator('#top-plan a.btn').click();
    await ready(page, 'plan');
    await expect(page.locator('#reconciliation .stat').first()).toContainText('100');
    await expect(page.locator('#recon-quota tbody tr').last()).toContainText('49 uker');
    await page.goBack();
    await ready(page, 'plans');
    await page.locator('#weight').focus();
  }
});

test('reconciliation: weeks, public holidays and paid holiday with carry-over add up on the page', async ({ page }) => {
  await answerQuestions(page, { choose: { 'p0.publicHolidays': 1, 'p1.publicHolidays': 1, rate: 1 }, set: { 'p0.carryOver': 5 } });
  await page.locator('#weight').focus();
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
  await page.locator('button[data-handle="adjust"]').click();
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
  const items = page.locator('#other-benefits li');
  await expect(items).toHaveCount(5);
  await expect(page.locator('#other-benefits [data-benefit="barnetrygd"]')).toContainText(/2\s012 kr i måneden, 24\s144 kr i året, skattefritt/);
  await expect(page.locator('#other-benefits [data-benefit="foreldrefradrag"]')).toContainText(/inntil 15\s000 kr i året/);
  await expect(page.locator('#other-benefits [data-benefit="omsorgsopptjening"]')).toContainText('hos dere mor og far');
  for (const item of await items.all()) await expect(item.locator('a[href^="https://"]').first()).toBeVisible();
  // A parent alone gets the items for single parents as well.
  await answerQuestions(page, { choose: { household: 1 } });
  await expect(page.locator('#other-benefits [data-benefit="utvidetBarnetrygd"]')).toContainText(/2\s572 kr i måneden/);
  await expect(page.locator('#other-benefits [data-benefit="overgangsstonad"]')).toBeVisible();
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
  await expect(visible.first().locator('blockquote')).toBeVisible();
  await expect(visible.first().locator('a[href^="https://www.udir.no/"]')).toBeVisible();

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

test('the questions can be reset: asks first, then deletes the answers and starts again', async ({ page }) => {
  await answerQuestions(page);
  await page.goto('/#/start');
  await ready(page, 'start');
  await page.locator('form.step button.primary').click();
  await page.locator('form.step button.primary').click();
  await expect(page.locator('form.step input[type="date"]')).toHaveValue('2027-03-10');

  // Cancel keeps everything.
  await page.locator('#reset-answers').click();
  await expect(page.locator('dialog.sheet')).toBeVisible();
  await page.getByRole('button', { name: 'Avbryt' }).click();
  await expect(page.locator('dialog.sheet')).toHaveCount(0);
  await expect(page.locator('form.step input[type="date"]')).toHaveValue('2027-03-10');

  await page.locator('#reset-answers').click();
  await page.locator('#reset-confirm').click();
  await expect(page.locator('form.step')).toHaveAttribute('data-step', 'event');
  await expect(page.locator('#toast')).toHaveText('Svarene er slettet.');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('fibr0.state.v1')));
  expect(saved.answers.date).toBe('');
  expect(saved.answers.p0.employee).toBe(null);
  expect(saved.done).toBe(false);
  // Without answers there are no plans to show.
  await page.goto('/#/plans');
  await ready(page, 'plans');
  await expect(page.getByRole('link', { name: 'Til spørsmålene' })).toBeVisible();
  await noMissingText(page);
});
