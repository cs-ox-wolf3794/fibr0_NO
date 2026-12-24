import { expect } from '@playwright/test';

// Answers the questions from the first screen to the plans. `choose` maps a step id (optionally
// prefixed with the parent, e.g. 'p1.partTime') to the index of the option to pick.
// `set` maps a step id to the number to enter in its stepper.
export async function answerQuestions(page, { date = '2027-03-10', income = '600000', choose = {}, set = {} } = {}) {
  await page.goto('/#/start');
  await expect(page.locator('form.step')).toBeVisible();
  for (let i = 0; i < 60; i += 1) {
    if (page.url().includes('#/plans')) break;
    const form = page.locator('form.step');
    const step = await form.getAttribute('data-step');
    const parent = await form.getAttribute('data-parent');
    const pick = choose[`${parent}.${step}`] ?? choose[step];
    if (pick !== undefined) {
      const option = form.locator('label.choice').nth(pick);
      await option.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
      await option.click();
    }
    const number = set[`${parent}.${step}`] ?? set[step];
    if (number !== undefined) {
      await form.locator('input[type="number"]').fill(String(number));
      await form.locator('input[type="number"]').blur();
    }
    for (const input of await form.locator('input[type="date"]').all()) if (!(await input.inputValue())) await input.fill(date);
    if (step !== 'selfYear') {
      for (const input of await form.locator('input[inputmode="numeric"][type="text"]').all()) if (!(await input.inputValue())) await input.fill(income);
    }
    const next = form.locator('button.primary');
    await next.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    await next.click();
    if (i === 59) throw new Error('the questions never ended');
  }
  await expect(page.locator('.view[data-view="plans"][data-ready="true"]')).toBeVisible();
}

export async function noMissingText(page) {
  const text = await page.locator('body').innerText();
  expect(text).not.toContain('[missing:');
  const attributes = await page.evaluate(() => [...document.querySelectorAll('[aria-label], [title]')].map((el) => `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`).join('\n'));
  expect(attributes).not.toContain('[missing:');
}

export const ready = (page, view) => expect(page.locator(`.view[data-view="${view}"][data-ready="true"]`)).toBeVisible();
