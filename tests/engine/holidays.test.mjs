import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { easterSunday, holidaysForYear, weekdayHolidaysForYear, isoWeekday } from '../../js/engine/no/holidays.js';

const file = JSON.parse(await readFile(new URL('../../data/rules/no/holidays.json', import.meta.url), 'utf8'));
const valueOf = (id) => file.rules.find((r) => r.id === id).versions[0].value;
const definitions = [...valueOf('holidays.publicHolidays'), ...valueOf('holidays.nationalDays')];

test('Easter Sunday matches the published dates', () => {
  const known = {
    2024: '2024-03-31', 2025: '2025-04-20', 2026: '2026-04-05', 2027: '2027-03-28',
    2028: '2028-04-16', 2029: '2029-04-01', 2030: '2030-04-21', 2031: '2031-04-13',
  };
  for (const [year, date] of Object.entries(known)) assert.equal(easterSunday(Number(year)), date);
});

test('every year from the current one to five years ahead has twelve holidays on the right weekdays', () => {
  const thisYear = new Date().getUTCFullYear();
  for (let year = thisYear; year <= thisYear + 5; year += 1) {
    const days = Object.fromEntries(holidaysForYear(year, definitions).map((h) => [h.id, h.date]));
    assert.equal(Object.keys(days).length, 12, `${year}`);
    assert.equal(isoWeekday(days.maundyThursday), 4);
    assert.equal(isoWeekday(days.goodFriday), 5);
    assert.equal(isoWeekday(days.easterSunday), 7);
    assert.equal(isoWeekday(days.easterMonday), 1);
    assert.equal(isoWeekday(days.ascensionDay), 4);
    assert.equal(isoWeekday(days.whitSunday), 7);
    assert.equal(isoWeekday(days.whitMonday), 1);
    assert.equal(days.constitutionDay, `${year}-05-17`);
  }
});

test('2026 holidays', () => {
  const days = Object.fromEntries(holidaysForYear(2026, definitions).map((h) => [h.id, h.date]));
  assert.deepEqual(days, {
    newYearsDay: '2026-01-01',
    maundyThursday: '2026-04-02',
    goodFriday: '2026-04-03',
    easterSunday: '2026-04-05',
    easterMonday: '2026-04-06',
    labourDay: '2026-05-01',
    ascensionDay: '2026-05-14',
    constitutionDay: '2026-05-17',
    whitSunday: '2026-05-24',
    whitMonday: '2026-05-25',
    christmasDay: '2026-12-25',
    boxingDay: '2026-12-26',
  });
});

test('weekday holidays exclude those on Saturday and Sunday', () => {
  const ids = weekdayHolidaysForYear(2026, definitions).map((h) => h.id);
  // In 2026, 17 May is a Sunday and 26 December a Saturday.
  assert.ok(!ids.includes('constitutionDay'));
  assert.ok(!ids.includes('boxingDay'));
  assert.ok(!ids.includes('easterSunday'));
  assert.ok(ids.includes('christmasDay'));
});
