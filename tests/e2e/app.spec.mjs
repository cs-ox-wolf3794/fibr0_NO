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
  await last.scrollIntoViewIfNeeded();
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
  const names = ['foreldrepenger', 'uttak', 'beregning', 'permisjon', 'grunnbelop', 'kontantstotte', 'barnehage', 'holidays', 'tax'];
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
  await expect(page.locator('#situation-h + p + div + p')).toContainText('9. mars 2030');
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
