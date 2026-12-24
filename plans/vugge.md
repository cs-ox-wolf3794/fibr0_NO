# Vugge (by fibr0): Nordic parental leave optimizer

Vugge (https://vugge.fibr0.com, by the company fibr0) is a public, static web app on GitHub
Pages. It started as a Norwegian app and is organised in country packs so that Finland, Sweden,
Denmark and Iceland can follow. For Norway it helps residents plan
parental leave (foreldrepenger) so that household pay and days off are both as high as the
rules allow. Everything runs on GitHub: Actions test, deploy and refresh rule data; all data
is JSON in the repository. Nothing a user types ever leaves their device (Phase 8).

## For Future Agents
As work proceeds: mark checkboxes `- [x]` as items complete; when a phase is done,
set its status to `Complete` and write its **Phase Summary** (what was done, key
decisions, anything needed to continue with zero context); run the phase's
**Verification Plan** and record the result before moving on. When all phases are
done, fill in **Final Recap** and **Deployment Plan**.

## Decisions Agreed With The User (2026-12-07)

These are settled. Do not reopen them without the user.

| Topic | Decision |
|---|---|
| Hosting | Public repo, GitHub Pages, deployed by Actions. No backend, no third-party runtime services. |
| Stack | Plain HTML, CSS and JavaScript (ES modules). No build step, no runtime dependencies. |
| Dev tooling | Node allowed in CI only: Node built-in test runner for the engine, Playwright for browser tests. |
| Rule data | Versioned JSON in the repo. Every value carries its NAV / Lovdata / Skatteetaten source URL and a `checkedOn` date. |
| User data | Local-first (localStorage), JSON export/import, and a share link that holds the scenario in the URL fragment. No server-side saving of any kind: nothing typed ever leaves the device, enforced by `connect-src 'none'` and the CI privacy tests (Phase 8). |
| Save privacy | Nothing is saved anywhere but the user's own device. A share link carries the figures in the URL fragment (after `#`), which browsers do not send to the server. |
| Family situations | All in v1: two entitled parents; only mother / only father or co-mother entitled; single parent; engangsstønad; adoption; multiples; premature birth; self-employed, freelance, mixed income, dagpenger/AAP as basis. |
| Levers | Holiday and public holidays; graded leave, part-time and simultaneous leave; employer top-up above 6G, unpaid leave and omsorgspermisjon; kontantstøtte and barnehage timing. |
| Optimizer | Money-versus-time slider over the full trade-off frontier, showing 3 to 5 ranked plans with a week-by-week timeline and the rule behind every line. |
| Tax | Gross is the verifiable figure and drives ranking by default. Estimated net is shown beside it, labelled as an estimate. |
| Languages | Bokmål (nb), English (en), Finnish (fi) and Swedish (sv) with a selector. NAV terms stay in Norwegian with an explanation in the chosen language. |
| Rule updates | Scheduled checks report findings for maintainer review. A human must approve changes and submit them through CI. The checks never write rule values or deploy the site. |
| Design | Revolut-like design language (dark-first, large numerals, rounded cards, pill buttons, bottom tab bar, smooth transitions) under the name **Vugge**, with its own logo mark (a cradle) and an open-licensed font. No Revolut name, logo, font or assets. |
| Repository | https://github.com/cs-ox-wolf3794/fibr0_NO (created by the user). Agents commit and push to `main` after each phase passes its Verification Plan. The user sets Pages source to GitHub Actions. |
| Licence | None (all rights reserved). Do not add a `LICENSE` file. |
| Name (2026-12-08) | **Vugge**, served at https://vugge.fibr0.com. fibr0 is the company: zero login, zero data, zero cookies. The footer says "Vugge by fibr0". |
| Structure (2026-12-08) | One app. The first question is the country. Each country is a pack: its rule data in `data/rules/<code>/` and its engine in `js/engine/<code>/`, reached through `js/engine/countries.js`. |
| Pricing (2026-12-08) | All free. |
| Public save (2026-12-08) | Dropped, and removed in Phase 8 (2026-12-24): no issue template, no `data/scenarios/`, no save workflow, no `?s=<id>`. |

### Hard constraints (ethical and privacy)
- No sick leave (sykepenger), pregnancy-related sick leave or svangerskapspenger as an
  optimization lever. The engine has no such lever to switch on.
- No plan may depend on a false or unverifiable statement. Each plan uses only facts the user
  entered, and each line of a plan cites the rule id and source URL that permits it.
- No fields for fødselsnummer / D-number, name, phone, email, address, employer name or bank
  details. Free-text inputs are not accepted anywhere.
- Every screen with figures carries a notice: Vugge is not NAV and gives no official advice;
  the application itself is made at nav.no.
- Rule figures are never written from memory. They come from the official source, with URL.

## Target Repository Layout

```
index.html                     single-page app shell (CSP with connect-src 'none')
sw.js                          service worker: offline copy of exactly the precache list
manifest.webmanifest           PWA manifest
icons/                         app icons rendered from favicon.svg (scripts/make-icons.mjs)
CNAME                          vugge.fibr0.com (copied into the site by deploy.yml)
favicon.svg                    cradle mark
css/                           tokens.css, base.css, components.css, game.css
js/app/                        UI: router, views, components, i18n, format, storage, worker
js/generated/                  generated, committed: rules-<code>.js, i18n-<lang>.js,
                               precache.js (scripts/build-modules.mjs; do not edit)
js/engine/countries.js         country registry: COUNTRIES, countryPack, validateHousehold,
                               rulePath, loadCountryRules
js/engine/core/                country-neutral, no DOM: rules.js (createRules, RuleError,
                               loadRules), dates.js
js/engine/no/                  Norwegian pack, no DOM: index.js (the pack), household,
                               entitlement, basis, quota, plan, validate, pay, tax, daysoff,
                               holidays, kindergarten, income-dates, explain, reconcile,
                               benefits, optimize
js/engine/<code>/              later packs (fi, se, dk, is)
data/rules/no/                 foreldrepenger.json, uttak.json, beregning.json, permisjon.json,
                               grunnbelop.json, kontantstotte.json, barnehage.json,
                               holidays.json, tax.json, stotte.json, sources.json (generated)
data/rules/<code>/             later packs, same layout
data/schema/                   JSON Schemas for the rule files
data/i18n/                     nb.json, en.json, fi.json, sv.json
scripts/                       Node scripts used by Actions (validate, sources, i18n, bench,
                               build-modules, make-icons);
                               they process only countries registered in countries.js
tests/engine/                  Node test runner
tests/app/                     Node tests for the interface model
tests/e2e/                     Playwright
.github/workflows/             ci.yml, deploy.yml
plans/                         this file (vugge.md)
```

## Phase 1: Repository scaffold and pipelines
Status: Complete

- [x] Run `git init` in the project root and add `.gitignore` (node_modules, playwright-report, test-results).
- [x] Create the directory layout above with a minimal `index.html` that loads `js/app/main.js` as an ES module.
- [x] Add `package.json` with dev dependencies only (`@playwright/test`, `ajv`) and scripts: `test` (`node --test "tests/**/*.test.mjs"`; browser tests are `*.spec.mjs`), `test:e2e`, `validate:data`, `serve` (static server on port 4173).
- [x] Write `scripts/validate-data.mjs`: validate every file in `data/rules/` and `data/scenarios/` against `data/schema/` with Ajv; exit non-zero on any error.
- [x] Write `.github/workflows/ci.yml`: on push and pull request, run `npm ci`, `npm run validate:data`, `npm test`, `npm run test:e2e`. Set `permissions: contents: read`.
- [x] Write `.github/workflows/deploy.yml`: on push to `main` and on `workflow_call`, upload the repo root (excluding `tests/`, `scripts/`, `plans/`, `node_modules/`) with `actions/upload-pages-artifact` and deploy with `actions/deploy-pages`. Permissions: `pages: write`, `id-token: write`.
- [x] Add `README.md` covering purpose, the "not NAV" notice, local run, and how rule data is sourced.
- [x] Licence decided by the user (2026-12-07): no licence, all rights reserved. No `LICENSE` file is added.

### Verification Plan
- `npm ci && npm run validate:data && npm test` exits 0.
- `npm run serve` then `curl -s -o NUL -w "%{http_code}" http://localhost:4173/` prints `200`.
- `actionlint` (binary from the rhysd/actionlint release) reports no errors for the workflow files.

### Phase Summary
Scaffold done 2026-12-07.
- Remote: `origin` = https://github.com/cs-ox-wolf3794/fibr0_NO.git (empty when added), branch `main`. The user authorised (2026-12-07) committing and pushing to `main` after each phase passes its checks.
- Unit tests are `tests/**/*.test.mjs` (Node runner); browser tests are `tests/e2e/*.spec.mjs` (Playwright, projects `mobile` 360x740 and `desktop` 1440x900, server started by `playwright.config.mjs`).
- `scripts/validate-data.mjs` uses Ajv 2020 in strict mode; a data directory with files but no schema is an error, an empty one passes.
- `deploy.yml` validates data and runs unit tests, then copies only `index.html`, `css/`, `js/`, `data/` into `_site`. It always checks out `main` so it can be called from other workflows after they commit.
- Action versions are tags for now (`checkout@v4`, `setup-node@v4`, `configure-pages@v5`, `upload-pages-artifact@v3`, `deploy-pages@v4`); pinning to SHAs is a Phase 11 item.
- `index.html` ships a CSP of `default-src 'self'` from the start; the smoke test fails on any cross-origin request.
- actionlint is not an npm package: download the binary from the rhysd/actionlint GitHub release.

Verification (2026-12-07, Windows, Node 26): `npm run validate:data` -> "0 data file(s) valid"; `npm test` -> 2 pass; `npm run test:e2e` -> 2 passed; server returned 200 for `/`, 404 for a traversal path; actionlint 1.7.12 -> exit 0. Workflows have not run on GitHub yet.

## Phase 2: Rule data sourced from official pages
Status: Complete

Every value below is fetched from the official page at implementation time and stored with
`{ value, unit, validFrom, validTo, sourceUrl, sourceQuote, checkedOn }`. Where rules differ
by birth or takeover date, store each version with its validity range.

- [x] Write `data/schema/rules.schema.json` enforcing the value shape above (`sourceUrl` must be on `nav.no`, `lovdata.no`, `skatteetaten.no`, `regjeringen.no` or `udir.no`).
- [x] `grunnbelop.json`: G per year with effective date (1 May), from nav.no.
- [x] `foreldrepenger.json`: total weeks at 100% and 80% for birth and for adoption; mødrekvote, fedrekvote/medmorkvote, fellesperiode; weeks before due date; mandatory weeks after birth for the mother; extra weeks for twins and for three or more; premature-birth extension rule; latest date leave can be used (child's age limit); 6G cap; opptjening requirement (months worked, minimum income in G); calculation basis rules for employees, self-employed, freelancers, combined income, and dagpenger/AAP.
- [x] Same file: aktivitetskrav rules when only the father/co-mother is entitled, weeks available without activity requirement, single-parent (aleneomsorg) rules, and the father's/co-mother's two weeks around birth.
- [x] Same file: gradert uttak rules (allowed percentages, employer agreement needed), samtidig uttak limits, utsettelse rules, holiday interaction with foreldrepenger, and feriepenger from NAV (percentage and number of weeks covered at 100% and 80%).
- [x] Same file: engangsstønad amount per child.
- [x] `kontantstotte.json`: child age window, monthly amounts by barnehage hours, effective dates.
- [x] `barnehage.json`: entitlement cut-off rules by birth month (barnehageloven § 16).
- [x] `holidays.json`: Norwegian public holidays generated by rule (fixed dates plus Easter-based) for the current year and five years ahead; ferieloven statutory holiday days and the common fifth week as a user toggle.
- [x] `tax.json`: trinnskatt brackets, trygdeavgift rates, minstefradrag, personfradrag and the general income tax rate for the current income year, from skatteetaten.no.
- [x] `sources.json`: one entry per source page with URL, title and the rule ids that depend on it.
- [x] Unpaid leave (arbeidsmiljøloven § 12-5) and omsorgspermisjon (§ 12-3) durations, from lovdata.no.
- [x] Record in the Phase Summary any rule that could not be confirmed from an official page; such rules are left out of the engine, not guessed.

### Verification Plan
- `npm run validate:data` exits 0.
- `npm run check:sources` confirms every rule has a `sourceUrl` on the allowed domains, a non-empty `sourceQuote` and a `checkedOn` date; prints `0 rules without source`.
- `npm run check:sources:live` requests every `sourceUrl` and prints `0 dead links` and `0 quotes not found on their page`.
- `npm test` (`tests/engine/rules-data.test.mjs`) checks that quota days in `foreldrepenger.json` sum to the stated total for each of: birth 100%, birth 80%, adoption 100%, adoption 80%.

### Phase Summary
Done 2026-12-07. 80 rules (114 dated values) from 22 official pages, each with a verbatim quote that `check-sources.mjs --quotes` found on the live page.

**Layout differs from the checklist above (same content):**
- The parental benefit rules are split into three files: `foreldrepenger.json` (period length and structure, engangsstønad), `uttak.json` (who may use which days, activity requirement, simultaneous/graded use, postponement, holiday, holiday pay from NAV, deadline) and `beregning.json` (earning the right, calculation basis per income type, 6G cap).
- `permisjon.json` holds arbeidsmiljøloven chapter 12 (care leave, additional unpaid leave, notice periods). Ferieloven rules are in `holidays.json`.
- Holiday dates are not stored per year: `holidays.json` holds the definitions from the law and `js/engine/holidays.js` computes any year (tested for the current year plus five).
- `sources.json` is generated: run `node scripts/build-sources.mjs` after editing any rule file (CI fails if it is stale).

**Conventions the engine must follow:**
- Periods are in stønadsdager (benefit days), 5 per week, as the law counts them. Objects use `full` (100 %) and `reduced` (80 %).
- `appliesBy` says which date selects a version: `birthOrTakeover`, `calendarDate` or `incomeYear`.
- A version with `"status": "proposed"` must never be used in a calculation; show it as a warning only. Currently one: engangsstønad 67 100 kr from 1 July 2027 (government budget proposal).
- Kroner amounts that depend on G (6G, 1/2 G, 3G) are stored as multiples of G, never as kroner.
- A quote may be several fragments joined by ` [...] `; each fragment must be on the page.
- The G that applies at the parent's first day of benefit is used for that parent's whole period.

**Scope limits decided here:**
- Supported for children born or taken over from 2 August 2024. Earlier cohorts have different 80 % figures and father-only weeks, and those values were not verified with quotes.
- Tax: adopted 2026 rates only. 2027 rates were not adopted when checked (government proposal of 7 Oct 2026 plus a budget settlement of 25 Nov 2026 that changes trinn 4 and 5, trygdeavgift and personfradrag). Until adopted, the engine should use the latest adopted year for later income years and say so.

**Could not be confirmed from an official page (left out, or handled as user input):**
- That pay above 6G from the employer is voluntary: no page states it. Handled as a user input (employer tops up: yes/no).
- That omsorgspermisjon (2 weeks) is unpaid by law: the law is silent on pay. Handled as a user input.
- A lower limit for minstefradrag: none exists in the 2026 rules.
- An explicit statement that minstefradrag applies to foreldrepenger: the engine assumes wage treatment and labels net as an estimate.
- Monthly G for 2022 onward, and the date the 13 to 19 month kontantstøtte window took effect.
- A separate rule on the father's holiday using up days when only he is entitled: only the general rule exists (a pause keeps days only while the mother meets the activity requirement).

**Open items to re-check (Phase 10 will automate):**
- Kontantstøtte 2027: the government proposal keeps today's rates, but a search result from a Storting committee report mentioned different figures from 1 August 2027. Unverified; check the final budget decision.
- Engangsstønad from 1 July 2027 and the 2027 tax rates: check after the Storting's final decision in December 2026.
- G changes 1 May 2027.
- NAV's page has two stale spots (an example using the 2025 6G figure, and "opptil 8 uker" for father-only in one section); the law and NAV's main sections were used.
- Pending acts noted on Lovdata as not yet in force: lov 20 juni 2025 nr. 40 (folketrygdloven §§ 14-5, 14-17 and kontantstøtteloven § 9). Content not read.

Verification (2026-12-07): `npm run validate:data` -> "10 data file(s) valid"; `npm run check:sources` -> "114 rule values checked, 0 rules without source", sources.json up to date (22 pages); `npm run check:sources:live` -> "22 source pages requested, 0 dead links", "0 quotes not found on their page"; `npm test` -> 22 pass, including quota sums for birth and adoption at both rates.

## Phase 3: Engine: entitlement and calculation basis
Status: Complete

- [x] `js/engine/rules.js`: load rule JSON and resolve the version valid for a given birth/takeover date.
- [x] `js/engine/household.js`: define and validate the input model. Fields: due or birth date (or takeover date), birth or adoption, number of children, premature (weeks early), household type (two parents / single), and per parent: role (mother, father, co-mother, adoptive parent), income type, annual income by source, months worked in the last ten, employer covers pay above 6G (yes/no, weeks), holiday days per year, part-time preference range, earliest/latest return-to-work wishes, barnehage start month. No identifying fields.
- [x] `js/engine/entitlement.js`: decide per parent whether foreldrepenger is earned; derive the case (both entitled, only mother, only father/co-mother, single parent, none: engangsstønad) and return the reasons with rule ids.
- [x] `js/engine/basis.js`: calculation basis per parent for each income type, capped at 6G, with employer top-up handled as a separate employer-paid amount.
- [x] `js/engine/quota.js`: weeks available per case, coverage level, multiples, adoption and premature extension, including the with/without activity requirement split.
- [x] Unit tests in `tests/engine/` for every case above, with at least one fixture per family situation taken from an example on nav.no where one exists (store the example URL in the fixture).

### Verification Plan
- `npm test` exits 0 with tests named for each case: `both-entitled`, `only-mother`, `only-father`, `single-parent`, `engangsstonad`, `adoption`, `twins`, `triplets`, `premature`, `self-employed`, `freelance`, `mixed-income`, `dagpenger-basis`, `above-6g-with-topup`, `above-6g-without-topup`.
- `npm run test:coverage` exits 0; it fails below 90% line or 80% branch coverage for `js/engine/`.

### Phase Summary
Done 2026-12-07. Modules in `js/engine/` (all pure, no DOM, no I/O):
- `dates.js`: ISO date helpers; `benefitDaysBetween(from, to)` and `addBenefitDays(from, n)` count Monday to Friday.
- `rules.js`: `loadRules(readJson)` / `createRules(files)`; `rules.get(id, { birthOrTakeover, date, incomeYear })` returns the value with its source; `rules.g(date)`; `rules.proposed(id)` (warnings only). Income-year rules fall back to the latest adopted year with `fallback: true`.
- `household.js`: `validateHousehold(h)` returns `{ ok, errors: [{ path, code }] }`. Unknown fields are rejected, and no field accepts free text.
- `basis.js`: `calculationBasis(parent, rules, { birthOrTakeover, startDate })`.
- `entitlement.js`: `assessEntitlement(household, rules, startDates?)` returns `{ case, parents, engangsstonad, warnings }`.
- `quota.js`: `quotaFor(case, household, rules, "full" | "reduced")` returns buckets of benefit days with owner and activity-requirement flags.

**Household shape** (see `tests/engine/helpers.mjs` for a builder): `{ event: { type, dueDate | takeoverDate, birthDate?, children }, householdType, parents: [{ role, monthsWithIncomeLast10, income: { employee?, freelance?, selfEmployedLastThreeYears?, dagpenger?, aap? }, ...options }], barnehageStart?, taxZone? }`. Roles are `mother`, `father`, `coMother`; the non-mother is called the *partner* in the engine.

**Cases:** `bothEntitled`, `onlyMother`, `onlyPartner`, `soleMother`, `solePartner`, `none`, `unsupported`. Bucket ids: `beforeBirth`, `motherQuota`, `partnerQuota`, `shared`, `wholePeriod`, `withoutActivityRequirement`, `withActivityRequirement`, `multiples`, `premature`.

**Interpretations made (each is the stricter reading and raises a warning code):**
- "Born before pregnancy week 33" = more than 8 weeks before the due date. Births 7 to 8 weeks early get `prematureBorderline` and no extension. The extension is the weekdays from birth to the due date (NAV circular: five days a week).
- How premature days are split between parents is not in the sources: they are treated like shared days (`prematureDaysTreatedAsShared`).
- Days before birth that fall after the actual birth lapse. A birth after the due date gets `bornAfterDueDate` and no adjustment.
- Engangsstønad goes to a mother without the right (also when only the partner is entitled). For a father or co-mother alone it is marked `certain: false`.

**Known limitations:**
- Two parents with no `mother` role (two fathers) return `unsupported`: NAV splits the period differently for surrogacy with stepchild adoption and for joint adoption, and those rules are not in the data.
- Self-employed income is not lifted to today's G year by year as NAV does, so that basis is slightly low (note `selfEmployedYearsNotAdjustedForG`).
- The mother-on-uføretrygd rule (more days without activity requirement when only the partner is entitled) is a warning only; Fibr0 does not ask about disability benefits.
- Inputs are annual amounts stated by the user; NAV uses reported income for the last three months. A stated 12-month income that differs by more than 25 % raises `incomeDeviatesFromLast12Months`.
- When no plan exists yet, the G date defaults to three weeks before the due date for the mother and the birth or takeover date for the partner. Phase 4 must pass each parent's real first day of benefit.

Verification (2026-12-07): `npm run test:coverage` -> 53 pass, 0 fail; `js/engine/` coverage 99.6 % lines, 98.1 % branches. All 15 named cases are present, with totals matching NAV's published tables (49w / 61w1d, twins 66w / 82w2d, triplets 95w / 118w4d, father-only 30+10 and 42w1d+10 weeks) and NAV's worked example for employee plus self-employed income.

## Phase 4: Engine: plan model, validator, pay and tax
Status: Complete

- [x] `js/engine/plan.js`: a plan is a list of dated segments per parent; segment types: foreldrepenger (quota type, percentage), work (percentage), holiday, unpaid leave, omsorgspermisjon, kontantstøtte period. No segment type exists for sick leave.
- [x] `js/engine/validate.js`: reject any plan that breaks a rule: mandatory weeks, quota ownership, activity requirement, grading limits, simultaneous-leave limits, latest-use date, holiday entitlement, unpaid-leave limits, kontantstøtte age window and barnehage conflict. Each violation returns the rule id and source URL.
- [x] `js/engine/pay.js`: per-month and total household gross: NAV foreldrepenger, employer top-up, salary for worked share, feriepenger effects (including the reduced feriepenger from NAV in the following year), kontantstøtte, engangsstønad.
- [x] `js/engine/tax.js`: estimated net per parent per income year from `tax.json`; output flagged `estimate: true`.
- [x] `js/engine/daysoff.js`: count days at home per parent and for the household, split into paid by NAV, paid holiday, public holidays and unpaid; count days with both parents home.
- [x] `js/engine/explain.js`: turn a plan into ordered lines "what, when, how much, which rule, source URL" plus a checklist of what to apply for at NAV and what to agree with the employer.
- [x] Unit tests: one valid and one invalid plan per validator rule; pay tests cross-checked against worked examples from nav.no where available.

### Verification Plan
- `npm test` exits 0, including a test asserting `Object.keys(SEGMENT_TYPES)` contains no sick-leave type.
- A property test (`tests/engine/validate.property.test.mjs`, 1 000 random plans from a seeded generator) asserts: every plan the validator accepts uses no more weeks than the quota and every explain line has a rule id and a source URL.
- Coverage for `js/engine/` stays at or above 90%.

### Phase Summary
Done 2026-12-07. New modules in `js/engine/`:
- `plan.js`: the plan model, `createContext(household, rules)` (entitlement, both quotas, public-holiday lookup; build it once per household), `timeline(plan, from, to)`.
- `validate.js`: `validatePlan(plan, ctx)` returns `{ ok, violations: [{ code, ruleId, sourceUrl, ... }], usage }`; also `kontantstotteWindow(ctx)` and `holidayAllowance(ctx, parent)`.
- `pay.js`: `computePay(plan, ctx, { fromYear, toYear })` returns gross, estimated net, per-parent and per-month figures over whole calendar years.
- `tax.js`: `estimateTax(income, { year, selfEmployedOnly, taxZone }, rules)`.
- `daysoff.js`: `countDaysOff(plan, ctx, { from, to })`.
- `explain.js`: `explainPlan(plan, ctx)` returns `{ lines, checklist }`, each item citing rules with links.

**Plan shape:** `{ rate: "full" | "reduced", segments: [{ parent: "mother" | "partner", type, from, to, bucket?, benefitPercent? }], kontantstotteMonths?: ["YYYY-MM"] }`. Dates are inclusive. Segment types are `benefit`, `holiday`, `unpaidLeave`, `careLeave`; a weekday with no segment is a working day. There is no "work" segment (part-time work is a benefit segment below 100 %) and kontantstøtte is a list of months on the plan, not a segment. No sick-leave type exists and unknown types are rejected.

**New input:** `parents[].activityPercent` (0 to 100): the share of full time the parent works or studies when not on leave. For the mother it decides the activity requirement. Default 100 when she is entitled, 0 when she is not (so a father-only household must state it to use the days with activity requirement).

**New rule in the data:** `kontantstotte.adoptedChildren` (seven months from the month after the full-rate period would end), quote verified live.

**Modelling choices (the UI should show the ones marked as notes):**
- Pay is counted over whole calendar years so plans compare on equal terms and tax can be estimated per income year. Phase 5 must use the same years for every candidate.
- A holiday day is paid like a working day. Salary the employer does not pay during leave lowers the next year's holiday pay; that loss, and the 10.2 % holiday pay from NAV for the first 12 or 15 weeks, are booked in the last year of the window.
- The employer's top-up above 6G is assumed to follow the chosen coverage rate (note `employerTopUpAssumedToFollowCoverageRate`).
- Tax: standard deductions only; years without adopted rates use the latest adopted year (`usesEarlierYearTaxRates`). The special deduction for Finnmark and Nord-Troms is not modelled, only the lower rate.
- Strict readings in the validator: holiday or unpaid leave for the mother does not count as activity; unpaid leave must start on the weekday after the parent's own leave or after the household's last benefit day; care leave must fall between two weeks before the due date and six weeks after the birth; kontantstøtte is only counted for months before barnehage starts; all benefit before the birth must be at 100 %.
- When only the partner is entitled, the running loss of days while the mother is not in activity is not modelled day by day: with no stated activity those days cannot be used at all.
- Holiday allowance defaults to 21 working days (25 virkedager) and accumulates across years, because holiday not taken during leave carries over.

Verification (2026-12-07): `npm run test:coverage` -> 79 pass, 0 fail; engine coverage 99.7 % lines, 98.3 % branches. `tests/engine/validate.test.mjs` asserts the segment types are exactly benefit, careLeave, holiday, unpaidLeave and that sickLeave, sykepenger and svangerskapspenger segments are rejected. `tests/engine/validate.property.test.mjs` (seed 20261207, 1 000 plans over six households): 225 accepted, 775 rejected; every accepted plan stayed within each bucket and the total period, and every explain line and checklist item cited an existing rule with an https link. Tax worked example for 600 000 kr on 2026 rates: 144 183 kr.

## Phase 5: Optimizer
Status: Complete

- [x] `js/engine/optimize.js`: generate candidate plans from the decision variables: 100% or 80%; split of fellesperiode; order and timing of each parent's blocks; grading percentage; simultaneous weeks; holiday placement (including around public holidays); unpaid leave weeks; kontantstøtte months until barnehage start. (See the summary for which of these are varied and which are fixed.)
- [x] Score each valid candidate on two axes: total household gross over a fixed comparison window and total days at home. (The window is the context's whole calendar years, `ctx.years`, the same for every candidate.)
- [x] Compute the Pareto frontier and expose `rank(frontier, weight)` for the slider (weight 0 = most time, 1 = most pay).
- [x] Select 3 to 5 labelled plans: most pay, most time, best balance, plus up to two distinct frontier points; drop near-duplicates.
- [x] Respect user constraints (return-to-work wishes, part-time range, equal-sharing preference) as hard filters.
- [x] Keep a full run under 500 ms on a mid-range phone: prune dominated branches and run in a Web Worker (`js/app/optimizer.worker.js`).
- [x] Unit tests: frontier contains no dominated plan; every returned plan passes `validate`; results are deterministic for the same input.

### Verification Plan
- `npm test` exits 0 for `tests/engine/optimize.test.mjs`.
- `node scripts/bench-optimize.mjs` prints a median run time under 500 ms across the fixture households (Node on the CI runner as a proxy).
- A test asserts that for each fixture household the "most pay" plan has gross at or above every other returned plan and "most time" has days at or above every other.

### Verification Results (2026-12-07)
- `npm run test:coverage`: 137 tests pass, 0 fail; engine coverage 99.8 % lines, 97.1 % branches (`optimize.js` 99.7 % / 96.2 %).
- `node scripts/bench-optimize.mjs` (`npm run bench`, also a CI step): slowest household median 177 ms on the development machine (two parents both with part-time options, 414 valid plans); the plain two-parent household 42 ms. Limit 500 ms. No phone was measured; Node is the proxy the plan names.
- The per-household test "one to five labelled picks, most pay and most time at the ends" passes for all 12 fixture households.
- `npm run test:e2e`: 6 pass (mobile and desktop), including the worker returning five labelled picks in a real browser under the CSP with no cross-origin request.
- `npm run validate:data`, `npm run check:sources`, actionlint: pass.

### Phase Summary
**What was built.** `js/engine/optimize.js` exports `optimize(ctx, { rankBy: 'gross'|'net', equalSharing })` returning `{ case, rankBy, years, window, stats, frontier, picks, warnings }`; `buildPlan(ctx, recipe)`; `paretoFrontier`; `rank(frontier, weight)`; `selectPlans(frontier)`. Each candidate is `{ recipe, plan, money, time, pay, daysOff, costVersusWorking }`. Pick labels: `mostPay`, `morePay`, `bestBalance`, `moreTime`, `mostTime` (the interface translates them). `js/app/optimizer.worker.js` is a module worker: send `{ id, household, options }`, receive `{ id, ok, result }` or `{ id, ok: false, error }`; it validates the household first and fetches only `data/rules/*.json`.

**What the optimizer varies.** Coverage rate (100/80 %); the mother's share of the shared period (1, 0.75, 0.5, 0.25, 0); each parent's benefit percentage for the flexible part (100, plus 80/60/50/40 inside the part-time range the parent stated); the partner around the birth (nothing, two weeks of quota at the same time as the mother, or two weeks of omsorgspermisjon); holiday after each parent's leave; unpaid leave of 0, 4, 13 or 26 weeks per parent; kontantstøtte months (before the stated barnehage start, or otherwise the months in which a parent is at home at least half the weekdays).

**What it does not vary (limits to know about).** The order is always the mother first and the partner straight after. Each parent's leave is one continuous run: no postponement gaps, no splitting into several blocks, no simultaneous leave other than the two weeks around the birth. Holiday is always the full yearly allowance placed directly after the benefit (public holidays inside it do not use holiday days). Holiday is treated as free time at home, so the no-holiday variant is only tried when a parent has a return-to-work wish. Manual adjustment in Phase 6 is where a user moves away from these shapes; the validator, not the optimizer, is what guarantees a plan is allowed.

**Key decisions.**
- Every candidate goes through `validatePlan`; the optimizer has no rule knowledge of its own beyond building sensible shapes. Return-to-work wishes are checked before validation; an impossible wish gives an empty result, never a plan that ignores it.
- Two stages: all combinations without unpaid leave, then unpaid leave added only to (at most 12 evenly spaced) plans on the frontier.
- Time score = weekdays at home through the plan, summed over the parents (graded days count by share); public holidays on ordinary working days are left out because they are the same for every plan.
- `costVersusWorking` = what the household gives up compared with both working throughout, excluding kontantstøtte and engangsstønad.
- Picks are chosen by position along the frontier (0, 0.25, balance, 0.75, 1); picks closer than 0.1 to one another are dropped, so some households get fewer than five.

**Engine change made for speed (affects Phases 3 and 4 code).** The first version took 1.5 s to 13 s. The engine now uses a calendar computed once per household: `createCalendar` in `dates.js`; `createContext` returns `years`, `window`, `cal`, `marks` and a memoised `basisFor(parent, startDate)`. `timeline`, `planSpan` and `awayShare` in `plan.js` were removed and replaced by `layout(plan, cal)`, `segmentWeekdays(seg, cal)` and `benefitDaysUsed(seg, cal)`. `computePay(plan, ctx, years = ctx.years)` and `countDaysOff(plan, ctx, range = ctx.window)` must stay inside the planning window (they throw otherwise). `validatePlan` returns `outsidePlanningWindow` for a segment outside the calendar. `tax.js` gained `taxEstimator(options, rules)` (rates looked up once); `estimateTax` is unchanged for callers.

**For Phase 6.** Start the worker with `new Worker(new URL('./optimizer.worker.js', import.meta.url), { type: 'module' })`. Use `rank(result.frontier, weight)` on the main thread for the slider; no new optimizer run is needed when the slider moves. Fixture households are in `tests/engine/optimize-fixtures.mjs`.

## Phase 6: Interface
Status: Complete

- [x] `css/tokens.css`: Fibr0 design tokens for dark (default) and light: colours, type scale with large tabular numerals, radii, spacing, motion. Open-licensed font, self-hosted in the repo (no font CDN).
- [x] Fibr0 logo mark as inline SVG and favicon; app name read from one constant in `js/app/config.js`.
- [x] Components in `css/components.css` and `js/app/components/`: card, pill button, segmented control, stepper, slider, bottom tab bar, sheet, toast, amount display.
- [x] Onboarding flow, one question per screen: situation, dates, each parent's income and work, employer top-up, holiday, wishes, barnehage. Number and choice inputs only.
- [x] Results view: money-versus-time slider, 3 to 5 plan cards with gross, estimated net and days off, and a compare mode for two plans.
- [x] Plan detail: week-by-week timeline for both parents (colour plus pattern and label per segment type), monthly income chart, explain lines with source links, and the NAV / employer checklist.
- [x] Manual adjust: drag a segment edge on the timeline; live re-validation with the rule shown when a change is not allowed.
- [x] Rules view: every rule value with source link and `checkedOn` date; "rules last verified" stamp in the footer.
- [x] `js/app/i18n.js` with `data/i18n/nb.json` and `en.json`; language toggle; NAV terms kept in Norwegian with English gloss; amounts formatted with `Intl.NumberFormat('nb-NO')`.
- [x] "Not NAV, not official advice" notice on results and plan detail, with a link to the NAV application.
- [x] Accessibility: keyboard operation for every control including the timeline, visible focus, WCAG AA contrast in both themes, `prefers-reduced-motion` respected, timeline has a table alternative.
- [x] Responsive from 360 px wide; bottom tab bar on mobile, side rail on desktop.
- [x] Content Security Policy meta tag: `default-src 'self'`; no inline scripts, no external requests.

### Verification Plan
- `npm run test:e2e` exits 0 with Playwright tests that: complete onboarding for three fixture households; move the slider and see the top plan change; open a plan and find a source link on every explain line; switch language and find no untranslated key (`[missing:`) in the DOM; run at 360x740 and 1440x900.
- `@axe-core/playwright` scan of each view reports 0 serious or critical violations in both themes.
- A Playwright test records all network requests during a full session and asserts every request is same-origin.
- `node scripts/check-i18n.mjs` prints `nb and en have identical key sets`.
- A test greps `index.html`, `js/` and `data/i18n/` for input names matching `fnr|fodselsnummer|personnummer|phone|telefon|email|epost|address|adresse|name="name"` and expects no match.

### Verification Results (2026-12-07)
- `npm run test:e2e`: 36 pass (18 tests at 360x740 and at 1440x900). They complete the questions for three households (two parents at birth; mother alone; adoption with part-time and a self-employed partner), move the slider and see the top plan change, open a plan and find an official link on every explain line and to-do item, switch language and find no `[missing:` in any view or question screen, and check that no view is wider than the screen.
- `@axe-core/playwright`: 0 serious or critical violations in dark and in light theme on the plans view, the plan view (normal, adjusting, and showing a rule violation), the rules view and the first six question screens.
- Same-origin: a full session (questions, plan, rules, theme and language switch) makes no request to another origin.
- `node scripts/check-i18n.mjs` (`npm run check:i18n`, also a CI step): `nb and en have identical key sets (307 keys); every key the app uses has a text`.
- `npm run test:coverage`: 141 tests pass; engine coverage unchanged (99.8 % lines).
- Chart and timeline colours were run through a palette validator against both surfaces (colour-blind separation and contrast pass; three light-theme colours are under 3:1 against white, which is why the chart has a legend, a readout and a table).
- Looked at screenshots of every main view at both sizes and in both themes (`node tests/e2e/with-server.mjs tests/e2e/screens.mjs <dir>`). Not done: testing on a real phone or with a screen reader.

### Phase Summary
**What was built.** The whole interface, as plain ES modules with no build step:
- `css/tokens.css` (dark default, light via `data-theme="light"`), `css/base.css` (shell: top bar, bottom tab bar under 900 px, side rail from 900 px), `css/components.css`.
- `fonts/`: Inter variable (SIL Open Font License, text in `fonts/Inter-OFL.txt`), self-hosted. `favicon.svg` and the inline logo in `js/app/dom.js`.
- `js/app/main.js` (shell, hash routes `#/start`, `#/plans`, `#/plan/<frontier index>`, `#/rules`), `dom.js` (`h`, `svg`, icons), `i18n.js`, `format.js`, `store.js` (localStorage key `fibr0.state.v1`: answers, step, language, theme, slider), `model.js` (the questions and `toHousehold`), `engine.js` (loads rules once, runs the optimizer worker, caches the last result and holds manual edits).
- `js/app/views/`: `onboarding.js`, `results.js`, `plan.js`, `rules.js`, `shared.js`. `js/app/components/`: `controls.js` (button, choice cards, segmented control, stepper, amount and date inputs, amount display, notice, source links, toast, sheet), `timeline.js`, `chart.js`.
- `data/i18n/nb.json` and `en.json` (307 keys each); `scripts/check-i18n.mjs`.
- Tests: `tests/e2e/app.spec.mjs`, `tests/e2e/helpers.mjs`, `tests/app/model.test.mjs` (392 answer combinations all give a household the engine accepts).

**Key decisions.**
- Everything is built with the DOM API and styles go through the CSSOM, so the Content Security Policy stays `default-src 'self'` with no exceptions.
- The questions are data (`steps(answers)` in `model.js`): one question per screen, later screens depend on earlier answers (about 24 screens for two employed parents). Inputs are radio choices, steppers, digit-only amounts, dates and a month. There is no text field, which a test asserts.
- In a two-parent household the first parent is always the mother and the second is the father or co-mother. Two fathers are not offered because the engine returns `unsupported` for them.
- Parents without an employer get no planned holiday (`holidayDaysPerYear: 0`).
- The slider re-ranks the frontier on the main thread with `rank`; the optimizer does not run again. The slider is weight 0 (most time) to 100 (most pay), default 50.
- Manual adjustment changes only the edge that is moved (arrow keys one weekday, Page Up/Down one week, or drag). Later periods do not shift, and kontantstøtte months are not recalculated; if the change breaks a rule the figures are replaced by the violations with their official links until the plan is fixed or reset.
- Messages contain no rule figures of their own (no "six weeks", "three years"); the figure is behind the source link, so a rule change cannot leave a stale number in the text.
- The income chart groups pay into four fixed series (salary and holiday pay, foreldrepenger from NAV, employer top-up, kontantstøtte), with a legend, a keyboard and pointer readout, and a table.

**Limits to know about.**
- Manual edits live in memory only and are lost on reload; saving is Phase 7.
- The theme starts dark regardless of the device setting.
- The engine's `incomeLast12Months`, `militaryServiceInEarningPeriod`, `holidayPayPercent`, a minimum part-time percentage and an earliest return date are supported by the engine but not asked about.
- (Fixed 2026-12-07) The rules view showed structured values as JSON text. `js/app/views/rules.js` now renders figures with units, yes/no, lists, name-and-value lists and tables, with texts under `rv.*` in `data/i18n/`; `scripts/check-i18n.mjs` fails if a name, fixed value or unit in the rule data has no text.

**For Phase 7.** The answers object in `store.js` (not the engine household) is what should be exported, imported and shared; `toHousehold` rebuilds the household. Committed scenario files must contain only what `toHousehold` produces.

## Phase 6b: Improvements after the user's review (2026-12-07)
Status: Complete

Six points from the user after seeing Phase 6.

- [x] Public holidays: plans can pause foreldrepenger on public holidays that fall on weekdays, so those days do not use benefit days
- [x] Coverage rate is a question (compare both, 100 %, 80 %), and the plans page shows what belongs to the mother, the father or co-mother and both, at each rate
- [x] Period lengths and the three-year limit checked again against the official pages, and covered by tests
- [x] Leave is shown in weeks the way NAV counts (five benefit days per week), with the odd days after
- [x] Holiday days carried over from the previous year are a question and are added to what a plan may use
- [x] Reconciliation section on each plan: weeks entitled, used and left per part of the period, coverage rate, public holidays, and paid holiday year by year with what is carried in and what is left

### Verification Plan
- `npm run check:sources:live`: 0 dead links, 0 quotes not found
- `npm run test:coverage`: all pass, engine coverage above the limits
- `npm run check:i18n`, `npm run bench` (slowest median under 500 ms), `npm run test:e2e`: all pass

### Verification Results (2026-12-07)
- `npm run check:sources:live`: 115 rule values checked, 22 source pages requested, 0 dead links, 0 quotes not found.
- `npm run test:coverage`: 149 tests pass; engine coverage 98.9 % lines, 97.4 % branches.
- `npm run check:i18n`: 369 keys in each language, none missing. `npm run bench`: slowest median 162 ms.
- `npm run test:e2e`: 42 pass (21 tests at phone and desktop size), including three new ones for the entitlement table, the rate choice and the reconciliation.
- Looked at screenshots of the entitlement table and the reconciliation at 360 px and 1280 px.

### Phase Summary
**Public holidays (point 1).** The user's premise was that NAV does not count public holidays. The rule data says the opposite (`foreldrepenger.publicHolidaysUseBenefitDays`): a public holiday on a weekday inside a benefit period uses a benefit day. What is allowed is free postponement (`uttak.postponement.free`): the benefit is paused on that day and the day is taken later. So:
- A plan may split a benefit period around each red weekday (`Lane.benefit` in `js/engine/optimize.js`, recipe field `pausePublicHolidays`; helpers `pausedPublicHolidays` and `splitAtPublicHolidays` in `js/engine/plan.js`).
- This is only done for a parent who answers that the employer pays ordinary salary on public holidays (`paidOnPublicHolidays`), because the employer has no duty to pay when the benefit is paused. Never in the mother's reserved weeks after birth.
- Household pay over the period is the same with and without the pauses; the gain is one more day at home per paused holiday. `daysOff.planDays` counts it.
- The explanation has a line listing the paused dates with both sources, and two checklist items (enter the pauses in the NAV application; have the employer confirm salary on those days).

**Coverage rate (point 2).** New question `rate` (`both`, `full`, `reduced`), passed to the optimizer as `options.rates` through `optionsFor(answers)` in `js/app/model.js`. The plans page has a table `#entitlement` with each part of the period, who it belongs to and the weeks at each rate considered.

**Period lengths (point 3).** Confirmed against the live pages, no change to the rule data: birth 245 benefit days (49 weeks) at 100 % and 306 (61 weeks and 1 day) at 80 %; adoption 230 and 291; each quota 75 and 95; shared part 80 and 101; 15 days before birth; everything must be taken within three years of the birth or takeover. `tests/engine/improvements.test.mjs` asserts these and the last date.

**Weeks (point 4).** `weeks(days)` in `js/app/format.js` gives "49 uker" or "61 uker og 1 dag". Used in the plan cards, the compare table, the explanation lines and the reconciliation.

**Carried-over holiday (point 5).** New question `carryOver` per employed parent (`holidayDaysCarriedOver`, 0 to 30 in the interface, up to 40 in the engine). The validator's holiday limit is carried-over days plus the yearly allowance times the years the plan spans.

**Reconciliation (point 6).** `js/engine/reconcile.js` (`reconcilePlan(plan, ctx)`), shown by `js/app/views/plan.js` as section `#reconciliation` with tables `#recon-quota`, `#recon-parents` and `#recon-holiday`. Everything is counted from the plan.

**Other changes.** The timeline joins periods that are only separated by public-holiday pauses into one block (one pair of handles), and splits them again when a handle is moved. `store.js` merges new default answers into saved ones, so answers saved before this change still load.

**Limits to know about.**
- The holiday table knows only the holiday inside the plan. Days not used in the plan are shown as left for the next year and keep adding up, although the law limits what can be carried over; a note under the table says so with the sources. Holiday taken outside the plan is not known.
- Carried-over days are not tied to a year: the validator checks the total over the plan, not year by year.
- The pauses assume fixed monthly salary on public holidays; the app asks, but cannot check it.

## Phase 6c: Second round of improvements after review (2026-12-07)
Status: Complete

Five points from the user.

- [x] Net yearly salary next to gross salary
- [x] The total amount made clear (it "did not make sense")
- [x] Make clear that the weeks are a fixed amount and the three years are only the window
- [x] Other benefits from the tax authorities and others, from official pages
- [x] Rules page with search, filters and navigation that follows the choices

### Verification Plan
- `npm run check:sources:live`: 0 dead links, 0 quotes not found
- `npm run validate:data`, `npm run check:i18n`, `npm run bench`, `npm run test:coverage`, `npm run test:e2e`: all pass

### Verification Results (2026-12-07)
- `npm run check:sources:live`: 133 rule values checked, 30 source pages requested, 0 dead links, 0 quotes not found.
- `npm run validate:data`: 11 data files valid. `npm run check:i18n`: 544 keys in each language.
- `npm run test:coverage`: 152 tests pass; engine coverage 98.9 % lines, 97.2 % branches. `npm run bench`: slowest median 151 ms.
- `npm run test:e2e`: 48 pass (24 tests at phone and desktop size).
- Looked at screenshots of the plans page, the plan figures and the rules page at 360 px and 1280 px.

### Phase Summary
**Net salary (point 1).** The income question shows the yearly income after estimated tax, per year and per month, as the amount is typed (`#net-hint` in `js/app/views/onboarding.js`). The plans page has a table `#salary` per parent: before tax per year, after tax per year, after tax per month (`ordinarySalary` in `js/app/views/shared.js`). Every plan shows before tax and after tax side by side.

**The total (point 2).** The cause: amounts were summed over the optimizer's whole window, five calendar years for a typical household, so most of the total was ordinary salary in years without leave. Now:
- Amounts are shown only for the calendar years in which any suggested plan has leave (`yearsCovering` and `payOver` in `shared.js`); the optimizer's ranking is unchanged, since the other years are the same in every plan.
- A sentence says exactly what the amount is and for which months (`#total-explained`).
- Each plan shows the average per month after tax and the cost against full work after tax.
- The plan page has a table `#income-years`: each year before tax, after tax, the same year in full work, and the difference.

**Fixed weeks, three-year window (point 3).** The plans page states the weeks as a fixed amount at each coverage rate and says that the deadline gives no more weeks, only the latest date. A bar per rate shows the benefit weeks against the weeks until the deadline (`#entitle-fixed`, `#window-bars`).

**Other benefits (point 4).** New rule file `data/rules/stotte.json` (18 values from nav.no, skatteetaten.no and udir.no, all quotes checked live) and `js/engine/benefits.js` (`otherBenefits(ctx)`). The plans page lists what applies to the household (`#other-benefits`): barnetrygd, utvidet barnetrygd and overgangsstønad for a parent alone, foreldrefradrag with its highest tax value, omsorgsopptjening (and which parent it matters for), the barnehage price rules, and the tax card. They are the same in every plan and are not part of the plan totals.
- Found during the research: særfradrag for enslige forsørgere no longer exists; overgangsstønad for new cases is limited to a youngest child under 14 months; no barnetrygd rate for 2027 was published, so the current one is shown.
- The quote checker (`scripts/lib/rule-files.mjs`) now decodes named letters such as `&aring;`, which udir.no uses.

**Rules page (point 5).** `js/app/views/rules.js`: a search field (all words must match; searches names in both languages, ids, values and quotes), filter chips for topic, kind of value and source, each with the number of rules it would give with the other filters as they are, and a switch for "only rules used in my plans". Rules are collapsed to name and value and open on press; a short result list opens by itself. `#/rules/<rule id>` goes straight to one rule. The filters are kept in memory while moving between views.

**Limits to know about.**
- The other benefits are information only: eligibility is not checked beyond household type, number of children, tax zone and income.
- Foreldrefradrag is shown with the latest adopted limits when the year's limits are not adopted.
- The net figures are estimates with the standard deductions, as before.

## Phase 7: Rename to Vugge and country packs
Status: Complete

- [x] Brand: `APP_NAME = 'Vugge'`, `COMPANY_NAME = 'fibr0'`, `COMPANY_URL` in `js/app/config.js`; footer "Vugge by fibr0" (translated, link with `rel="noopener noreferrer"`); new cradle mark in `js/app/dom.js` and `favicon.svg`; `<title>`, README, `package.json` name `vugge`.
- [x] Domain: root `CNAME` (`vugge.fibr0.com`) copied into `_site` by `deploy.yml`; README section "Domain" with the owner's DNS, Pages and repository-rename steps.
- [x] Rule data per country: `data/rules/*.json` moved to `data/rules/no/`; `sources.json` generated per country; every script and test loader works per registered country.
- [x] Engine split: `js/engine/core/` (country-neutral `rules.js`, `dates.js`), `js/engine/no/` (the Norwegian modules and the pack `index.js`), registry `js/engine/countries.js`. App and worker go through the registry by `household.country`.
- [x] Household `country` (`'NO'`; missing means NO; unknown is rejected with `unknownCountry`).
- [x] Onboarding starts with the country: Norway selectable; Finland, Sweden, Denmark, Iceland shown but disabled with "coming soon".
- [x] Languages nb, en, fi, sv; `check:i18n` enforces identical key sets for all four; locale per language; amounts in the country's currency.
- [x] Storage key `vugge.state.v1`, with a one-time move from `fibr0.state.v1`.
- [x] Tests: core must not import from a pack; registry tests; migration e2e test; existing tests updated for the name, the country step and the currency format.

### Verification Plan
- `npm run validate:data`, `npm run check:sources`, `npm run check:i18n`, `npm run test:coverage` (thresholds 90 % lines, 80 % branches over `js/engine/**`), `npm run bench`, `npm run test:e2e` (including the axe scans): all pass. Optimizer figures unchanged (bench and engine tests unchanged).

### Verification Results (2026-12-08)
- `npm run validate:data`: 11 data file(s) valid.
- `npm run check:sources`: 133 rule values checked, 0 rules without source; data/rules/no/sources.json is up to date (30 pages).
- `npm run check:i18n`: nb, en, fi and sv have identical key sets (686 keys); every key the app uses has a text.
- `npm run test:coverage`: 172 tests pass, 0 fail; all files 99.05 % lines, 96.52 % branches.
- `npm run bench`: slowest median 135 ms (limit 500 ms).
- `npm run test:e2e`: 62 pass (31 tests at phone and desktop size), including both axe scans.

### Phase Summary
**What moved where.**
- `data/rules/*.json` → `data/rules/no/` (incl. the generated `sources.json`). Scripts (`validate-data`, `build-sources`, `check-sources`, `check-i18n`, `bench-optimize`, `scripts/lib/rule-files.mjs`) and `tests/engine/helpers.mjs` iterate `Object.values(COUNTRIES)` and read `data/rules/<code>/<ruleFiles>`; folders of unregistered countries (such as a `data/rules/fi/` in progress) are ignored.
- `js/engine/rules.js`, `dates.js` → `js/engine/core/`. `core/rules.js` no longer has a global `RULE_FILES`; `loadRules(readJson, names)` takes the names from the pack. A test (`tests/engine/countries.test.mjs`) fails if any file in `core/` imports from a pack folder.
- All other engine modules → `js/engine/no/`; `js/engine/no/index.js` exports the pack `NO`.
- The plan file was renamed from `plans/fibr0-parental-leave-optimizer.md` to `plans/vugge.md`.

**Registry interface** (`js/engine/countries.js`): `COUNTRIES` (frozen, `{ NO }`), `DEFAULT_COUNTRY = 'NO'`, `isCountry(id)`, `countryOf(household)` (missing → `'NO'`), `countryPack(id)` (throws `RuleError('unknownCountry')`), `validateHousehold(household)` (unknown country → `{ ok: false, errors: [{ path: 'country', code: 'unknownCountry' }] }`, else the pack's own), `rulePath(id, name)` → `data/rules/<code>/<name>.json`, `loadCountryRules(id, readJson)` → `{ pack, files, rules }`.

A pack is `{ id, code, currency, ruleFiles, benefitWeekdays, createRules, validateHousehold, eventDate, createContext, optimize, rank, validatePlan, explainPlan, reconcilePlan, otherBenefits, computePay, countDaysOff, estimateTax, incomeDates, incomeBetween, benefitSpans, expectedKindergartenStart, defaultStartDate, assessEntitlement, quotaFor, segmentWeekdays, pausedPublicHolidays, splitAtPublicHolidays }`. NO: `code 'no'`, `currency 'NOK'`, `benefitWeekdays [1,2,3,4,5]`. A new country adds `js/engine/<code>/index.js` with the same shape, its rule files in `data/rules/<code>/`, and one line in `COUNTRIES`; then `COUNTRY_CHOICES` in `js/app/model.js` enables it automatically (an option is disabled while `isCountry` is false). The interface views still assume Norwegian concepts (quotas, barnehage, NAV); a new pack must either provide the same helpers or the views must branch on the pack.

**App.** `js/app/engine.js` picks the pack from `state.answers.country` and caches loaded rules per country; the worker (`js/app/optimizer.worker.js`) uses `countryPack(household.country)` and `loadCountryRules`. `js/app/model.js`: `COUNTRY_CHOICES = ['NO','FI','SE','DK','IS']`, first step `country`, `choice(path, values, disabled)`, `toHousehold` passes `country`. Disabled choices are styled in `css/components.css` without opacity (axe contrast) and show `opt.country.soon`.

**Formatting.** `js/app/format.js`: `locale()` maps nb→nb-NO, en→en-GB, fi→fi-FI, sv→sv-FI; `kr(n)` formats in the current country's currency with `Intl` (narrow symbol, no decimals; nb shows `600 000 kr` with no-break spaces); `currencySymbol()` is used wherever a unit was written as "kr". Source quotes keep `lang="nb"`.

**Storage.** `js/app/store.js` uses `vugge.state.v1`. On load, if it is absent and `fibr0.state.v1` exists, the old state is copied with `answers.country = 'NO'` and `step`/`reached` + 1 (the country question was added in front), and the old key is removed. An unknown saved country falls back to NO.

**Languages.** `data/i18n/fi.json` and `sv.json` (Finland-Swedish) have the same 686 keys as nb/en; NAV terms stay Norwegian with a gloss. On a 360 px phone the topbar's language buttons are narrower (`css/base.css`) so four fit.

**Left for later.** Finland pack (another agent is preparing `data/rules/fi/`); removing the public save (done in Phase 8); the GitHub repository rename and DNS/Pages settings are the owner's (see README "Domain").

## Phase 7 (old): Saving and sharing
Status: Superseded: public save dropped (2026-12-24), see Phase 8 and Phase 9.

The public save (issue template, workflow, script, rate limit, `?s=<id>`) will not be built; the local items moved to Phase 9.

## Phase 8: Provable privacy
Status: Complete

Goal: make "Nothing you type ever leaves your device" provable, and enforced by CI.

- [x] Public save removed everywhere: `data/scenarios/` and `.github/ISSUE_TEMPLATE/` deleted, the `data/scenarios` target removed from `scripts/validate-data.mjs`, README text and layout row replaced, the old "Saving and sharing" phase marked superseded.
- [x] Zero fetch: `scripts/build-modules.mjs` (library `scripts/lib/site-files.mjs`) generates `js/generated/rules-<code>.js` (default export = the country's rule files in `ruleFiles` order, named export `checkedOn`) for each registered country, `js/generated/i18n-<lang>.js` for each language, and `js/generated/precache.js`. `--check` exits 1 on drift; `--verify-site <dir>` checks an assembled site. `npm run build:modules`; `check:sources` runs `--check`; CI and deploy run it as their own step.
- [x] `js/app/engine.js`, `js/app/optimizer.worker.js` (both via `js/app/modules.js`) and `js/app/i18n.js` load data with `import()`. No `fetch(` in `js/`; only `sw.js` fetches.
- [x] CSP meta in `index.html`: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'none'; worker-src 'self'; manifest-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'`, plus `<meta name="referrer" content="no-referrer">`. Dynamic `import()`, the module worker and the service worker all work under it in Chromium.
- [x] PWA: `manifest.webmanifest`, icons (`icons/icon-192.png`, `icon-512.png`, `maskable-512.png`, `apple-touch-icon.png`) rendered from `favicon.svg` by `scripts/make-icons.mjs` (`npm run make:icons`), `sw.js` precaching `js/generated/precache.js`, registered from `js/app/main.js`. Works in airplane mode after the first visit.
- [x] Deploy copies `sw.js`, `manifest.webmanifest` and `icons/`, no longer copies `data/`, and verifies that `_site` holds exactly the precache list.
- [x] View `#/privacy` ("Verify it yourself", footer link `#privacy-link`) in nb/en/fi/sv: files loaded, the CSP in force, what is stored (each localStorage key, the offline copy), what the host sees, how to check, and "Delete everything on this device".
- [x] Tests: `tests/e2e/privacy.spec.mjs` (journey with request recording, offline reload, delete-everything, axe on the view), `tests/engine/privacy-static.test.mjs` (static scan with allowlist, exact CSP), `tests/engine/generated-modules.test.mjs` (modules deep-equal the JSON, no drift, precache list contents), `scaffold.test.mjs` asserts `connect-src 'none'`.
- [x] README "Privacy" section; `scripts/serve.mjs` serves `.webmanifest` and `.txt`.

### Verification Plan
- `npm run build:modules -- --check`, `npm run validate:data`, `npm run check:sources`, `npm run check:i18n`, `npm run test:coverage`, `npm run bench`, `npm run test:e2e` (including the privacy spec and the axe scans): all pass. Screenshots of `#/privacy` at 360×740 and 1440×900 in both themes look right (`node tests/e2e/with-server.mjs tests/e2e/screens.mjs <dir>` writes `*-5-privacy.png`).

### Verification Results (2026-12-24)
- `npm run build:modules -- --check`: js/generated is up to date (6 modules, 65 site files, version ad31d329ed489574).
- `npm run validate:data`: 11 data file(s) valid.
- `npm run check:sources`: 133 rule values checked, 0 rules without source; data/rules/no/sources.json is up to date (30 pages); js/generated is up to date.
- `npm run check:i18n`: nb, en, fi and sv have identical key sets (737 keys); every key the app uses has a text.
- `npm run test:coverage`: 183 tests pass, 0 fail; all files 99.05 % lines, 96.52 % branches.
- `npm run bench`: slowest median 133 ms (limit 500 ms).
- `npm run test:e2e`: 70 pass (35 tests at phone and desktop size), including the privacy spec and all axe scans. The privacy spec also passed 5 times in a row (`--repeat-each=5`, 40/40).
- Screenshots of the privacy view checked at 360×740 and 1440×900, dark and light; the file list stacks the kind under the path below 560 px.

### Phase Summary
**Generated modules.** `scripts/lib/site-files.mjs` is the single source: `dataModules()` (rules per registered country, read in `pack.ruleFiles` order, `checkedOn` = newest `checkedOn` of any rule version; i18n per language in `LANGUAGES`), `siteFiles()` (root files `index.html`, `manifest.webmanifest`, `favicon.svg`, `sw.js` plus every file with a served extension in `css/`, `js/`, `fonts/`, `icons/`), `siteVersion()` (sha256 over path + content with CRLF normalised, 16 hex; `precache.js` itself excluded), `buildAll()`. Only registered countries are processed (`data/rules/fi/` is ignored until `FI` is in `COUNTRIES`). Generated files are written with LF; `--check` normalises CRLF (git `autocrlf`). **Any change to a served file changes the version, so run `npm run build:modules` after editing css/js/icons/index.html/sw.js/manifest or data, or CI fails.** Node tests still read JSON from disk (`tests/engine/helpers.mjs`); `loadCountryRules`/`rulePath` in the registry are kept for them.

**Site contents.** The site is exactly `precache.js`'s list plus `CNAME` and `.nojekyll`; `data/` is no longer deployed. Deploy runs `build-modules --check`, assembles `_site`, then `build-modules --verify-site _site`.

**CSP.** Meta tag only (GitHub Pages cannot set headers), so it does not cover the dedicated worker or the service worker; the static scan covers those. All styles go through CSSOM (`style.setProperty`), which `style-src 'self'` allows. The latin Inter font is preloaded (`<link rel="preload" … crossorigin>`) so no font request happens after load; every text in the app is inside its unicode range, so the latin-ext font is never requested.

**Service worker** (`sw.js`, classic script). `importScripts('js/generated/precache.js')` → `self.VUGGE_PRECACHE = { version, files }`; cache `vugge-<version>`. Install: `cache.addAll` of every listed URL with `cache: 'reload'`. Activate: delete every other cache. Fetch: only same-origin GET without a query string, only listed URLs (a navigation to the scope root maps to `index.html`), cache-first with network fallback; anything else is not handled at all, and nothing outside the list is ever cached. No `skipWaiting` on install and no `clients.claim`: on start, `main.js` (`takeNewVersion`) posts `'activate'` to a waiting worker when the page is controlled, waits up to 3 s for `controllerchange` and reloads once; `keepOfflineCopy` registers `sw.js` (`updateViaCache: 'none'`) after the app is ready. Registration only when `'serviceWorker' in navigator` and the protocol is http(s).

**Privacy view** (`js/app/views/privacy.js`). Files from `performance` navigation + resource entries (path only for same origin; a foreign entry would show a critical notice); CSP read from the meta tag; storage from `localStorage` (descriptions: `vugge.state.v1` → `privacy.stored.state`, other `vugge.*`/`fibr0.state.v1` → `privacy.stored.old`, else `privacy.stored.unknown`) and `caches`. A new storage key needs a text in `STORED` and in all four languages. Delete: confirmation sheet → `location.replace('#/start')` → remove `vugge.*` and `fibr0.state.v1` → unregister service workers → delete caches → `location.reload()`. Links: `SOURCE_URL` and `PRIVACY_TEST_URL` in `js/app/config.js` (update them when the repository is renamed).

**Privacy e2e test design** (`tests/e2e/privacy.spec.mjs`). `context.on('request')` records page, dedicated-worker and service-worker requests (`request.serviceWorker()`). A `phase` flag is `'load'` until the app is ready, `navigator.serviceWorker.ready` resolved and the network is idle, then `'use'`. Fails on: another origin, a method other than GET, a query string, a request body, a path not in `['/', ...precache files]`, or in the `'use'` phase anything but a `script` (module) request. `data:`/`blob:` are ignored (no network). CSP violations come from an init script (`securitypolicyviolation` → exposed binding). Also asserts no cookies, only `vugge.` localStorage keys, no IndexedDB databases, that the worker and `rules-no.js` were requested, and that reload in airplane mode (`context.setOffline(true)`) renders the plans.

**Static scan allowlist** (`tests/engine/privacy-static.test.mjs`, exported `scan` and `NAVIGATION_ALLOWLIST`). Over `js/**` (except `js/generated/`) and `sw.js`, line by line, code and comments: banned `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `EventSource`, `document.cookie`, `indexedDB`, `<form`, `window.open(`/bare `open(`, `opener|parent|top.postMessage`; `fetch(`/`importScripts(` only in `sw.js`; `import(` only with a relative specifier. Navigation sinks (`location =`, `location.<part> =`, `location.assign/replace(`, `.href =`, `.src =`, `.action =`, `.ping =`) only on lines matching the allowlist: `js/app/main.js` `location.replace(<cond> ? '#/x' : '#/y');`, `js/app/views/onboarding.js` `location.hash = '#/x';`, `js/app/views/privacy.js` `location.replace('#/x');`, and anything in the future `js/app/handoff/nav.js` (external links to official services; still under `connect-src 'none'`). Links in the DOM are built with `h('a', { href })`, which the scan does not treat as a sink.

**Renumbering.** The old "Phase 7: Saving and sharing" is superseded; its local items (export/import, share link in the URL fragment) are Phase 9. The old Phase 8 (rule check) is now Phase 10 and the old Phase 9 (hardening) is Phase 11.

## Phase 9: Local export, import and share link
Status: Complete

- [x] Export and import a scenario as a JSON file (numbers, dates and enums only; no string fields other than enums), validated before use. Import reads a local file with `FileReader`; nothing is uploaded.
- [x] Share link: the answers compressed into the URL fragment (after `#`, never sent to a server). Must keep the privacy spec green: no query string, no request.

### Verification Plan
- Playwright: export then import reproduces identical results; a share link opened in a fresh context reproduces the plan; `tests/e2e/privacy.spec.mjs` still passes.

### Phase Summary
- Scenarios keep answers, selected plan, manual edits and the chosen kindergarten date. A schema validates files and links before use; existing scenarios without the kindergarten field remain valid. Saved plans, comparison and QR sharing are local.
- Verified 2026-12-24: 260 unit/integration tests and 82 Chromium browser tests passed. Generated-module, data, source and translation checks passed; the slowest optimizer benchmark median was 139 ms (limit 500 ms). Browser tests cover export/import with manual edits and a changed kindergarten date, a fresh-context share link, offline/privacy behavior and accessibility.
- Finland's engine and tests remain installed, but the questionnaire and scenario opening are gated until its user-facing integration is ready. Existing unavailable-country saved scenarios remain downloadable. Rule-value labels were added in all four languages; have Finnish terminology reviewed before enabling Finland.
- If raw deflate is unavailable, link creation offers a local file instead and link opening explains the limitation. Browser automation covers Chromium mobile and desktop viewports; other browser engines have not been verified.

## Phase 10: Scheduled rule checks with human approval
Status: Complete

- [x] Extend `scripts/check-rules.mjs` beyond G and the standard kindergarten maximum. `data/rules/no/quoted-values.json` lists 42 important rules whose stored numbers must be written in their source quote; the live run reports them as `values-in-quote`, and a unit test compares stored numbers with quotes on every change. The other rules keep quote-only checks (user decision, 2026-12-24).
- [x] Weekly checks plus daily checks from 20 April to 20 May and through December and January, and manual dispatch. The workflow can read contents and update a single review issue. It cannot change data or deploy.
- [x] The site shows a localized banner when any rule's `checkedOn` is older than 45 days.
- [x] Recorded fixtures exercise unchanged values, changes within and outside bounds, absent or ambiguous extraction, and unavailable sources.

### Verification Plan
- Run `node --test tests/scripts/check-rules.test.mjs` to verify extraction and the read-only review report.
- Run `node scripts/check-rules.mjs --dry-run` against official sources. A `quote-present` row does not establish that the current value or applicability is correct.
- `actionlint` (binary from the rhysd/actionlint release) passes.

### Phase Summary
- Live run 2026-12-24: 151 rule versions; 2 `unchanged` (extracted), 54 `values-in-quote`, 95 `quote-present`, 0 `needs-review`. The 56 checked versions record `checkedOn` 2026-12-24.
- Quote-only rules are accepted for 1.0: their quotes are on the official pages, but a changed meaning or date that keeps the same wording would not be detected.

## Phase 11: Hardening and release readiness
Status: Complete

- [x] Review the important rules against their source pages; the review date is recorded in each version's `checkedOn` and in `sources.json`. The remaining rules are checked by quote (user decision, 2026-12-24).
- [x] `tests/engine/no-release.test.mjs` checks quotas and gross totals for the supported households. Two-father pathways are out of scope for 1.0 (user decision, 2026-12-24); see the Roadmap.
- [x] Shared-period split chosen by the parents (whole weeks, optional `sharedMode`/`partnerSharedWeeks` answers), and joint time off: weeks together on every plan and a "Most time together" plan using simultaneous leave from week 7, holiday together and unpaid leave together (user decision, 2026-12-24). Quota transfers on illness or similar grounds are not planned.
- [x] Ethics regression checks: reject prohibited absence segments, require rule references for generated explanations, and verify recommendations honor disclosed leave choices without changing household inputs.
- [x] Configure Lighthouse CI with mobile budgets of 90 for performance, accessibility and best practices.
- [x] Configure Dependabot for GitHub Actions and npm dev dependencies; pin actions to commit SHAs.
- [x] Add `SECURITY.md` and Pages deployment and rollback instructions in the README.
- [x] Write the Final Recap and the Deployment Plan in this file.

### Verification Plan
- `npm run validate:data && npm test && npm run test:e2e` exits 0.
- `npx --yes @lhci/cli autorun` meets the three budgets.
- `node scripts/check-sources.mjs --links` prints `0 dead links`.
- Check that generated plans contain no prohibited absence segments, cite the rules behind their explanations and honor the household's disclosed choices.

### Phase Summary
- Norway is released as version 1.0.0. Finland, Sweden, Denmark and Iceland are shown as "In roadmap" and cannot be chosen.
- Results are recorded in the Final Recap.

## Roadmap (after Norway 1.0)

- **Two fathers: adoption and surrogacy.** Out of scope for 1.0 by the user's decision (2026-12-24). NAV treats surrogacy followed by stepchild adoption differently from joint adoption, and the quotas, activity requirements and start dates for each need their own sourced rules, engine pathway, fixtures and questionnaire branch. Until then the engine returns `unsupported` with `twoParentsWithoutMotherRole`, and the app shows a localized roadmap message with a link to nav.no.
- **Other countries.** Finland's engine and data stay in the repository but are disabled and labelled "In roadmap", as are Sweden, Denmark and Iceland.

## Final Recap
Vugge 1.0.0 is a local-first Norwegian parental-leave planner. It runs entirely in the browser with no server, accounts or analytics. Every rule value carries an official source, a word-for-word quote and a check date.

- **Questions and plans.** A gamified questionnaire in four languages with mother and father avatars. A pot of leave days that marks the extra days a plan adds. Plans ranked from most pay to most time, plus "Most time together". Dated income, income from birth to kindergarten, and copyable tables.
- **Parents' choices.** Partial leave in decimals, unpaid leave during or after the leave, an exact split of the shared period, and overlap through simultaneous leave from week 7, holiday together and unpaid leave together. Quota transfers on illness grounds and sick leave are never planned.
- **Saving and sharing.** Local saved plans, comparison, file export and import, and share links and QR codes in the URL fragment.
- **Maintenance.** A scheduled read-only rule checker, a banner when rules are more than 45 days old, a deploy that publishes only the commit that passed CI, Dependabot, and pinned Actions.
- **Verified 2026-12-24.** 308 unit and integration tests with 93 % engine line coverage. 100 browser tests across Chromium mobile and desktop; the release flows also run on Firefox and WebKit. Lighthouse budgets met. Slowest optimizer benchmark 235 ms (limit 500 ms). 248 of 248 quotes found live, and no dead source links.
- **Not in 1.0.** Two fathers (adoption, surrogacy) and the other countries; see the Roadmap.

## Deployment Plan
1. Commit the release (version 1.0.0) on `main` and push to `origin`.
2. CI (`.github/workflows/ci.yml`) runs the data, unit, browser and Lighthouse checks. When it passes, the Pages workflow (`deploy.yml`) publishes that same commit. The repository's Pages source must be **GitHub Actions**.
3. Check that the CI and Pages runs for the commit passed. Then open the published site: answer the Norway questions, open a plan, and save and reopen it.
4. To roll back, revert the release commit in a new commit and push. CI and Pages deploy the reverted state. Never force-push `main`.
