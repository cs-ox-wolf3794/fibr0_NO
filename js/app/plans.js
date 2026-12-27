// Own plans: a plan the user made by changing a suggested plan on the timeline. Up to five are
// kept, named "Min plan 1" to "Min plan 5" (there are no names to type). They live in the same
// list as the saved plans (storage.js), as a scenario with own: { number }: the answers the plan
// was made for, the place of the suggested plan it started from, and the plan itself.
// Nothing here is sent anywhere.
import { scenarioStore } from './storage.js';
import { toScenario } from './scenario.js';
import { answersKey } from './model.js';

export const MAX_OWN = 5;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The plan of an own-plan item, and the calculation it was made for.
export const planOf = (item) => item.scenario.edits[String(item.scenario.plan.index)] ?? null;
export const keyOf = (item) => answersKey(item.scenario.answers);
export const isOwn = (item) => Boolean(item?.scenario.own) && planOf(item) !== null;

// storage: a Storage (localStorage when left out).
export function ownPlans(storage) {
  const store = scenarioStore(storage);
  const list = () => store.list().filter(isOwn).sort((a, b) => a.scenario.own.number - b.scenario.own.number);
  const scenarioFor = ({ answers, weight, index, plan, kindergarten = null }, number) => toScenario({ answers, weight, index, kindergarten, edits: { [index]: plan }, own: { number } });

  return {
    list,
    get: (id) => list().find((item) => item.id === id) ?? null,
    // Keeps a new own plan: { answers, weight, index, plan, kindergarten }. With five already,
    // replace (the id of one of them) says which gives way; without it the answer is
    // { ok: false, reason: 'limit' }. Other reasons: 'full' (the whole list is full), 'invalid',
    // 'storage'. The same plan for the same answers is not kept twice.
    create(what, replace = null, now = new Date()) {
      const items = list();
      const key = answersKey(what.answers);
      const twin = items.find((item) => item.scenario.plan.index === what.index && same(planOf(item), what.plan) && keyOf(item) === key);
      if (twin) return { ok: true, item: twin };
      if (items.length >= MAX_OWN) {
        const old = items.find((item) => item.id === replace);
        if (!old) return { ok: false, reason: 'limit' };
        return store.update(old.id, scenarioFor(what, old.scenario.own.number));
      }
      const used = new Set(items.map((item) => item.scenario.own.number));
      let number = 1;
      while (used.has(number)) number += 1;
      return store.add(scenarioFor(what, number), null, now);
    },
    // Changes an own plan: the plan alone, or the answers, place and plan when it is fitted to
    // new answers.
    update(id, what) {
      const item = list().find((x) => x.id === id);
      if (!item) return { ok: false, reason: 'missing' };
      const s = item.scenario;
      return store.update(id, scenarioFor({ answers: s.answers, weight: s.plan.weight, index: s.plan.index, kindergarten: s.kindergarten, ...what }, s.own.number));
    },
    remove: (id) => store.remove(id),
    // Once: the plans changed by hand that an earlier version kept with the answers
    // ({ key, plans: { index: plan } }) become own plans, when they belong to these answers.
    // Returns the items made, in the order of their place.
    migrate(edits, { answers, weight, kindergarten = null }) {
      const made = [];
      if (!edits || typeof edits.key !== 'string' || !edits.plans) return made;
      let key = null;
      try { key = answersKey(answers); } catch { /* answers that cannot be calculated */ }
      if (key !== edits.key) return made;
      for (const [index, plan] of Object.entries(edits.plans).sort((a, b) => Number(a[0]) - Number(b[0]))) {
        const result = this.create({ answers, weight, index: Number(index), plan, kindergarten });
        if (result.ok) made.push(result.item);
      }
      return made;
    },
  };
}
