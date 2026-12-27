import { expect } from '@playwright/test';

// Fills in the planner's panel. `choose` maps a question id (optionally prefixed with the parent,
// e.g. 'p1.partTime') to the index of the option to pick. `set` maps a question id to the number
// to enter in its stepper. Dates and incomes that are empty get `date` and `income`.
export async function answerQuestions(page, { date = '2027-03-10', income = '600000', choose = {}, set = {} } = {}) {
  await page.goto('/#/planner');
  await ready(page, 'planner');
  const narrow = page.viewportSize().width < 900;
  if (narrow) await page.locator('#panel-open').click();
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  const openAll = () => panel.evaluate((el) => new Promise((resolve) => {
    for (const group of el.querySelectorAll('details.panel-group')) group.open = true;
    setTimeout(resolve, 0);
  }));
  await openAll();
  const done = new Set();
  for (let round = 0; round < 80; round += 1) {
    // The next question with a choice or a number waiting for it. A choice can add questions,
    // so the list is read again after each one.
    const blocks = await panel.locator('.panel-field').evaluateAll((els) => els.map((el) => ({ step: el.dataset.step, parent: el.dataset.parent })));
    const next = blocks.map((b, index) => ({ ...b, index, key: [`${b.parent}.${b.step}`, b.step].find((k) => k in choose || k in set) }))
      .find((b) => b.key !== undefined && !done.has(`${b.parent}.${b.step}`));
    if (!next) break;
    done.add(`${next.parent}.${next.step}`);
    const block = panel.locator('.panel-field').nth(next.index);
    await block.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    if (next.key in choose) {
      const select = block.locator('select');
      if (await select.count()) await select.selectOption({ index: choose[next.key] });
      else await block.locator('.segmented label').nth(choose[next.key]).click();
      await openAll();
    }
    if (next.key in set) {
      await block.locator('input[type="number"]').fill(String(set[next.key]));
      await block.locator('input[type="number"]').blur();
    }
    if (round === 79) throw new Error('the questions never ended');
  }
  for (const input of await panel.locator('input[type="date"]').all()) if (!(await input.inputValue())) await input.fill(date);
  for (const input of await panel.locator('.panel-field:not([data-step="selfYear"]) input[inputmode="numeric"][type="text"]').all()) if (!(await input.inputValue())) await input.fill(income);
  if (narrow) {
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog.panel-sheet')).toHaveCount(0);
  }
  await ready(page, 'planner');
}

// Opens the parameter panel (a sheet on a narrow screen) with every group open.
// Returns { panel, close }.
export async function openPanel(page) {
  const narrow = page.viewportSize().width < 900;
  if (narrow && !(await page.locator('dialog.panel-sheet').count())) await page.locator('#panel-open').click();
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  await panel.evaluate((el) => new Promise((resolve) => {
    for (const group of el.querySelectorAll('details.panel-group')) group.open = true;
    setTimeout(resolve, 0);
  }));
  const close = async () => {
    if (!narrow) return;
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog.panel-sheet')).toHaveCount(0);
  };
  return { panel, close };
}

export async function noMissingText(page) {
  const text = await page.locator('body').innerText();
  expect(text).not.toContain('[missing:');
  const attributes = await page.evaluate(() => [...document.querySelectorAll('[aria-label], [title]')].map((el) => `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`).join('\n'));
  expect(attributes).not.toContain('[missing:');
}

export const ready = (page, view) => expect(page.locator(`.view[data-view="${view}"][data-ready="true"]`)).toBeVisible();

// The slider over every alternative, behind "Flere alternativer": opened if it is closed.
export async function slider(page) {
  const more = page.locator('#more-options');
  if (!(await more.evaluate((el) => el.open))) await more.locator('summary').click();
  return page.locator('#weight');
}

// Changes the plan on show (splits the last benefit period in two), which makes it an own plan.
export async function changePlan(page) {
  const last = page.locator('.tl-row').last().locator('button.tl-seg.seg-benefit').last();
  await last.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await last.click();
  await page.locator('#period-sheet #period-split').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}
