// Shared test helpers: load the real rule data and build household fixtures.
import { readFile } from 'node:fs/promises';
import { loadRules } from '../../js/engine/rules.js';

export const loadTestRules = () =>
  loadRules(async (name) => JSON.parse(await readFile(new URL(`../../data/rules/${name}.json`, import.meta.url), 'utf8')));

export const G_2026 = 136549; // nav.no/grunnbelopet, from 1 May 2026

export const employee = (annual, extra = {}) => ({
  role: 'mother', monthsWithIncomeLast10: 10, income: { employee: annual }, ...extra,
});

// A two-parent birth with both parents employed, due 10 March 2027. Override any part.
export function household({ event = {}, mother = {}, partner = {}, ...rest } = {}) {
  return {
    event: { type: 'birth', dueDate: '2027-03-10', children: 1, ...event },
    householdType: 'twoParents',
    parents: [
      { role: 'mother', monthsWithIncomeLast10: 10, income: { employee: 600_000 }, ...mother },
      { role: 'father', monthsWithIncomeLast10: 10, income: { employee: 650_000 }, ...partner },
    ],
    ...rest,
  };
}

export const single = (parent, event = {}) => ({
  event: { type: 'birth', dueDate: '2027-03-10', children: 1, ...event },
  householdType: 'single',
  parents: [{ monthsWithIncomeLast10: 10, income: { employee: 500_000 }, ...parent }],
});

export const notEarned = { monthsWithIncomeLast10: 2, income: { employee: 40_000 } };

export const bucketDays = (quota) => Object.fromEntries(quota.buckets.map((b) => [b.id, b.days]));
