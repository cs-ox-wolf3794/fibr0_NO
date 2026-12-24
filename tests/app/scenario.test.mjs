// The scenario format: the small validator in js/app/scenario.js must agree with ajv on the JSON
// Schema in data/schema/, scenarios made from any answers must be valid, and share links must
// round-trip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {
  validate, checkScenario, toScenario, encodeShare, decodeShare, parseScenarioFile, scenarioFile, readScenario,
  toBase64url, fromBase64url, isDate, SCHEMA, MAX_LINK, MAX_BYTES,
} from '../../js/app/scenario.js';
import { defaultAnswers, steps, getPath, setPath, WORK } from '../../js/app/model.js';

const schema = JSON.parse(await readFile(new URL('../../data/schema/scenario.schema.json', import.meta.url), 'utf8'));
const ajv = new Ajv2020({ strict: true, allErrors: true, allowUnionTypes: true });
addFormats(ajv);
const ajvValidate = ajv.compile(schema);

const FIXTURES = new URL('../fixtures/scenarios/', import.meta.url);
async function fixtures(kind) {
  const dir = new URL(`${kind}/`, FIXTURES);
  const names = (await readdir(dir)).filter((n) => n.endsWith('.json')).sort();
  return Promise.all(names.map(async (name) => ({ name, value: JSON.parse(await readFile(new URL(name, dir), 'utf8')) })));
}
const valid = await fixtures('valid');
const invalid = await fixtures('invalid');
const clone = (v) => JSON.parse(JSON.stringify(v));

// Fills in everything a person would have to type, the way the questions ask for it.
function filled(change) {
  const a = defaultAnswers();
  a.date = '2027-03-10';
  change(a);
  for (let guard = 0; guard < 5; guard += 1) {
    for (const step of steps(a)) {
      for (const field of step.fields) {
        if (field.type === 'amount' && getPath(a, field.path) === null) setPath(a, field.path, step.id === 'selfYear' ? 2025 : 480_000);
        if (field.type === 'date' && !getPath(a, field.path)) setPath(a, field.path, '2027-03-01');
        if (field.type === 'month' && !getPath(a, field.path)) setPath(a, field.path, '2028-08');
      }
    }
  }
  return a;
}

test('the browser schema module is the schema file', () => {
  assert.deepEqual(SCHEMA, schema);
});

test('there are valid and invalid fixtures', () => {
  assert.ok(valid.length >= 3);
  assert.ok(invalid.length >= 20);
});

for (const { name, value } of valid) {
  test(`valid fixture ${name}: the validator and ajv both accept it, and it is a complete scenario`, () => {
    assert.equal(ajvValidate(value), true, JSON.stringify(ajvValidate.errors));
    assert.deepEqual(validate(value), { ok: true, errors: [] });
    assert.deepEqual(checkScenario(value), { ok: true, errors: [] });
  });
}

for (const { name, value } of invalid) {
  test(`invalid fixture ${name}: the validator and ajv both reject it`, () => {
    assert.equal(ajvValidate(value), false);
    const result = validate(value);
    assert.equal(result.ok, false);
    assert.ok(result.errors.length > 0);
    assert.equal(checkScenario(value).reason, 'invalid');
  });
}

test('unknown fields are rejected at every level, not removed', () => {
  const base = valid.find((f) => f.name === 'born-with-edits.json').value;
  const paths = [[], ['answers'], ['answers', 'p0'], ['answers', 'p1'], ['plan'], ['edits', '7'], ['edits', '7', 'segments', 0]];
  for (const path of paths) {
    const s = clone(base);
    path.reduce((o, k) => o[k], s).extra = 1;
    assert.equal(ajvValidate(s), false, path.join('.'));
    const result = validate(s);
    assert.equal(result.ok, false, path.join('.'));
    assert.ok(result.errors.some((e) => e.path.endsWith('/extra') && e.message === 'is not allowed'));
    assert.equal(s.extra ?? path.reduce((o, k) => o[k], s).extra, 1, 'the value is not changed');
  }
});

test('the validator agrees with ajv on many single changes to a valid scenario', () => {
  const base = valid.find((f) => f.name === 'born-with-edits.json').value;
  const values = [null, true, false, 0, -1, 1.5, 101, 1e12, '', 'x', '2027-02-29', '2028-02-29', '2027-13-01', '2028-08', [], {}, ['2028-08']];
  let count = 0;
  const walk = (node, path) => {
    for (const key of Object.keys(node)) {
      for (const v of values) {
        const s = clone(base);
        const parent = path.reduce((o, k) => o[k], s);
        parent[key] = v;
        assert.equal(validate(s).ok, ajvValidate(s), `${[...path, key].join('/')} = ${JSON.stringify(v)}`);
        count += 1;
      }
      if (node[key] !== null && typeof node[key] === 'object') walk(node[key], [...path, key]);
    }
  };
  walk(base, []);
  assert.ok(count > 1000);
});

test('scenarios made from every kind of answers are valid for both validators', () => {
  for (const eventType of ['birth', 'adoption']) {
    for (const householdType of ['twoParents', 'single']) {
      for (const work of WORK) {
        const answers = filled((a) => {
          Object.assign(a, { eventType, householdType });
          a.p0.work = work;
          a.p1.work = work;
        });
        const s = toScenario({ answers, weight: 30, index: 4 });
        assert.equal(ajvValidate(s), true, JSON.stringify(ajvValidate.errors));
        assert.deepEqual(checkScenario(s), { ok: true, errors: [] });
      }
    }
  }
});

test('toScenario keeps only the fields the questions have, and copies', () => {
  const answers = filled(() => {});
  answers.old = 'from an older version';
  answers.p0.alsoOld = 1;
  const edits = { 3: { rate: 'full', segments: [] } };
  const s = toScenario({ answers, weight: 50, index: 3, edits });
  assert.equal('old' in s.answers, false);
  assert.equal('alsoOld' in s.answers.p0, false);
  assert.equal(s.country, 'NO');
  edits[3].rate = 'reduced';
  answers.p0.employee = 1;
  assert.equal(s.edits[3].rate, 'full');
  assert.equal(s.answers.p0.employee, 480_000);
});

test('a chosen kindergarten date is validated and survives file and link sharing', async () => {
  const kindergarten = { date: '2028-09-01', expected: '2028-08-01' };
  const scenario = toScenario({ answers: filled(() => {}), weight: 50, index: 0, kindergarten });
  kindergarten.date = '2029-01-01';
  assert.equal(ajvValidate(scenario), true, JSON.stringify(ajvValidate.errors));
  assert.deepEqual(scenario.kindergarten, { date: '2028-09-01', expected: '2028-08-01' });
  assert.deepEqual(parseScenarioFile(scenarioFile(scenario)).scenario, scenario);
  assert.deepEqual((await decodeShare(await encodeShare(scenario))).scenario, scenario);
  scenario.kindergarten.date = '2028-02-30';
  assert.equal(validate(scenario).ok, false);
  assert.equal(ajvValidate(scenario), false);
});

test('checkScenario separates schema problems, countries and incomplete answers', () => {
  const base = valid[0].value;
  const other = clone(base);
  other.country = 'FI';
  assert.equal(checkScenario(other).reason, 'country');
  other.answers.country = 'FI';
  assert.equal(checkScenario(other).reason, 'country');
  const notYet = clone(base);
  notYet.country = 'DK';
  notYet.answers.country = 'DK';
  assert.equal(checkScenario(notYet).reason, 'country');
  const incomplete = clone(base);
  incomplete.answers.p0.employee = null;
  assert.equal(checkScenario(incomplete).reason, 'incomplete');
  assert.equal(checkScenario(null).reason, 'invalid');
  assert.equal(checkScenario('vugge').reason, 'invalid');
});

test('isDate accepts real calendar days only', () => {
  for (const ok of ['2027-01-31', '2028-02-29', '2000-02-29', '2027-12-31']) assert.equal(isDate(ok), true, ok);
  for (const bad of ['2027-02-29', '1900-02-29', '2027-04-31', '2027-00-10', '2027-1-1', '27-01-01', '2027-01-01 ']) assert.equal(isDate(bad), false, bad);
});

test('the validator refuses a schema with keywords it does not understand', () => {
  assert.throws(() => validate(1, { type: 'integer', multipleOf: 2 }), /unsupported keyword multipleOf/);
  assert.throws(() => validate('a', { type: 'string', format: 'email' }), /unsupported format/);
  assert.throws(() => validate(1, { $ref: '#/definitions/x' }), /unsupported \$ref/);
});

test('a share link round-trips the scenario exactly and stays well under the limit', async () => {
  for (const { value } of valid) {
    const data = await encodeShare(value);
    assert.match(data, /^[A-Za-z0-9_-]+$/);
    assert.ok(data.length < MAX_LINK / 2, `${data.length} characters`);
    const read = await decodeShare(data);
    assert.equal(read.ok, true);
    assert.deepEqual(read.scenario, value);
  }
});

test('broken, foreign and oversized share data is refused', async () => {
  const data = await encodeShare(valid[0].value);
  assert.deepEqual(await decodeShare(`${data.slice(0, -6)}`), { ok: false, reason: 'unreadable' });
  assert.deepEqual(await decodeShare('not+base64/'), { ok: false, reason: 'unreadable' });
  assert.deepEqual(await decodeShare('A'), { ok: false, reason: 'unreadable' });
  assert.deepEqual(await decodeShare(''), { ok: false, reason: 'unreadable' });
  // Valid deflate of something that is not a scenario.
  const pack = async (text) => {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return toBase64url(new Uint8Array(await new Response(stream).arrayBuffer()));
  };
  assert.deepEqual(await decodeShare(await pack('{"hello":1')), { ok: false, reason: 'unreadable' });
  assert.equal((await decodeShare(await pack('{"hello":1}'))).reason, 'invalid');
  // A small link that unpacks to more than MAX_BYTES (a zip bomb) is stopped while unpacking.
  const bomb = await pack(`[${'0,'.repeat(MAX_BYTES)}0]`);
  assert.ok(bomb.length < 4000);
  assert.deepEqual(await decodeShare(bomb), { ok: false, reason: 'unreadable' });
  const withExtra = clone(valid[0].value);
  withExtra.secret = 'x';
  assert.equal((await decodeShare(await encodeShare(withExtra))).reason, 'invalid');
});

test('a browser without decompression reports an unsupported link', async () => {
  const saved = globalThis.DecompressionStream;
  try {
    globalThis.DecompressionStream = undefined;
    assert.deepEqual(await decodeShare('abc'), { ok: false, reason: 'unsupported' });
  } finally {
    globalThis.DecompressionStream = saved;
  }
});

test('base64url encodes and decodes any bytes', () => {
  for (let n = 0; n < 70; n += 1) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 97 + n * 13) % 256);
    const text = toBase64url(bytes);
    assert.match(text, /^[A-Za-z0-9_-]*$/);
    assert.deepEqual(fromBase64url(text), bytes);
  }
  assert.throws(() => fromBase64url('ab=c'));
});

test('a downloaded file reads back as the same scenario; broken files are refused', () => {
  for (const { value } of valid) {
    const text = scenarioFile(value);
    assert.ok(text.endsWith('}\n'));
    assert.deepEqual(parseScenarioFile(text), { ok: true, scenario: value });
  }
  assert.deepEqual(parseScenarioFile('{"format":'), { ok: false, reason: 'unreadable' });
  assert.deepEqual(parseScenarioFile(' '.repeat(MAX_BYTES + 1)), { ok: false, reason: 'unreadable' });
  assert.deepEqual(parseScenarioFile(42), { ok: false, reason: 'unreadable' });
  assert.equal(parseScenarioFile(scenarioFile(invalid[0].value)).reason, 'invalid');
  assert.equal(readScenario([]).ok, false);
});
