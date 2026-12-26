// Saved scenarios on the device (js/app/storage.js) and the remembered plan choice and manual
// changes in js/app/store.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { scenarioStore, SCENARIOS_KEY, MAX_SCENARIOS, LETTERS } from '../../js/app/storage.js';

const scenario = JSON.parse(await readFile(new URL('../fixtures/scenarios/valid/two-parents.json', import.meta.url), 'utf8'));
const other = JSON.parse(await readFile(new URL('../fixtures/scenarios/valid/single-adoption.json', import.meta.url), 'utf8'));
const broken = JSON.parse(await readFile(new URL('../fixtures/scenarios/invalid/unknown-answer-field.json', import.meta.url), 'utf8'));

function memory(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}
const day = (n) => new Date(Date.UTC(2026, 0, n, 12));

test('saving gives letters in order, stores under vugge.scenarios.v1 and reads back', () => {
  const storage = memory();
  const store = scenarioStore(storage);
  assert.deepEqual(store.list(), []);
  const a = store.add(scenario, { gross: 1, net: 2 }, day(1));
  const b = store.add(other, null, day(2));
  assert.equal(a.ok && b.ok, true);
  assert.deepEqual(store.list().map((i) => i.letter), ['A', 'B']);
  assert.ok(SCENARIOS_KEY.startsWith('vugge.'));
  const saved = JSON.parse(storage.getItem(SCENARIOS_KEY));
  assert.equal(saved.version, 1);
  assert.deepEqual(saved.items[0].scenario, scenario);
  assert.deepEqual(store.get(a.item.id).summary, { gross: 1, net: 2 });
  assert.equal(store.get(b.item.id).savedAt, day(2).toISOString());
  assert.equal(store.get('nope'), null);
});

test('at most ten; a deleted letter is used again; delete all removes the key', () => {
  const storage = memory();
  const store = scenarioStore(storage);
  for (let i = 0; i < MAX_SCENARIOS; i += 1) assert.equal(store.add(scenario, null, day(i + 1)).ok, true);
  assert.deepEqual(store.list().map((i) => i.letter).join(''), LETTERS);
  assert.deepEqual(store.add(scenario, null, day(20)), { ok: false, reason: 'full' });
  const c = store.list()[2];
  assert.equal(store.remove(c.id), true);
  assert.equal(store.remove(c.id), false);
  const again = store.add(other, null, day(21));
  assert.equal(again.item.letter, 'C');
  assert.deepEqual(store.list().map((i) => i.letter).join(''), LETTERS);
  assert.equal(store.clear(), true);
  assert.equal(storage.map.has(SCENARIOS_KEY), false);
  assert.deepEqual(store.list(), []);
});

test('an invalid scenario is not saved', () => {
  const store = scenarioStore(memory());
  assert.deepEqual(store.add(broken), { ok: false, reason: 'invalid' });
  assert.deepEqual(store.add({}), { ok: false, reason: 'invalid' });
  assert.deepEqual(store.list(), []);
});

test('an unavailable saved country survives other saves but cannot be newly added', () => {
  const finnish = structuredClone(scenario);
  finnish.country = finnish.answers.country = 'FI';
  const item = { id: 'A-1', letter: 'A', savedAt: day(1).toISOString(), scenario: finnish, summary: null };
  const storage = memory({ [SCENARIOS_KEY]: JSON.stringify({ version: 1, items: [item] }) });
  const store = scenarioStore(storage);
  assert.deepEqual(store.list()[0].scenario, finnish);
  assert.deepEqual(store.add(finnish), { ok: false, reason: 'invalid' });
  assert.equal(store.add(scenario, null, day(2)).ok, true);
  assert.deepEqual(JSON.parse(storage.getItem(SCENARIOS_KEY)).items[0].scenario, finnish);
});

test('broken, foreign or newer stored data never breaks the list', () => {
  const read = (value) => scenarioStore(memory({ [SCENARIOS_KEY]: value })).list();
  assert.deepEqual(read('{not json'), []);
  assert.deepEqual(read('null'), []);
  assert.deepEqual(read('[]'), []);
  assert.deepEqual(read(JSON.stringify({ version: 2, items: [] })), []);
  const good = { id: 'A-1', letter: 'A', savedAt: day(1).toISOString(), scenario, summary: null };
  const items = [
    good,
    { ...good, id: 'B-1', letter: 'B', scenario: broken },
    { ...good, id: 'C-1', letter: 'A' },
    { ...good, id: 'A-1', letter: 'D' },
    { ...good, id: 'E 1', letter: 'E' },
    { ...good, id: 'F-1', letter: 'Z' },
    { ...good, id: 'G-1', letter: 'G', savedAt: 'yesterday' },
    { ...good, id: 'H-1', letter: 'H', summary: { gross: 'a lot' } },
    'junk',
  ];
  const list = read(JSON.stringify({ version: 1, items }));
  assert.deepEqual(list.map((i) => i.id), ['A-1', 'H-1']);
  assert.equal(list[1].summary, null);
  // More than ten stored (edited by hand): only the first ten are shown.
  const many = LETTERS.split('').map((letter, i) => ({ ...good, id: `${letter}-${i}`, letter }));
  assert.equal(read(JSON.stringify({ version: 1, items: [...many, { ...good, id: 'K-1', letter: 'A' }] })).length, MAX_SCENARIOS);
});

test('storage that throws gives an empty list and a storage error, not a crash', () => {
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('blocked'); } };
  const store = scenarioStore(blocked);
  assert.deepEqual(store.list(), []);
  const full = scenarioStore({ ...memory(), setItem: () => { throw new Error('QuotaExceededError'); } });
  assert.deepEqual(full.add(scenario), { ok: false, reason: 'storage' });
  assert.equal(store.clear(), false);
});

// store.js reads localStorage when it is first imported, so each case imports a fresh copy.
async function loadStore(saved) {
  globalThis.localStorage = memory(saved === undefined ? {} : { 'vugge.state.v1': JSON.stringify(saved) });
  return import(`../../js/app/store.js?case=${Math.random()}`);
}

test('the chosen plan and manual changes are remembered, and bad values are reset', async () => {
  try {
    const plans = { 3: { rate: 'full', segments: [] } };
    let { state, save, reset } = await loadStore({ answers: {}, weight: 30, planIndex: 3, edits: { key: 'k', plans } });
    assert.equal(state.weight, 30);
    assert.equal(state.planIndex, 3);
    assert.deepEqual(state.edits, { key: 'k', plans });
    state.planIndex = 5;
    save();
    assert.equal(JSON.parse(globalThis.localStorage.getItem('vugge.state.v1')).planIndex, 5);
    reset();
    assert.equal(state.planIndex, null);
    assert.deepEqual(state.edits, { key: null, plans: {} });

    ({ state } = await loadStore({ answers: {}, weight: 101, planIndex: -1, edits: { key: 1, plans: [] } }));
    assert.equal(state.weight, 50);
    assert.equal(state.planIndex, null);
    assert.deepEqual(state.edits, { key: null, plans: {} });

    // Saved by a version before plans were remembered.
    ({ state } = await loadStore({ answers: { date: '2027-03-10' }, weight: 40 }));
    assert.equal(state.weight, 40);
    assert.equal(state.planIndex, null);
    assert.deepEqual(state.edits, { key: null, plans: {} });
    assert.equal(state.answers.date, '2027-03-10');
    ({ state } = await loadStore({ answers: { country: 'FI', date: '2027-03-10' }, step: 5, done: true }));
    assert.equal(state.answers.country, 'FI');
    assert.equal(state.answers.date, '2027-03-10');
    // How far the old one-question-per-screen form had got is no longer kept.
    assert.equal(state.step, undefined);
    assert.equal(state.done, undefined);
  } finally {
    delete globalThis.localStorage;
  }
});
