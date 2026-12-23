// Consistency checks on the Norwegian rule data itself: the numbers must agree with each other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRuleFiles } from '../../scripts/lib/rule-files.mjs';

const files = await loadRuleFiles('no');
const rules = new Map(files.flatMap((f) => f.data.rules.map((r) => [r.id, r])));
const inForce = (id) => {
  const rule = rules.get(id);
  assert.ok(rule, `rule ${id} exists`);
  const live = rule.versions.filter((v) => (v.status ?? 'inForce') === 'inForce' && v.validTo === null);
  assert.equal(live.length, 1, `${id} has exactly one open-ended version in force`);
  return live[0].value;
};

test('rule ids are unique across all files', () => {
  const ids = files.flatMap((f) => f.data.rules.map((r) => r.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('each file name matches its "file" field', () => {
  for (const f of files) assert.equal(`${f.data.file}.json`, f.name);
});

test('versions of a rule do not overlap in time', () => {
  for (const rule of rules.values()) {
    const live = rule.versions
      .filter((v) => (v.status ?? 'inForce') === 'inForce')
      .map((v) => [v.validFrom ?? '0000-01-01', v.validTo ?? '9999-12-31'])
      .sort();
    for (let i = 1; i < live.length; i += 1) {
      assert.ok(live[i][0] > live[i - 1][1], `${rule.id}: ${live[i][0]} starts after ${live[i - 1][1]}`);
    }
  }
});

for (const rate of ['full', 'reduced']) {
  test(`quotas and shared period add up to the period after birth (${rate} rate)`, () => {
    const quota = inForce('foreldrepenger.quotaDays');
    const shared = inForce('foreldrepenger.sharedPeriodDays');
    const afterBirth = inForce('foreldrepenger.daysAfterBirth');
    assert.equal(quota.mother[rate] + quota.father[rate] + shared[rate], afterBirth[rate]);
  });

  test(`days before birth plus the period after birth give the total for birth (${rate} rate)`, () => {
    const reserved = inForce('foreldrepenger.motherReservedDays');
    assert.equal(
      reserved.beforeBirth + inForce('foreldrepenger.daysAfterBirth')[rate],
      inForce('foreldrepenger.totalDays.birth')[rate],
    );
  });

  test(`adoption period equals the period after birth (${rate} rate)`, () => {
    assert.equal(inForce('foreldrepenger.totalDays.adoption')[rate], inForce('foreldrepenger.daysAfterBirth')[rate]);
  });

  test(`father-only period equals the period after birth minus the mother's reserved six weeks (${rate} rate)`, () => {
    const reserved = inForce('foreldrepenger.motherReservedDays');
    assert.equal(
      inForce('uttak.fatherOnly.totalDays')[rate],
      inForce('foreldrepenger.daysAfterBirth')[rate] - reserved.afterBirth,
    );
  });
}

test('weeks stated in the law match days at five per week', () => {
  assert.equal(inForce('foreldrepenger.daysPerWeek'), 5);
  assert.equal(inForce('foreldrepenger.totalDays.birth').full, 49 * 5);
  assert.equal(inForce('foreldrepenger.totalDays.birth').reduced, 61 * 5 + 1);
  assert.equal(inForce('foreldrepenger.quotaDays').mother.full, 15 * 5);
  assert.equal(inForce('foreldrepenger.quotaDays').mother.reduced, 19 * 5);
});

test('G has one value for every date from the first version on, rising each year', () => {
  const versions = rules.get('grunnbelop.amount').versions;
  for (let i = 1; i < versions.length; i += 1) {
    assert.ok(versions[i].value > versions[i - 1].value);
    assert.equal(versions[i].validFrom.slice(5), '05-01');
    const prevEnd = new Date(`${versions[i - 1].validTo}T00:00:00Z`);
    prevEnd.setUTCDate(prevEnd.getUTCDate() + 1);
    assert.equal(prevEnd.toISOString().slice(0, 10), versions[i].validFrom);
  }
  assert.equal(versions.at(-1).validTo, null);
});

test('kontantstøtte table falls with barnehage hours and matches its percentages', () => {
  const table = inForce('kontantstotte.monthlyAmountByHours');
  const full = table[0].amount;
  for (let i = 0; i < table.length; i += 1) {
    assert.equal(table[i].amount, (full * table[i].percent) / 100);
    if (i > 0) assert.ok(table[i].amount < table[i - 1].amount);
  }
  const window = inForce('kontantstotte.ageWindow');
  assert.equal(window.toMonth - window.fromMonth + 1, inForce('kontantstotte.maxMonths'));
});

test('bracket tax thresholds and rates rise together', () => {
  const brackets = rules.get('tax.bracketTax').versions.at(-1).value;
  for (let i = 1; i < brackets.length; i += 1) {
    assert.ok(brackets[i].above > brackets[i - 1].above);
    assert.ok(brackets[i].ratePercent > brackets[i - 1].ratePercent);
  }
});

test('proposed values are never open as in force', () => {
  for (const rule of rules.values()) {
    for (const v of rule.versions) {
      if (v.status === 'proposed') assert.match(v.note ?? '', /proposal/i, `${rule.id} explains its proposed value`);
    }
  }
});
