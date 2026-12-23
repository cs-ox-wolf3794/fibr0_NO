// Not a test: saves screenshots of the main views for a visual check.
// Usage: node tests/e2e/screens.mjs <output directory>   (needs `npm run serve` on port 4173)
import { chromium } from '@playwright/test';
import { answerQuestions, ready } from './helpers.mjs';

const out = process.argv[2] ?? 'test-results/screens';
const browser = await chromium.launch();
for (const [name, viewport] of [['mobile', { width: 360, height: 740 }], ['desktop', { width: 1440, height: 900 }]]) {
  for (const theme of ['dark', 'light']) {
    const page = await browser.newPage({ viewport, baseURL: 'http://localhost:4173' });
    await page.goto('/#/start');
    await ready(page, 'start');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/${name}-${theme}-1-question.png` });
    await answerQuestions(page, { choose: { 'p1.partTime': 3 } });
    if (theme === 'light') await page.locator('#theme-toggle').click();
    await ready(page, 'plans');
    await page.screenshot({ path: `${out}/${name}-${theme}-2-plans.png`, fullPage: true });
    await page.locator('#top-plan a.btn').click();
    await ready(page, 'plan');
    await page.locator('button[data-handle="adjust"]').click();
    await page.locator('.chart-plot').focus();
    await page.keyboard.press('ArrowRight');
    await page.screenshot({ path: `${out}/${name}-${theme}-3-plan.png`, fullPage: true });
    await page.goto('/#/rules');
    await ready(page, 'rules');
    await page.screenshot({ path: `${out}/${name}-${theme}-4-rules.png` });
    await page.goto('/#/privacy');
    await ready(page, 'privacy');
    await page.screenshot({ path: `${out}/${name}-${theme}-5-privacy.png`, fullPage: true });
    await page.close();
  }
}
await browser.close();
