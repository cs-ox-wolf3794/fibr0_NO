// Households used by the optimizer tests and by scripts/bench-optimize.mjs.
import { household, single, notEarned } from './helpers.mjs';

export const FIXTURES = {
  twoParents: household(),
  partTimeBoth: household({
    mother: { partTime: { minWorkPercent: 0, maxWorkPercent: 50 } },
    partner: { partTime: { minWorkPercent: 0, maxWorkPercent: 50 } },
  }),
  highIncomeWithTopUp: household({ partner: { income: { employee: 1_000_000 }, employerTopUpAbove6G: true }, barnehageStart: '2028-08' }),
  onlyPartnerEntitled: household({ mother: notEarned }),
  onlyMotherEntitled: household({ partner: notEarned }),
  onlyPartnerEntitledMotherStudying: household({ mother: { ...notEarned, activityPercent: 100 } }),
  motherAlone: single({ role: 'mother' }),
  fatherAlone: single({ role: 'father' }),
  neitherEntitled: household({ mother: notEarned, partner: notEarned }),
  twins: household({ event: { children: 2 } }),
  adoption: household({ event: { type: 'adoption', dueDate: undefined, takeoverDate: '2027-03-10' } }),
  selfEmployedMother: household({ mother: { income: { selfEmployedLastThreeYears: [500_000, 550_000, 600_000] } } }),
};
