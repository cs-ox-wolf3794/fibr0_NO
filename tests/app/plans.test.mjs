// Own plans: the limit of five, replacing, the plans an earlier version kept with the answers, and
// a plan made for other answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ownPlans, MAX_OWN, planOf, keyOf, isOwn } from '../../js/app/plans.js';
import { scenarioStore, SCENARIOS_KEY } from '../../js/app/storage.js';
import { checkScenario, toScenario, VERSION } from '../../js/app/scenario.js';
import { answersKey } from '../../js/app/model.js';

const fixture = JSON.parse(await readFile(new URL('../fixtures/scenarios/valid/born-with-edits.json', import.meta.url), 'utf8'));
// The answers as the app holds them: with every question of today answered.
const answers = toScenario({ answers: fixture.answers, weight: 50, index: 7 }).answers;
const plan = fixture.edits['7'];
const variant = (n) => ({ ...plan, segments: plan.segments.slice(0, plan.segments.length - n) });

function memory() {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
}

test('an own plan is a version 2 scenario in the saved list, named by its number', () => {
  const storage = memory();
  const own = ownPlans(storage);
  const made = own.create({ answers, weight: 40, index: 7, plan });
  assert.equal(made.ok, true);
  const { scenario } = made.item;
  assert.equal(scenario.version, VERSION);
  assert.equal(VERSION, 2);
  assert.deepEqual(scenario.own, { number: 1 });
  assert.deepEqual(scenario.plan, { weight: 40, index: 7 });
  assert.equal(checkScenario(scenario).ok, true);
  assert.deepEqual(planOf(made.item), plan);
  assert.equal(keyOf(made.item), answersKey(answers));
  assert.equal(isOwn(made.item), true);
  // It is in the one list, beside a plan saved as it was suggested (which is not an own plan).
  const store = scenarioStore(storage);
  store.add(fixture);
  assert.equal(store.list().length, 2);
  assert.equal(own.list().length, 1);
  assert.equal(own.get(made.item.id).id, made.item.id);
  // The same plan for the same answers is not kept twice.
  assert.equal(own.create({ answers, weight: 40, index: 7, plan }).item.id, made.item.id);
  assert.equal(own.list().length, 1);
  // Changing it keeps its number.
  const changed = own.update(made.item.id, { plan: variant(1) });
  assert.equal(changed.ok, true);
  assert.deepEqual(planOf(own.get(made.item.id)), variant(1));
  assert.equal(own.get(made.item.id).scenario.own.number, 1);
  assert.equal(own.update('nope', { plan }).ok, false);
});

test('five own plans is the most: the sixth takes the place of the one pointed at', () => {
  const own = ownPlans(memory());
  const items = [];
  // The same changed plan from five different suggested plans is five own plans.
  for (let n = 0; n < MAX_OWN; n += 1) {
    const made = own.create({ answers, weight: 50, index: n, plan }, null, new Date(Date.UTC(2027, 0, 1 + n)));
    assert.equal(made.ok, true);
    items.push(made.item);
  }
  assert.deepEqual(own.list().map((item) => item.scenario.own.number), [1, 2, 3, 4, 5]);
  const sixth = { answers, weight: 50, index: 9, plan };
  assert.deepEqual(own.create(sixth), { ok: false, reason: 'limit' });
  assert.deepEqual(own.create(sixth, 'not-an-id'), { ok: false, reason: 'limit' });
  const replaced = own.create(sixth, items[2].id);
  assert.equal(replaced.ok, true);
  assert.equal(replaced.item.scenario.own.number, 3);
  assert.equal(replaced.item.scenario.plan.index, 9);
  assert.equal(own.list().length, MAX_OWN);
  // A number that is free again is used first.
  own.remove(items[1].id);
  assert.equal(own.create({ answers, weight: 50, index: 11, plan }).item.scenario.own.number, 2);
});

test('plans an earlier version kept with the answers become own plans once, for the same answers only', () => {
  const storage = memory();
  const own = ownPlans(storage);
  const state = { answers, weight: 30, kindergarten: null };
  const edits = { key: answersKey(answers), plans: { 12: variant(1), 7: plan } };
  const made = own.migrate(edits, state);
  assert.deepEqual(made.map((item) => [item.scenario.own.number, item.scenario.plan.index]), [[1, 7], [2, 12]]);
  assert.equal(made[0].scenario.plan.weight, 30);
  // Doing it again makes no copies.
  assert.equal(own.migrate(edits, state).length, 2);
  assert.equal(own.list().length, 2);
  // Edits that belong to other answers, or none, are left alone.
  const other = ownPlans(memory());
  assert.deepEqual(other.migrate({ key: 'another calculation', plans: { 7: plan } }, state), []);
  assert.deepEqual(other.migrate({ key: null, plans: {} }, state), []);
  assert.deepEqual(other.migrate(null, state), []);
  assert.equal(other.list().length, 0);
});

test('a plan made for other answers is kept, and can be fitted to new ones', () => {
  const own = ownPlans(memory());
  const { item } = own.create({ answers, weight: 50, index: 7, plan });
  const next = JSON.parse(JSON.stringify(answers));
  next.p0.employee = (next.p0.employee ?? 500000) + 10000;
  assert.notEqual(keyOf(item), answersKey(next));
  assert.equal(own.get(item.id).id, item.id);
  const fitted = own.update(item.id, { answers: next, index: 3, plan: variant(1) });
  assert.equal(fitted.ok, true);
  assert.equal(keyOf(fitted.item), answersKey(next));
  assert.deepEqual(fitted.item.scenario.plan, { weight: 50, index: 3 });
  assert.deepEqual(planOf(fitted.item), variant(1));
  assert.equal(fitted.item.scenario.own.number, 1);
});

test('a broken own-plan entry is not listed', () => {
  const storage = memory();
  const own = ownPlans(storage);
  own.create({ answers, weight: 50, index: 7, plan });
  const saved = JSON.parse(storage.getItem(SCENARIOS_KEY));
  saved.items[0].scenario.own.number = 9;
  storage.setItem(SCENARIOS_KEY, JSON.stringify(saved));
  assert.deepEqual(own.list(), []);
});
