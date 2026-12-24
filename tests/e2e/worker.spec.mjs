import { test, expect } from '@playwright/test';

// The optimizer runs in a module worker under the page's Content Security Policy and loads
// only this site's own rule files.
const run = (page, household) => page.evaluate((h) => new Promise((resolve, reject) => {
  const worker = new Worker('/js/app/optimizer.worker.js', { type: 'module' });
  worker.addEventListener('message', (e) => { worker.terminate(); resolve(e.data); });
  worker.addEventListener('error', (e) => reject(new Error(e.message || 'worker failed to start')));
  worker.postMessage({ id: 7, household: h });
}), household);

const household = {
  event: { type: 'birth', dueDate: '2027-03-10', children: 1 },
  householdType: 'twoParents',
  parents: [
    { role: 'mother', monthsWithIncomeLast10: 10, income: { employee: 600000 } },
    { role: 'father', monthsWithIncomeLast10: 10, income: { employee: 650000 } },
  ],
};

test('the optimizer worker returns labelled plans and stays same-origin', async ({ page, baseURL }) => {
  const foreign = [];
  page.on('request', (req) => {
    if (!req.url().startsWith(baseURL) && !req.url().startsWith('data:')) foreign.push(req.url());
  });
  await page.goto('/');
  const reply = await run(page, household);
  expect(reply.id).toBe(7);
  expect(reply.ok).toBe(true);
  expect(reply.result.picks.map((p) => p.label)).toEqual(['mostPay', 'morePay', 'bestBalance', 'moreTime', 'mostTime', 'mostTogether']);
  expect(foreign).toEqual([]);
});

test('the optimizer worker rejects a household with fields it does not know', async ({ page }) => {
  await page.goto('/');
  const reply = await run(page, { ...household, nationalId: 'x' });
  expect(reply.ok).toBe(false);
  expect(reply.error.code).toBe('invalidHousehold');
});
