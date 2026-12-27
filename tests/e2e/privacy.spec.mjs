// The privacy promise, tested: a whole session in a real browser may only ever request the site's
// own files. Every request of the page, the optimizer worker and the service worker is recorded,
// and the test fails on anything that could carry what the user typed off the device.
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { answerQuestions, noMissingText, ready, slider, changePlan } from './helpers.mjs';

const precache = async () => {
  const text = await readFile(new URL('../../js/generated/precache.js', import.meta.url), 'utf8');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
};

// Records every request in the browser context. `phase` is 'load' while a page loads and
// 'use' once it has finished; after that, only modules from the list may still be loaded.
async function watch(context, page, baseURL) {
  const { files } = await precache();
  const origin = new URL(baseURL).origin;
  const allowed = new Set(['/', ...files.map((f) => `/${f}`)]);
  const log = { phase: 'load', requests: [], violations: [] };
  context.on('request', (request) => {
    log.requests.push({
      phase: log.phase, url: request.url(), method: request.method(), body: request.postDataBuffer(),
      type: request.resourceType(), fromServiceWorker: !!request.serviceWorker(),
    });
  });
  await context.exposeBinding('reportViolation', (_, v) => { log.violations.push(v); });
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      window.reportViolation(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`);
    });
  });
  log.problems = () => log.requests.flatMap((r) => {
    const out = [];
    if (/^(data|blob):/.test(r.url)) return out;
    const url = new URL(r.url);
    const what = `${r.method} ${r.url} (${r.type}, ${r.phase}${r.fromServiceWorker ? ', service worker' : ''})`;
    if (url.origin !== origin) out.push(`other origin: ${what}`);
    if (r.method !== 'GET') out.push(`not GET: ${what}`);
    if (url.search !== '') out.push(`query string: ${what}`);
    if (r.body && r.body.length > 0) out.push(`request body: ${what}`);
    if (!allowed.has(url.pathname)) out.push(`not a site file: ${what}`);
    if (r.phase === 'use' && r.type !== 'script') out.push(`after load, not a module: ${what}`);
    return out;
  });
  // Waits until the page has finished loading: the app is ready, the offline copy is complete
  // and the network is quiet.
  log.loaded = async () => {
    await expect(page.locator('html')).toHaveAttribute('data-ready', 'true');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.waitForLoadState('networkidle');
    log.phase = 'use';
  };
  log.load = async (action) => {
    log.phase = 'load';
    await action();
    await log.loaded();
  };
  return log;
}

test('a whole session sends nothing off the device and works offline', async ({ page, context, baseURL }) => {
  test.setTimeout(120_000);
  const log = await watch(context, page, baseURL);

  await log.load(() => page.goto('/#/planner'));
  await answerQuestions(page);
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  // A period's sheet, and a change to the plan with the keyboard.
  await page.locator('button.tl-seg').last().evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await page.locator('button.tl-seg').last().click();
  await expect(page.locator('#period-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.tl-handle[data-edge="to"]').last().focus();
  await page.keyboard.press('ArrowLeft');
  await page.locator('.chart-plot').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');

  await page.goto('/#/rules');
  await ready(page, 'rules');
  await page.locator('#rules-search').fill('grunnbeløp');
  await page.locator('#rules-search').press('Enter');

  await page.locator('#privacy-link').click();
  await ready(page, 'privacy');
  await expect(page.locator('#privacy-policy')).toContainText("connect-src 'none'");
  await expect(page.locator('#privacy-keys')).toContainText('vugge.');
  await expect(page.locator('#privacy-files .notice')).not.toHaveClass(/critical/);

  for (const lang of ['en', 'fi', 'sv', 'nb']) {
    await page.locator(`input[name="language"][value="${lang}"]`).check({ force: true });
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await ready(page, 'privacy');
    await noMissingText(page);
  }
  await page.locator('#theme-toggle').click();
  await page.locator('#theme-toggle').click();

  await log.load(() => page.reload());
  await ready(page, 'privacy');
  await page.goto('/#/planner');
  await ready(page, 'planner');

  // Airplane mode: the app comes back from the offline copy, with the answers.
  await context.setOffline(true);
  await log.load(() => page.reload());
  await ready(page, 'planner');
  await expect(page.locator('#top-plan')).toBeVisible();
  await context.setOffline(false);

  expect(log.problems()).toEqual([]);
  expect(log.violations).toEqual([]);
  const paths = log.requests.map((r) => new URL(r.url).pathname);
  expect(paths).toContain('/js/app/optimizer.worker.js');
  expect(paths).toContain('/js/generated/rules-no.js');
  expect(log.requests.some((r) => r.fromServiceWorker)).toBe(true);

  expect(await context.cookies()).toEqual([]);
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.length).toBeGreaterThan(0);
  expect(keys.filter((k) => !k.startsWith('vugge.'))).toEqual([]);
  expect(await page.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
});

test('a page that is already open makes no request while it is used', async ({ page, context, baseURL }) => {
  test.setTimeout(90_000);
  const log = await watch(context, page, baseURL);
  await answerQuestions(page);
  await log.load(() => page.goto('/#/planner'));
  await log.load(() => page.reload());
  const before = log.requests.length;
  await page.locator('#top-plan a.btn').click();
  await ready(page, 'plan');
  // A period's sheet, and a change to the plan with the keyboard.
  await page.locator('button.tl-seg').last().evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await page.locator('button.tl-seg').last().click();
  await expect(page.locator('#period-sheet')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.tl-handle[data-edge="to"]').last().focus();
  await page.keyboard.press('ArrowLeft');
  await page.locator('.chart-plot').focus();
  await page.keyboard.press('ArrowRight');
  await page.goto('/#/planner');
  await ready(page, 'planner');
  await page.goto('/#/planner');
  await ready(page, 'planner');
  const after = log.requests.slice(before).filter((r) => !/^(data|blob):/.test(r.url));
  expect(after.filter((r) => r.type !== 'script').map((r) => r.url)).toEqual([]);
  expect(log.problems()).toEqual([]);
  expect(log.violations).toEqual([]);
});

test('saving, sharing, downloading and opening a plan make no request', async ({ page, context, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const log = await watch(context, page, baseURL);
  await answerQuestions(page);
  await log.load(() => page.goto('/#/planner'));
  await log.load(() => page.reload());
  const before = log.requests.length;
  const closeSheet = async (left = 0) => {
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(left);
  };

  await page.locator('#save-scenario').click();
  await expect(page.locator('#toast')).not.toBeEmpty();
  // Another point on the slider is another plan to save from the file below.
  await (await slider(page)).focus();
  await page.keyboard.press('Home');
  await page.locator('#save-share-link').click();
  await expect(page.locator('#share-sheet')).toBeVisible();
  const link = await page.locator('#share-link').textContent();
  await page.locator('#share-qr').click();
  await expect(page.locator('#qr-sheet svg.qr')).toBeVisible();
  await Promise.all([page.waitForEvent('download'), page.locator('#qr-download').click()]);
  await closeSheet(1);
  await closeSheet();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save-download').click()]);
  const file = testInfo.outputPath('plan.json');
  await download.saveAs(file);
  await page.locator('#save-share input.scenario-file').setInputFiles(file);
  await expect(page.locator('#incoming-sheet[data-ready="true"]')).toBeVisible();
  await page.locator('#incoming-save').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);

  // The link only changes the fragment, so following it loads nothing.
  await page.goto(link);
  await expect(page.locator('#incoming-sheet[data-ready="true"]')).toBeVisible();
  await page.locator('#incoming-open').click();
  await page.locator('#replace-confirm').click();
  await ready(page, 'plan');
  await page.goto('/#/mine');
  await ready(page, 'scenarios');
  await expect(page.locator('#scenario-list .scenario-item')).toHaveCount(2);
  for (const item of await page.locator('#scenario-list .scenario-item [data-action="compare"]').all()) await item.click();
  await page.locator('#scenario-compare-button').click();
  await expect(page.locator('#scenario-compare-table')).toBeVisible();

  const after = log.requests.slice(before).filter((r) => !/^(data|blob):/.test(r.url));
  expect(after.filter((r) => r.type !== 'script').map((r) => r.url)).toEqual([]);
  expect(log.problems()).toEqual([]);
  expect(log.violations).toEqual([]);
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys).toContain('vugge.scenarios.v1');
  expect(keys.filter((k) => !k.startsWith('vugge.'))).toEqual([]);
});

test('delete everything removes the answers, the service worker and its copies', async ({ page }) => {
  await answerQuestions(page);
  await page.goto('/#/privacy');
  await ready(page, 'privacy');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await ready(page, 'privacy');
  await expect(page.locator('#privacy-cache')).toContainText(/\d/);
  await page.locator('#delete-everything').click();
  await Promise.all([page.waitForEvent('load'), page.locator('#delete-confirm').click()]);
  await expect(page).toHaveURL(/#\/planner$/);
  await ready(page, 'planner');
  // Back at the example: nothing of the answers is left.
  await expect(page.locator('#example-note')).toBeVisible();
  const left = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('vugge.')).map(([, v]) => JSON.parse(v)));
  for (const state of left) {
    expect(state.answers?.date ?? '').toBe('');
    expect(state.answers?.p0?.employee ?? null).toBe(null);
  }
});

test('the privacy view has no serious accessibility problems', async ({ page }) => {
  test.setTimeout(90_000);
  for (const theme of ['dark', 'light']) {
    await page.goto('/#/privacy');
    await ready(page, 'privacy');
    if (theme === 'light') {
      await page.locator('#theme-toggle').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      // Load the page again in the light theme, so no colour is caught mid-transition.
      await page.reload();
      await ready(page, 'privacy');
    }
    for (const details of await page.locator('#privacy-files details, #privacy-stored details').all()) await details.locator('summary').click();
    const results = await new AxeBuilder({ page }).analyze();
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${theme}: ${v.id} (${v.nodes.length}) ${v.nodes[0].target.join(' ')}`);
    expect(bad).toEqual([]);
  }
});
