// Saving, comparing, exporting, importing and sharing plans: everything stays on the device, and a
// plan that goes out as a file, a link or a QR code comes back with exactly the same figures.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import jsQR from 'jsqr';
import { answerQuestions, noMissingText, ready } from './helpers.mjs';
import { readPng } from './png.mjs';

const STATE = 'vugge.state.v1';

// The figures of the plan shown, as text: the main figures, the timeline and the dated income.
const planFigures = async (page) => {
  await ready(page, 'plan');
  return {
    figures: await page.locator('#figures').innerText(),
    timeline: await page.locator('.timeline .tl-seg').evaluateAll((segments) => segments.map((segment) => segment.getAttribute('aria-label'))),
    dated: await page.locator('#dated-income').innerText(),
    kindergarten: await page.locator('#kindergarten-date').inputValue(),
    until: await page.locator('#until-kindergarten').innerText(),
  };
};

const toPlan = async (page) => {
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
};

// Starts again with new answers, keeping the saved plans.
async function freshAnswers(page, options) {
  await page.evaluate((key) => localStorage.removeItem(key), STATE);
  await page.goto('/#/planner');
  await page.reload();
  await answerQuestions(page, options);
}

// Waits for the sheet to finish sliding in, so no colour is caught mid-animation.
const settled = (page) => page.evaluate(() => Promise.all(document.getAnimations()
  .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
  .map((a) => a.finished.catch(() => null))).then(() => undefined));

async function noSeriousProblems(page, label) {
  await settled(page);
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${label}: ${v.id} (${v.nodes.length}) ${v.nodes[0].target.join(' ')}`);
  expect(bad).toEqual([]);
}

async function closeSheet(page) {
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.sheet')).toHaveCount(0);
}

test('two plans with different answers are saved and compared side by side', async ({ page }) => {
  test.setTimeout(120_000);
  await answerQuestions(page, { income: '600000' });
  await page.locator('#save-scenario').click();
  await expect(page.locator('#toast')).toContainText('A');
  await freshAnswers(page, { income: '420000', choose: { 'p1.partTime': 3 } });
  await toPlan(page);
  await page.locator('#save-scenario').click();
  await expect(page.locator('#toast')).toContainText('B');
  // Saving the same plan again does not make a copy.
  await page.locator('#save-scenario').click();
  await expect(page.locator('#toast')).toContainText('B');

  await page.locator('#save-share a[href="#/mine"]').click();
  await ready(page, 'scenarios');
  const items = page.locator('#scenario-list .scenario-item');
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toHaveAttribute('data-letter', 'A');
  await expect(items.nth(1)).toHaveAttribute('data-letter', 'B');
  await expect(page.locator('#scenario-compare-button')).toBeDisabled();
  await items.nth(0).locator('[data-action="compare"]').click();
  await items.nth(1).locator('[data-action="compare"]').click();
  await expect(items.nth(1).locator('[data-action="compare"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#scenario-compare-button').click();

  const table = page.locator('#scenario-compare-table');
  await expect(table).toBeVisible();
  await expect(table.locator('thead th')).toHaveCount(3);
  const row = async (n) => table.locator('tbody tr').nth(n).locator('td').allInnerTexts();
  for (const cell of await row(0)) expect(cell).toMatch(/^\d+ %$/);
  for (const cell of await row(1)) expect(cell).toMatch(/\d+ uke/);
  // Share of normal pay, weeks at home, weeks at the same time, last day of leave, coverage.
  await expect(table.locator('tbody tr')).toHaveCount(5);
  await expect(page.locator('#scenario-compare .compare-timeline .timeline')).toHaveCount(2);
  await noMissingText(page);
  await noSeriousProblems(page, 'compare');

  for (const theme of ['light']) {
    await page.locator('#theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.reload();
    await ready(page, 'scenarios');
    await noSeriousProblems(page, `scenarios ${theme}`);
  }

  // Delete one, then all.
  await page.locator('#scenario-list .scenario-item[data-letter="A"] [data-action="delete"]').click();
  await expect(page.locator('#scenario-list .scenario-item')).toHaveCount(1);
  await page.locator('#scenarios-delete-all').click();
  await noSeriousProblems(page, 'delete all sheet');
  await page.locator('#scenarios-delete-confirm').click();
  await expect(page.locator('#scenarios-empty')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('vugge.scenarios.v1'))).toBeNull();
});

test('a downloaded file opens again with identical figures', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await answerQuestions(page, { income: '555000' });
  await toPlan(page);
  await page.locator('#kindergarten-date').fill('2028-09-01');
  await page.locator('#kindergarten-date').blur();
  // Zoomed in, a grip moves a period by days and not by weeks.
  await page.locator('#timeline-zoom').click();
  const handles = page.locator('.tl-handle[data-handle$="-to"]');
  const last = handles.last();
  await last.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  const box = await last.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 30, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText('Justert av deg')).toBeVisible();
  const before = await planFigures(page);

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save-download').click()]);
  expect(download.suggestedFilename()).toMatch(/^vugge-plan-\d{4}-\d{2}-\d{2}\.json$/);
  const file = testInfo.outputPath('plan.json');
  await download.saveAs(file);
  const scenario = JSON.parse(await readFile(file, 'utf8'));
  expect(scenario.format).toBe('vugge-scenario');
  expect(scenario.answers.p0.employee).toBe(555000);
  expect(Object.keys(scenario.edits).length).toBeGreaterThan(0);

  await freshAnswers(page, { income: '300000' });
  await toPlan(page);
  expect((await planFigures(page)).figures).not.toEqual(before.figures);

  await page.locator('#save-share input.scenario-file').setInputFiles(file);
  await expect(page.locator('#incoming-sheet[data-ready="true"]')).toBeVisible();
  await expect(page.locator('#incoming-sheet')).toHaveAttribute('data-source', 'file');
  await noSeriousProblems(page, 'incoming file');
  await page.locator('#incoming-open').click();
  // There are answers already, so it asks first.
  await expect(page.locator('#replace-sheet')).toBeVisible();
  await noSeriousProblems(page, 'replace sheet');
  await page.locator('#replace-confirm').click();
  await expect(page).toHaveURL(/#\/plan\/\d+$/);
  expect(await planFigures(page)).toEqual(before);

  // A file that is not a plan is refused and nothing changes.
  const bad = testInfo.outputPath('bad.json');
  await import('node:fs/promises').then((fs) => fs.writeFile(bad, JSON.stringify({ ...scenario, name: 'extra' })));
  await page.locator('#save-share input.scenario-file').setInputFiles(bad);
  await expect(page.locator('#incoming-problem')).toBeVisible();
  await closeSheet(page);
  expect(await planFigures(page)).toEqual(before);
});

test('unavailable country plans are preserved but cannot be opened or imported', async ({ page }) => {
  const scenario = JSON.parse(await readFile(new URL('../fixtures/scenarios/valid/two-parents.json', import.meta.url), 'utf8'));
  scenario.country = scenario.answers.country = 'FI';
  const item = { id: 'A-1', letter: 'A', savedAt: '2026-12-24T12:00:00.000Z', scenario, summary: null };
  await page.addInitScript((saved) => localStorage.setItem('vugge.scenarios.v1', JSON.stringify(saved)), { version: 1, items: [item] });
  await page.goto('/#/scenarios');
  await ready(page, 'scenarios');
  const row = page.locator('#scenario-list .scenario-item');
  await expect(row.locator('[data-action="open"]')).toBeDisabled();
  await expect(row.locator('[data-action="compare"]')).toBeDisabled();
  await expect(row.locator('[data-action="download"]')).toBeEnabled();
  await page.locator('#scenarios-open-file').locator('..').locator('input.scenario-file').setInputFiles({
    name: 'finland.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(scenario)),
  });
  await expect(page.locator('#incoming-problem')).toContainText('dekker ennå');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vugge.scenarios.v1')).items[0].scenario.country)).toBe('FI');
});

test('sharing falls back to a file when compression is unavailable', async ({ page }) => {
  await page.addInitScript(() => { window.CompressionStream = undefined; });
  await answerQuestions(page);
  await page.locator('#save-share-link').click();
  await expect(page.locator('#share-sheet')).toContainText('kan ikke lage en delingslenke');
  await expect(page.locator('#share-file')).toBeVisible();
});

test('a share link opened in another browser shows the same plan, and its QR code reads as the link', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await answerQuestions(page, { income: '710000' });
  await toPlan(page);
  await page.locator('#kindergarten-date').fill('2028-09-01');
  await page.locator('#kindergarten-date').blur();
  const before = await planFigures(page);

  await page.locator('#save-share-link').click();
  await expect(page.locator('#share-sheet')).toBeVisible();
  const link = await page.locator('#share-link').textContent();
  expect(link).toMatch(/^http:\/\/localhost:4173\/#\/s\/[A-Za-z0-9_-]+$/);
  expect(link.length).toBeLessThan(8000);
  await noSeriousProblems(page, 'share sheet');

  await page.locator('#share-qr').click();
  const qr = page.locator('#qr-sheet svg.qr');
  await expect(qr).toBeVisible();
  await noSeriousProblems(page, 'qr sheet');
  await settled(page);
  // On screen a long link gets 3 to 4 CSS pixels per module, and phones draw that with 2–3 device
  // pixels per CSS pixel. This test browser draws one, and the reader needs whole pixels per
  // module, so for the reading the code is drawn at exactly 4 pixels per module in a window
  // wide enough for it.
  const modules = Number(await qr.getAttribute('data-modules'));
  const viewport = page.viewportSize();
  const widened = viewport.width < modules * 4 + 80;
  if (widened) await page.setViewportSize({ width: modules * 4 + 80, height: viewport.height });
  await qr.evaluate((el, px) => { el.style.setProperty('width', `${px}px`); el.style.setProperty('max-width', 'none'); }, modules * 4);
  await settled(page);
  const png = await qr.screenshot({ animations: 'disabled' });
  await qr.evaluate((el) => { el.style.removeProperty('width'); el.style.removeProperty('max-width'); });
  if (widened) await page.setViewportSize(viewport);
  await import('node:fs/promises').then((fs) => fs.writeFile(test.info().outputPath('qr.png'), png));
  const image = readPng(png);
  const read = jsQR(image.data, image.width, image.height);
  expect(read?.data).toBe(link);
  const [svgFile] = await Promise.all([page.waitForEvent('download'), page.locator('#qr-download').click()]);
  expect(svgFile.suggestedFilename()).toMatch(/^vugge-qr-\d{4}-\d{2}-\d{2}\.svg$/);

  // Somewhere else: a new browser with nothing saved.
  const other = await browser.newContext({ viewport: page.viewportSize() });
  const page2 = await other.newPage();
  await page2.goto(link);
  await expect(page2.locator('#incoming-sheet[data-ready="true"]')).toBeVisible({ timeout: 20_000 });
  await expect(page2.locator('#incoming-sheet')).toHaveAttribute('data-source', 'link');
  // The plan is taken out of the address at once.
  await expect(page2).toHaveURL(/#\/mine$/);
  await noMissingText(page2);
  await noSeriousProblems(page2, 'incoming link');
  await page2.locator('#incoming-open').click();
  await expect(page2).toHaveURL(/#\/plan\/\d+$/);
  expect(await planFigures(page2)).toEqual(before);

  // Saving a shared plan keeps it in the list, without replacing anything.
  await page2.goto(link);
  await expect(page2.locator('#incoming-sheet[data-ready="true"]')).toBeVisible({ timeout: 20_000 });
  await page2.locator('#incoming-save').click();
  await ready(page2, 'scenarios');
  await expect(page2.locator('#scenario-list .scenario-item')).toHaveCount(1);

  // A damaged link says so.
  await page2.goto(`${link.slice(0, -10)}`);
  await expect(page2.locator('#incoming-problem')).toBeVisible();
  await other.close();
});
