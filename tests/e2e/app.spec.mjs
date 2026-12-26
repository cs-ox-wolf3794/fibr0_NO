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
    const state = JSON.parse(localStorage.getItem('vugge.state.v1') ?? '{}');
    localStorage.setItem('vugge.state.v1', JSON.stringify({ ...state, answers: undefined }));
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

test('the pot fills while the questions are answered, and the parent being asked about is active', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/start');
  const balls = page.locator('.scene .ball');
  await expect(page.locator('.person')).toHaveCount(2);
  await expect(balls).toHaveCount(0);
  const seen = {};
  for (let i = 0; i < 60 && !page.url().includes('#/plans'); i += 1) {
    const form = page.locator('form.step');
    const parent = await form.getAttribute('data-parent');
    if (parent) {
      await expect(page.locator('.person.active')).toHaveAttribute('data-role', parent === 'p0' ? 'mother' : 'father');
      seen[parent] = await balls.count();
    }
    for (const input of await form.locator('input[type="date"]').all()) await input.fill('2027-03-10');
    for (const input of await form.locator('input[inputmode="numeric"][type="text"]').all()) await input.fill('600000');
    await form.locator('button.primary').click();
  }
  expect(seen.p0).toBeGreaterThan(0);
  expect(seen.p1).toBeGreaterThan(seen.p0);
});

test('extra days are drawn apart from ordinary leave and match the list for every kind of plan', async ({ page }) => {
  await answerQuestions(page);
  const number = async (locator) => Number((await locator.innerText()).replace(/[^\d,]/g, '').replace(',', '.'));
  const extras = [];
  for (const key of ['Home', 'End']) {
    await page.locator('#weight').focus();
    await page.keyboard.press(key);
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
  const titles = { en: 'Your plans', fi: 'Suunnitelmanne', sv: 'Era planer', nb: 'Planene dine' };
  for (const language of ['en', 'fi', 'sv', 'nb']) {
    await page.goto('/#/plans');
    await ready(page, 'plans');
    await page.locator(`input[name="language"][value="${language}"]`).check({ force: true });
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    await ready(page, 'plans');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(titles[language]);
    await noMissingText(page);
    await page.locator('#top-plan a.btn').click();
    await ready(page, 'plan');
    await noMissingText(page);
    await page.goto('/#/rules');
    await ready(page, 'rules');
    await noMissingText(page);
    await page.goto('/#/start');
    await ready(page, 'start');
    for (let i = 0; i < 40; i += 1) {
      await noMissingText(page);
      const next = page.locator('form.step button.primary');
      if ((await next.innerText()).match(/Vis planer|Show plans|Näytä suunnitelmat|Visa planer/)) break;
      await next.click();
    }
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
    await ready(page, 'plans');
    await scan('plans');
    await page.locator('.plan-card button[aria-pressed]').nth(0).click();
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
  // The country comes first; Norway is chosen already and the others cannot be chosen yet.
  await expect(page.locator('form.step')).toHaveAttribute('data-step', 'country');
  await page.locator('form.step input[type="radio"]:checked').focus();
  await expect(page.locator('form.step input[type="radio"]:disabled')).toHaveCount(4);
  await page.keyboard.press('Enter');
  await expect(page.locator('form.step')).toHaveAttribute('data-step', 'event');
  // Next question: move to the choices, pick adoption with the arrow keys, continue with Enter.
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
  await page.goto('/#/start');
  // The income question shows what the yearly salary is after estimated tax.
  for (let i = 0; i < 20; i += 1) {
    if ((await page.locator('form.step').getAttribute('data-step')) === 'income') break;
    const date = page.locator('form.step input[type="date"]');
    if (await date.count()) await date.fill('2027-03-10');
    await page.locator('form.step button.primary').click();
  }
  await page.locator('form.step input[type="text"]').fill('600000');
  await expect(page.locator('#net-hint')).toContainText(/600\s000\skr før skatt i året er omtrent 4\d\d\s\d{3}\skr etter skatt/);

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
  // Every tile shows what the two incomes of 600 000 come to without leave.
  const working = page.locator('#top-plan .figures tr, .plan-card .figures tr', { hasText: 'Uten permisjon, per år' });
  expect(await working.count()).toBeGreaterThan(1);
  for (const line of await working.all()) await expect(line).toContainText(/1\.\sjan\.\s2027\s–\s31\.\sdes\.\s2028\s*1\s200\s000/);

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
  await expect(page.locator('#top-plan .figures')).toContainText('10. mars 2027 – 31. juli 2028');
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
  await expect(page.locator('#other-benefits [data-benefit="barnetrygd"]')).toContainText(/2\s012\skr i måneden, 24\s144\skr i året, skattefritt/);
  await expect(page.locator('#other-benefits [data-benefit="foreldrefradrag"]')).toContainText(/inntil 15\s000\skr i året/);
  await expect(page.locator('#other-benefits [data-benefit="omsorgsopptjening"]')).toContainText('hos dere mor og far');
  for (const item of await items.all()) await expect(item.locator('a[href^="https://"]').first()).toBeVisible();
  // A parent alone gets the items for single parents as well.
  await answerQuestions(page, { choose: { household: 1 } });
  await expect(page.locator('#other-benefits [data-benefit="utvidetBarnetrygd"]')).toContainText(/2\s572\skr i måneden/);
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

test('the questions can be reset: asks first, then deletes the answers and starts again', async ({ page }) => {
  await answerQuestions(page);
  await page.goto('/#/start');
  await ready(page, 'start');
  for (let i = 0; i < 3; i += 1) await page.locator('form.step button.primary').click();
  await expect(page.locator('form.step input[type="date"]')).toHaveValue('2027-03-10');

  // Cancel keeps everything.
  await page.locator('#reset-answers').click();
  await expect(page.locator('dialog.sheet')).toBeVisible();
  await page.getByRole('button', { name: 'Avbryt' }).click();
  await expect(page.locator('dialog.sheet')).toHaveCount(0);
  await expect(page.locator('form.step input[type="date"]')).toHaveValue('2027-03-10');

  await page.locator('#reset-answers').click();
  await page.locator('#reset-confirm').click();
  await expect(page.locator('form.step')).toHaveAttribute('data-step', 'country');
  await expect(page.locator('#toast')).toHaveText('Svarene er slettet.');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('vugge.state.v1')));
  expect(saved.answers.date).toBe('');
  expect(saved.answers.p0.employee).toBe(null);
  expect(saved.done).toBe(false);
  // Without answers there are no plans to show.
  await page.goto('/#/plans');
  await ready(page, 'plans');
  await expect(page.getByRole('link', { name: 'Til spørsmålene' })).toBeVisible();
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
  await page.goto('/#/plans');
  await page.reload();
  await ready(page, 'plans');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const stored = await page.evaluate(() => ({ old: localStorage.getItem('fibr0.state.v1'), now: JSON.parse(localStorage.getItem('vugge.state.v1')) }));
  expect(stored.old).toBe(null);
  expect(stored.now.answers.country).toBe('NO');
  expect(stored.now.answers.date).toBe('2027-03-10');
  // The country question was added in front, so the question the person was on moves one on.
  expect(stored.now.step).toBe(3);
  await expect(page.locator('.plan-card').first()).toBeVisible();
});

test('partial leave in decimals and unpaid leave during the leave change the plans, last, and can be reset', async ({ page }) => {
  await answerQuestions(page);
  const card = page.locator('#customize');
  const mother = card.locator('[data-parent="mother"]');
  const partner = card.locator('[data-parent="partner"]');
  await expect(page.locator('#custom-comparison')).toHaveCount(0);

  await partner.getByText('Velg andel').click();
  await page.locator('#custom-p1-percent').fill('37,5');
  await expect(partner.getByText(/1,88 dager permisjon og 3,13 dager jobb/)).toBeVisible();
  await expect(partner.getByText(/Kan ikke kombineres med delvis permisjon/)).toBeVisible();
  await mother.getByText('Underveis').click();
  await page.locator('#custom-p0-weeks').fill('4.4');
  await page.locator('#custom-p0-after').fill('3');
  await page.locator('#custom-p0-after').blur();
  await expect(page.locator('#custom-p0-after')).toHaveValue('6'); // the first six weeks cannot be paused
  await page.locator('#custom-p0-after').fill('10');
  await card.getByRole('button', { name: 'Oppdater planene' }).click();

  const table = page.locator('#custom-comparison');
  await expect(table).toBeVisible();
  await expect(page.locator('#customize-status')).toBeFocused();
  await expect(table.locator('tbody tr')).toHaveCount(7);
  await noMissingText(page);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth)).toBe(true);
  // main clips what sticks out, so the page never scrolls: look at the parts of the card themselves.
  expect(await card.evaluate((el) => {
    const right = el.getBoundingClientRect().right;
    return [...el.querySelectorAll('*')].filter((x) => !x.closest('.visually-hidden') && x.getBoundingClientRect().right > right).map((x) => x.className || x.tagName);
  })).toEqual([]);
  const { violations } = await new AxeBuilder({ page }).include('#customize').analyze();
  expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)).toEqual([]);

  await page.reload();
  await ready(page, 'plans');
  await expect(page.locator('#custom-p1-percent')).toHaveValue('37,5');
  await expect(table).toBeVisible();
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  await expect(page.locator('.explain-line', { hasText: '37,5 % foreldrepenger og jobber 62,5 %' }).first()).toBeVisible();
  await expect(page.locator('.explain-line', { hasText: 'Foreldrepengene settes på pause' })).toHaveCount(1);
  await noMissingText(page);

  await page.goto('/#/plans');
  await ready(page, 'plans');
  await card.getByRole('button', { name: 'Tilbake til automatisk' }).click();
  await expect(page.locator('#customize-status')).toHaveText('Planene er helt automatiske.');
  await expect(table).toHaveCount(0);
});

test('choices no plan can meet are explained, and can be changed on the spot', async ({ page }) => {
  await answerQuestions(page);
  await page.locator('#customize [data-parent="partner"]').getByText('Velg andel').click();
  await page.locator('#custom-p1-percent').fill('2');
  await page.keyboard.press('Enter');
  await expect(page.locator('#customize-status')).toContainText('Ingen plan passer med disse valgene');
  await page.locator('#custom-p1-percent').fill('80');
  await page.keyboard.press('Enter');
  await expect(page.locator('#custom-comparison')).toBeVisible();
});

test('the leave is used before barnehage starts unless another date is chosen', async ({ page }) => {
  // Due 20 August 2027: the child has a right to a place from 1 August 2028, and little else fits.
  await answerQuestions(page, { date: '2027-08-20' });
  await expect(page.locator('#use-by-shown')).toHaveText(/før 1\.\saug\.\s2028/);
  const lastDays = await page.locator('.plan-card [data-last] strong').allInnerTexts();
  expect(lastDays.length).toBeGreaterThan(0);
  for (const day of lastDays) expect(day).toMatch(/2028$/);

  // A date no plan can meet: the app says which date works and offers it.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('vugge.state.v1'));
    Object.assign(saved.answers, { useBy: 'date', useByDate: '2027-12-01' });
    localStorage.setItem('vugge.state.v1', JSON.stringify(saved));
  });
  await page.reload();
  await ready(page, 'plans');
  await expect(page.locator('#use-by-too-early')).toHaveText(/Ingen plan rekker å bruke all permisjonen før 1\.\sdes\.\s2027/);
  await page.locator('#use-earliest').click();
  await expect(page.locator('.plan-card').first()).toBeVisible();
  await expect(page.locator('#use-by-too-early')).toHaveCount(0);

  // With no limit of one's own, longer plans come back.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('vugge.state.v1'));
    Object.assign(saved.answers, { useBy: 'limit', useByDate: '' });
    localStorage.setItem('vugge.state.v1', JSON.stringify(saved));
  });
  await page.reload();
  await ready(page, 'plans');
  await expect(page.locator('#use-by-shown')).toHaveCount(0);
  await expect(page.locator('#period-explained')).toHaveText(/da den lengste planen er slutt/);
  await noMissingText(page);
});

test('the use-by question offers barnehage start, a date or no limit, with barnehage start chosen', async ({ page }) => {
  await page.goto('/#/start');
  for (let i = 0; i < 40; i += 1) {
    const form = page.locator('form.step');
    if ((await form.getAttribute('data-step')) === 'useBy') break;
    for (const input of await form.locator('input[type="date"]').all()) if (!(await input.inputValue())) await input.fill('2027-03-10');
    for (const input of await form.locator('input[inputmode="numeric"][type="text"]').all()) if (!(await input.inputValue())) await input.fill('600000');
    await form.locator('button.primary').click();
  }
  const form = page.locator('form.step[data-step="useBy"]');
  await expect(form.locator('h1')).toHaveText('Når skal all permisjonen være brukt?');
  await expect(form.locator('label.choice')).toHaveCount(3);
  await expect(form.locator('input[type="radio"]:checked + *, label.choice:has(input:checked)').first()).toContainText('Før barnehagestart');
  // A date of one's own must be given before going on.
  await form.locator('label.choice').nth(1).click();
  await expect(page.locator('form.step button.primary')).toBeDisabled();
  await page.locator('form.step input[type="date"]').fill('2028-06-01');
  await expect(page.locator('form.step button.primary')).toBeEnabled();
  await noMissingText(page);
});
