# Vugge 2.0: planner-first redesign

Rebuild the interface around one planning tool: the timeline is the main surface, the questions
become a parameter panel at the side that recalculates the plan at once, and the money tables
move to a Details view. Driven by test-user feedback (2026-12): the app is useful but too
numbers heavy and gives too little flexibility. Norway only; engine rules and rule data are
not changed, apart from one new planning wish (the use-by date) and plan-editing helpers.

## For Future Agents
As work proceeds: mark checkboxes `- [x]` as items complete; when a phase is done,
set its status to `Complete` and write its **Phase Summary** (what was done, key
decisions, anything needed to continue with zero context); run the phase's
**Verification Plan** and record the result before moving on. When all phases are
done, fill in **Final Recap** and **Deployment Plan**.

Read first: `README.md` (how it runs, privacy rules, commands) and the decisions table and hard
constraints in `plans/vugge.md`. Those still apply in full: no build step, no runtime
dependencies, no free-text fields, nothing leaves the device, every rule value sourced, the
"not NAV" notice on every screen with figures, four languages (nb, en, fi, sv).

Working rules for this plan:
- After changing `data/` or any served file, run `npm run build:modules` (CI fails when
  `js/generated/` is stale).
- Every new text goes into all four files in `data/i18n/`; `npm run check:i18n` must pass.
- Do not commit `scratch/`, `scratch-*.mjs` or `.lighthouseci/` (untracked leftovers).
- Each phase must leave the site working, because each phase is published (see Release).
- Never push without the user's go for that phase; they check each phase locally first.
- A test that covers removed behaviour is rewritten for the new behaviour in the same phase,
  never deleted without a replacement. The privacy tests (`tests/e2e/privacy.spec.mjs`,
  `tests/engine/privacy-static.test.mjs`) must pass unchanged in intent.

## Decisions Agreed With The User (2026-12-26)

Settled. Do not reopen without the user.

| Topic | Decision |
|---|---|
| First visit | No wizard. The planner opens directly with default values and a default plan; the parameter panel adjusts it. |
| Parameters | The questions become a parameter panel: beside the timeline on wide screens, a bottom sheet behind a "Tilpass" button on phones. Every parameter recalculates at once; there is no Apply button. |
| Timeline editing | Always editable (no adjust mode). Drag period ends; tap a period to see weeks, start and stop and to change dates, type and work percentage; add, remove and split periods. |
| Rule breaks | Allowed, marked and explained: the period turns red with the reason and the rule link, plus a "Rett opp" button that moves it to the nearest allowed position. Headline figures are hidden while the plan is invalid. |
| Part-time | Set per period on the timeline ("jobber X %"). The panel only has "Foreslå planer med deltid: nei / inntil X %" with a short explanation and an example. |
| Use-by date | New parameter "Når skal all permisjonen være brukt?". Default: barnehage start (the month given, else the date the child has a right to a place). Other choices: own date, or no limit (3 years). Plans, timeline and money run from the leave start to this date. |
| Leave start | The view and the money period begin at the leave start (3 weeks before the due date), not 1 January. The weeks before birth are shown as their own labelled period with the start date. |
| Suggested plans | Chips above the timeline with new names and a one-line meaning each, and a "flere alternativer" slider for the plans in between. Picking one loads it into the timeline. |
| Plan names | "Mest tid sammen" was read as the longest leave. New names (nb): Høyest inntekt, Balansert, Lengst permisjon, Mest hjemme samtidig. |
| Income headline | Share of normal pay: household income after estimated tax from leave start to the use-by date, divided by the same household working as normal over the same dates. Kroner are in Details. |
| Numbers | The planner shows the timeline and 3-4 headline figures. All tables move to a Details view of the plan. |
| Game elements | The pot of days (Dagkrukka) moves to Details. Avatars on answers, the trail and the celebration go away with the wizard. |
| Own plans | One list, "Mine planer": every edited plan is kept on the device (up to 5), shown as chips beside the suggestions and on the tab that is "Lagret" today, where plans are compared, exported, shared and deleted. |
| Release | Phase by phase to `main` (CI then publishes to vugge.fibr0.com), but only after the user has tried the phase locally and said go (2026-12-26). |
| Usage count and rating | Considered and dropped (2026-12-26). A count of completed plans across all users, or a good / neutral / bad rating, needs a signal sent off the device, which breaks the promise that nothing leaves it. Do not add counting, rating collection or any analytics. |

### Feedback items and where they are handled

| Tester said | Handled in |
|---|---|
| Overtime hint is unclear: «uten overtid» or «overtid regner du ikke med» | Phase 1 |
| Part-time question: whole period or part of it? Explain how it is used | Phase 1 (text), Phase 2 (per period), Phase 3 (panel) |
| Say that care leave is two weeks after the birth | Phase 1 |
| Why January 2027 to December 2030? Ask when the leave should be used up | Phase 1 |
| My leave starts 3 weeks before the birth | Phase 1 (money period), Phase 2 (timeline) |
| Timeline first, income tables later; tap a period for weeks and start/stop | Phase 2, Phase 3, Phase 5 |
| Show "plan 1 gives 100 % of pay, plan 2 gives 80 % but more time" | Phase 1 (figure), Phase 4 (chips) |
| "Mest tid sammen" reads as length | Phase 4 |
| Too numbers heavy | Phase 3, Phase 5 |
| Too little flexibility | Phase 2, Phase 3, Phase 4 |

### Assumptions (made by the agent, confirmed by the user on 2026-12-26)

1. Default values on first visit: birth, two parents (mother and father), both employees,
   due date the first day of the month six months ahead, a placeholder salary for each parent
   (a round figure, labelled as an example, not taken from rule data), 25 holiday days,
   coverage "compare both". A banner says the figures are examples until the due date and
   each income have been set. Saving and sharing are offered only after that.
2. Navigation tabs become: Planlegger, Detaljer, Mine planer, Regler.
3. If no plan can use all the leave by the use-by date (for example 80 % coverage with an
   early barnehage start), the planner says so, shows the earliest date that works and offers
   to change the date or the coverage. It never silently drops leave.
4. Saved scenarios and share links from 1.0 keep opening (format version 1 is still read).
5. Text fixes ship in all four languages, with Bokmål wording as given in Phase 1.
6. `plans/vugge.md` stays as the record of 1.0; this file is the plan for 2.0.

## Target design

```
#/planner (default route)
┌ parameter panel ──────┐ ┌ planner ────────────────────────────────────────────┐
│ Barnet                │ │ chips: [Høyest inntekt] [Balansert] [Lengst] [...]  │
│  termin, født, antall │ │        [Min plan 1] [+]   flere alternativer ──o──  │
│  brukt innen, barneh. │ │ headline: 92 % av lønnen · 54 uker hjemme ·         │
│ Mor / Far / Medmor    │ │           6 uker samtidig · ferdig 14. aug. 2028    │
│  jobb, inntekt, ferie │ │ timeline (editable): mor ▇▇▇▇▇▇▇▇▇  far ▇▇▇▇        │
│ Ønsker                │ │   tap a period -> weeks, start/stop, type, jobb %   │
│  dekning, deling,     │ │ [+ periode] [Angre] [Detaljer]                       │
│  deltid, ulønnet      │ │ rule notes for this plan (only when something is    │
│ Flere valg (collapsed)│ │ wrong or needs an agreement)                         │
└───────────────────────┘ └──────────────────────────────────────────────────────┘
phone: timeline full width; "Tilpass" opens the panel as a bottom sheet.
#/details/<plan>   every table, chart, pot, reconciliation, rule lines, to-do list
#/mine             own and saved plans: compare, export, share, delete
#/rules, #/privacy unchanged
```

New and changed modules (names are binding so later phases can rely on them):

| Path | Role |
|---|---|
| `js/engine/no/edit.js` | Pure plan-editing functions (no DOM), exposed on the pack |
| `js/app/period.js` | Leave-period figures: period dates, share of normal pay, end date |
| `js/app/views/planner.js` | The planner view |
| `js/app/views/details.js` | The Details view (from today's `plan.js` and parts of `results.js`) |
| `js/app/components/panel.js` | The parameter panel and its bottom-sheet form |
| `js/app/components/timeline.js` | Rewritten as the editor |
| `js/app/components/period-sheet.js` | The sheet shown when a period is tapped |
| `js/app/plans.js` | Own plans: storage, naming, migration of `state.edits` |
| `css/planner.css` | Planner layout; `css/game.css` shrinks to what the pot needs |

## Phase 1: Use-by date, leave-period figures and text fixes
Status: Complete

Ships inside today's interface, so testers get the answers to four feedback items at once and
later phases build on the engine work.

- [x] Engine: add the option `useBy` to `optimize(ctx, options)` in `js/engine/no/optimize.js`: `'kindergarten'` (resolved with `expectedKindergartenStart(ctx)`, or the household's `barnehageStart` month when given), `'limit'` (today's behaviour) or an ISO date. Reject in `meetsWishes` any plan with a segment ending on or after the resolved date. Return the resolved date as `result.useBy = { mode, date }`.
- [x] Engine: when no plan fits, return `plans: []` and `result.useBy.earliest`: the day after the earliest last-leave-day among the plans rejected only for the date (the first use-by date that gives a plan).
- [x] Engine: validate the option in the worker path (`js/app/optimizer.worker.js` and the pack): unknown mode or malformed date throws `RangeError`, like `partnerSharedWeeks`.
- [x] Engine: confirm `incomeBetween(plan, ctx, from, until)` in `js/engine/no/income-dates.js` is correct for a `from` before the arrival date (the three weeks before birth); fix and test it if not.
- [x] Model (`js/app/model.js`): add answers `useBy: 'kindergarten'` and `useByDate: ''` to `defaultAnswers`, pass them through `optionsFor`, and add a step `useBy` after `barnehage` with choices kindergarten / own date / no limit (date field when own date; valid when it is after the arrival date and not after the 3-year limit).
- [x] Scenario format: add the two answers to `data/schema/scenario.schema.json` as optional, so version 1 files without them still validate; regenerate `js/generated/scenario-schema.js`; add fixtures under `tests/fixtures/scenarios/valid/`.
- [x] `js/app/period.js`: `leavePeriod(plans, ctx, useBy)` returns `{ from, to }` with `from` = the earliest segment start among the plans (never later than the arrival date) and `to` = the use-by date, or for `'limit'` the day after the latest segment end among the plans. `periodFigures(plan, ctx, period)` returns `{ net, gross, workingNet, workingGross, shareOfNormalNet, shareOfNormalGross, lastLeaveDay }` from `incomeBetween` for the plan and for the empty plan.
- [x] Plans page and plan page: replace the yearly-average headline (`plan.beforeTaxYear` / `plan.afterTaxYear` in `planMoney` and the `figures` card) with "X % av vanlig inntekt etter skatt" for the leave period, with the period dates beneath ("fra 5. mars 2027 til 16. aug. 2028"). The year-by-year table stays where it is.
- [x] Remove the sentence about "januar {from} til desember {to}" from the headline area (`plan.totalExplained`); keep an equivalent note only beside the year-by-year table.
- [x] Show the `useByTooEarly` case on the plans page: the reason, the earliest date that works, and two buttons (use that date; go to the coverage question).
- [x] Text, all four languages. Bokmål: `field.employee.hint` → "Fast lønn før skatt. Ta ikke med overtid."; `step.carePaid.title` → "Betaler arbeidsgiveren lønn i de to ukene {role} har fri etter fødselen?" and `step.carePaid.help` → "{role} har rett til to uker fri i forbindelse med fødselen (omsorgspermisjon). Loven gir ikke rett til lønn, men mange avtaler gjør det."; `step.partTime.help` → "Deltid gjelder de periodene dere velger, ikke hele permisjonen. Eksempel: 50 % jobb i 10 uker bruker 5 uker foreldrepenger, så permisjonen varer 5 uker lenger. Det krever skriftlig avtale med arbeidsgiveren. Hvis dere svarer ja, foreslår Vugge også planer med deltid."; new `step.useBy.*` and `opt.useBy.*` texts.
- [x] Check the care-leave wording against `permisjon.careLeaveWeeks` in `data/rules/no/permisjon.json` (source: "I forbindelse med fødselen har faren rett til to ukers permisjon"). The app text must not claim more than the source: "i forbindelse med fødselen", with "etter fødselen" only as the usual case.
- [x] Tests: `tests/engine/useby.test.mjs` (each mode, the rejection, the warning, the invalid option), `tests/app/period.test.mjs` (share of normal pay is 1.0 for the empty plan; period starts 21 days before the due date for a birth with an entitled mother), an e2e test in `tests/e2e/app.spec.mjs` "the leave is used by barnehage start unless another date is chosen", and updates to the e2e tests that read the old headline.
- [x] `npm run bench` still under 500 ms for the slowest sample household.

### Verification Plan
- `npm run build:modules -- --check && npm run validate:data && npm run check:sources && npm run check:i18n` exits 0.
- `npm run test:coverage` exits 0 (engine coverage thresholds 90 % lines, 80 % branches still met), including `useby.test.mjs` and `period.test.mjs`.
- `npm run bench` exits 0.
- `npm run test:e2e` exits 0 on chromium, firefox and webkit.
- `node -e "const nb=require('./data/i18n/nb.json'); if(/januar \{from\}/.test(nb['plan.beforeTaxYear']||'')) process.exit(1)"` exits 0, and `grep -c "uten overtid du ikke regner med" data/i18n/nb.json` prints `0`.

### Phase Summary
Done 2026-12-26. Pushed to `main` on 2026-12-27 after the user's go (commit bdd7069). The CI and Pages runs could not be checked from the agent's shell (`gh` is not signed in); the user was asked to look at the Actions tab.

- Engine: `optimize(ctx, { useBy })` in `js/engine/no/optimize.js`; `resolveUseBy(ctx, option)` is exported. The result carries `useBy: { mode, date, earliest? }`. A plan is rejected when its last segment ends on or after the date. `earliest` is on `result.useBy`, not in `warnings` (the warnings list is rendered through `warning.<code>` texts and source links, which did not fit).
- With a use-by date the optimizer also tries plans without holiday next to the leave and without public-holiday pauses (as it already did for a return-to-work date), because the shorter plan may be the only one that fits. Example: due 20 Aug 2027 with barnehage start 1 Aug 2028 gives one plan at 100 %; the 80 % plans do not fit.
- `incomeBetween` was already correct for a start before the birth; `tests/app/period.test.mjs` checks that the months add up to the total.
- `js/app/period.js`: `leavePeriod(plans, ctx, useBy)` returns `{ from, until, to }` (`until` exclusive) and `periodFigures(plan, ctx, period)`. `js/app/views/shared.js` adds `periodFor(data, extraPlans)`, `shareHeadline`, `periodText`, `percentOf`, `openQuestion(stepId)`.
- Answers: `useBy` (`kindergarten` | `date` | `limit`, default `kindergarten`) and `useByDate`. Answers saved before the question existed (no `useBy` field: saved scenarios, files and share links from 1.0) are computed with `limit`, so their plans and figures do not change. The live state on a device gets the new default.
- Plans page: headline is the share of normal net income in the leave period, with the kroner and the period dates under it; each plan card shows the share and the last day of leave; the use-by date is stated with a button to the question. When no plan fits: the reason, and buttons for the earliest date, no limit, and the coverage question.
- Plan page: same headline; `plan.totalExplained` now sits beside the year-by-year table.
- Texts changed as listed; the care-leave text says "i forbindelse med fødselen" (as the source does) and that most take the weeks straight after the birth.
- Share links are 16 characters longer (two new answers), which moved the QR code up a size. The QR e2e test now draws the code at exactly 4 px per module for the reading; it used to rely on the on-screen size.
- Privacy allowlist: `js/app/views/shared.js` may set `location.hash` to a literal route (for `openQuestion`).

Verification (2026-12-26, Windows): `build:modules -- --check`, `validate:data` (22 files), `check:sources`, `check:i18n` (971 keys) all pass; `npm run test:coverage` 319 pass, 0 fail, lines 93.4 %, branches 89.7 %; `npm run bench` slowest median 258 ms; `npm run test:e2e` 104 passed (mobile, desktop, firefox, webkit); `grep -c "uten overtid du ikke regner med" data/i18n/nb.json` prints 0.

## Phase 2: The timeline as an editor
Status: Complete

Done on today's plan page (`#/plan/<n>`), which keeps working, so it can be published before
the planner exists.

- [x] `js/engine/no/edit.js`, pure functions returning a new plan, each exposed on the pack in `js/engine/no/index.js`: `moveEdge(plan, i, edge, date, ctx)`, `setWorkPercent(plan, i, percent, ctx)` (sets `benefitPercent = 100 - percent` and moves the segment's end so that it uses the same number of benefit days), `splitSegment(plan, i, date, ctx)`, `removeSegment(plan, i)`, `insertSegment(plan, { parent, type, from, weeks }, ctx)` for `holiday`, `unpaidLeave` and `benefit` (with bucket), and `nearestValid(plan, lastValidPlan, ctx)` (walks the changed dates back toward the last valid plan one weekday at a time until `validatePlan` passes; bounded at 400 steps; returns the last valid plan if none passes).
- [x] Each edit takes `{ reflow: true }`: later periods of the same parent shift by the same number of weekdays, so lengthening one period does not overlap the next. Public-holiday pauses are rebuilt with `splitAtPublicHolidays`.
- [x] Rewrite `js/app/components/timeline.js`: handles always present (no `adjust` flag); the visible range is the leave period from Phase 1 plus two weeks each side; month ticks with the year on January; a marker for the birth or due date and one for the use-by date; the weeks before birth drawn as their own period with the label "3 uker før termin" and its start date.
- [x] Period labels on the blocks where there is room: type and weeks ("Mødrekvote · 15 uker"), with the full text in the accessible name as today.
- [x] `js/app/components/period-sheet.js`: tapping or pressing Enter on a period opens a sheet with who, what, weeks and weekdays, start and stop as date inputs, the quota it draws from and what is left of it, "Jobber X %" (0, 20, 40, 50, 60, 80 and an exact decimal), and buttons Del i to, Slett, and Rett opp when the period breaks a rule. The part-time explanation and example from Phase 1 are shown beside "Jobber X %".
- [x] "+ periode" button: choose who, what (ferie, ulønnet permisjon, foreldrepenger) and from/weeks; inserts with `insertSegment`.
- [x] Rule breaks: the offending period gets the class `tl-invalid`, an icon and text (not colour alone), the reason from `tCode('violation', ...)` with its source link under the timeline, and "Rett opp" calling `nearestValid`.
- [x] Undo: an "Angre" button and Ctrl/Cmd+Z step back through up to 20 edits of the plan in this visit.
- [x] Keyboard: arrow keys move a focused handle one weekday, PageUp/PageDown five, as today; Enter opens the sheet; Delete removes after a confirmation.
- [x] Remove the "Juster" button, the adjust-mode texts and the "Vis tidslinjen som tabell" disclosure's dependence on it; keep the table of periods as the accessible alternative.
- [x] Move the timeline card to the top of the plan page, above the figures (order: timeline, headline figures, then the rest).
- [x] Tests: `tests/engine/edit.test.mjs` (each function; `setWorkPercent` keeps the benefit days used; `nearestValid` returns a valid plan for the mother working in the first six weeks; property test that `removeSegment` after `insertSegment` gives the original plan), and e2e tests "a period shows its weeks, start and stop when tapped", "a period can be split, set to part-time and removed", "a change the rules do not allow is marked on the period and can be put right", replacing "manual adjustment re-checks the plan...".

### Verification Plan
- `npm run test:coverage` exits 0 with `edit.test.mjs` included and the engine thresholds met.
- `npm run test:e2e` exits 0; the three new timeline tests pass on the `mobile` (360x740) and `desktop` projects.
- `npm run check:i18n` exits 0; `grep -c "adjust.start" data/i18n/nb.json` prints `0`.
- The accessibility tests in `tests/e2e/app.spec.mjs` ("no serious accessibility problems", both themes) pass with a period sheet open.

### Phase Summary
Done 2026-12-27. Pushed to `main` on 2026-12-27 after the user's go (commit e5d19f4).

- `js/engine/no/edit.js` (all on the pack): `toPeriods`, `fromPeriods`, `moveEdge`, `setWorkPercent`, `splitSegment`, `removeSegment(plan, i, ctx, { reflow })`, `insertSegment`, `nearestValid`, `periodLength`, `moveWeekdays`, `snapToWeekday`. They work on *periods*: the plan's segments with benefit segments joined across public-holiday pauses. A period's index is its index in `toPeriods(plan, ctx)`; the timeline's `data-period` and `data-handle="<i>-from|to"` use the same index. Functions return the plan itself (same object) when the change cannot be made.
- Reflow: only an end date pushes later periods (of the same parent); a start date never does. Dragging a grip does not reflow (as before); the Stop date in the sheet, part-time and "add a period" do.
- `nearestValid(plan, lastValid, ctx)` walks every changed date back one weekday at a time; if the two plans do not have the same periods (after a split, removal or addition) it returns `lastValid`.
- `js/app/components/timeline.js`: options `{ plan, ctx, roleOf, arrivalLabel, range, useBy, editable, invalid, onPreview, onCommit, onOpen }`. Editable blocks are buttons that open the period sheet (Enter, click, or Delete); grips sit in a strip under the blocks, one under each end, so narrow periods can still be pressed. Read-only use (saved-plan comparison) passes no `editable`. Blocks carry a text label where there is room (container query, 96 px). `periodsInViolation(periods, violations)` picks the periods to mark from a violation's parent and date, its bucket, or its kind (holiday, unpaid leave, care leave).
- `js/app/components/period-sheet.js`: `openPeriodSheet` and `openAddSheet`. Dates are applied on `change`, not while typing. The exact work share is applied when the field is left.
- Plan page: timeline card first; buttons Tilbakestill, Angre, Legg til periode; Undo keeps 20 steps for the visit and also answers Ctrl/Cmd+Z (one listener on `window`, module level in `plan.js`); "Rett opp" in the reasons card and in the period sheet. The marker line under the timeline states the leave start, the due date and the use-by date.
- Decision: the weeks before the birth are labelled with their quota name and length ("Ukene før fødsel · 3 uker") like every other period, and the start date is stated under the timeline, instead of a special "3 uker før termin" label.
- Found while testing: half-time work in the partner's last period of the default plan breaks two real rules (unpaid leave is not allowed with partial leave; holiday days per year), because the later periods move into the next year. The planner marks those periods; Phase 3 should make this easy to understand at a glance.
- Texts `adjust.start`, `adjust.done`, `adjust.help` removed; `timeline.*` and `period.*` texts added in four languages.

Verification (2026-12-27, Windows): `build:modules -- --check`, `validate:data`, `check:sources`, `check:i18n` (996 keys) pass; `npm run test:coverage` 342 pass, 0 fail, lines 94.0 %, branches 89.8 %; `npm run bench` slowest median 264 ms; `npm run test:e2e` 108 passed, including the three timeline tests on mobile and desktop and the axe checks with the period sheet and the add sheet open; `grep -c "adjust.start" data/i18n/nb.json` prints 0.

## Phase 3: The planner and the parameter panel
Status: Complete

Replaces the wizard (`#/start`) and the plans page (`#/plans`).

- [x] `js/app/model.js`: complete defaults for a first visit (assumption 1): a due date helper `defaultDueDate(today)`, placeholder incomes, and `state.touched` (a list of answer paths the user has set) in `js/app/store.js`. `isExample(state)` is true until `date` and every asked income path are touched.
- [x] `js/app/model.js`: export `groups(a)`: the same fields as `steps(a)`, grouped as Barnet, one group per parent, Ønsker and Flere valg (country, tax zone, months with income, activity, disability, self-employed year). `steps` and `isComplete` stay for validation and for the tests that use them.
- [x] `js/app/components/panel.js`: renders `groups(a)` with the existing controls (`choiceGroup` becomes a compact segmented or select control in the panel; `amountInput`, `dateInput`, `stepper` reused). Each field shows its help text behind an "i" button. Essentials are open; Flere valg is collapsed.
- [x] Move what `js/app/views/customize.js` sets into the Ønsker group, live: coverage (100 % / 80 % / compare), weeks of fellesperioden for the partner (a slider in whole weeks, with "la Vugge foreslå"), "Foreslå planer med deltid: nei / inntil X %" per parent, unpaid leave (none / after / during, weeks), return-to-work date, use-by date. Delete the Apply button and the with/without comparison table (the comparison moves to Mine planer in Phase 4).
- [x] Live recalculation: a change saves, then recomputes after 250 ms without further input; the current timeline stays visible with a "Beregner" status (`role="status"`) and is replaced when the result arrives; a result for older answers is discarded (use the `isCurrent` pattern from `main.js`).
- [x] An invalid or incomplete field (for example an empty income) is marked on the field with its reason; the planner keeps showing the last valid plan and says which field is holding the update back.
- [x] `js/app/views/planner.js` and `css/planner.css`: two columns from 900 px (panel 340 px, sticky), one column below with a "Tilpass" button that opens the panel in the existing `openSheet` dialog as a bottom sheet; focus moves into the sheet and back to the button on close.
- [x] The planner shows, in order: example banner (when `isExample`), plan chooser (for this phase: the existing labelled picks as buttons plus the existing slider; redesigned in Phase 4), headline figures (share of normal pay, weeks at home, weeks at home at the same time when two parents, last day of leave), the editable timeline from Phase 2, rule notes, and a link "Detaljer" to the existing plan page.
- [x] Headline figures are hidden, with the reason, while the shown plan breaks a rule.
- [x] Unsupported situations (two fathers, unavailable country) and `useByTooEarly` are shown in the planner's main area with the same texts and links as today.
- [x] Routing in `js/app/main.js`: `#/planner` is the default; `#/start` and `#/plans` redirect to it; `#/plan/<n>` keeps working until Phase 5. Tabs: Planlegger, Mine planer (today's `scenarios`), Regler. Update `TITLES`, the allowlist of literal hash routes in `tests/engine/privacy-static.test.mjs`, and `manifest.webmanifest` `start_url` if it names a route.
- [x] Remove `js/app/views/onboarding.js`, the trail and scene on the questions, `collectedPot` and `chapters` in `js/app/pot.js`, `js/app/components/avatar.js` if nothing else uses it, `session.celebrate`, and `state.step`, `state.reached`, `state.done` (ignored when read from an older saved state). "Start på nytt" moves to the bottom of the panel with the same confirmation.
- [x] Rewrite the e2e helpers in `tests/e2e/helpers.mjs` and `tests/e2e/screens.mjs` to fill the panel instead of stepping through the wizard, and rewrite the tests that depend on the wizard: "questions to plans" (one per sample household), "no free-text field...", "an amount field accepts digits only", "keyboard only", "the questions can be reset", "every language shows every view without a missing text", "answers saved under the old name are moved", and `privacy.spec.mjs` and `release.spec.mjs` sessions.
- [x] New e2e tests: "the planner opens with an example plan and says the figures are examples", "changing a parameter redraws the plan without a button", "on a phone the parameters open as a sheet and the plan updates behind it".

### Verification Plan
- `npm run build:modules -- --check && npm run check:i18n && npm run test:coverage && npm run test:e2e` exits 0.
- `npm run serve`, then `node -e "fetch('http://localhost:4173/').then(r=>process.exit(r.status===200?0:1))"` exits 0, and the e2e test "the planner opens with an example plan..." passes on a profile with empty storage.
- `ls js/app/views/onboarding.js` fails (file removed), and `grep -rn "views/onboarding" js/ sw.js` prints nothing.
- `npx --yes @lhci/cli@0.15.1 autorun` passes the assertions in `lighthouserc.json` (update its URL list to `#/planner`).

### Phase Summary
Done 2026-12-27. Pushed to `main` on 2026-12-27 after the user's go (commits 7d3b159 and 7ace2ec).

**CI failure after the push, and its fix (2026-12-27).** The Lighthouse step (`npx --yes @lhci/cli@0.15.1 autorun`) failed: performance 0.68–0.86 on `#/planner`, limit 0.9. It was not an error in `planner.css`. Causes: the footer moved when the planner appeared (layout shift 0.405), and the first screen waited for about 120 files. Fix, committed locally and waiting for the user's go:
- `main` and `.planner-main` are at least one screen high, so nothing moves (layout shift 0).
- `index.html` holds a static header; `js/boot.js` (new, a plain script at the end of `body`) loads the app after the browser has drawn that frame, and asks for the first screen's modules side by side. Its module list is generated: `npm run build:preloads` (part of `npm run build:modules`), from `scripts/lib/module-graph.mjs`; `tests/app/preloads.test.mjs` fails when the list is stale.
- `main.js` draws the page as soon as the texts are loaded and no longer waits for the rules; the footer's check date and the old-rules notice are filled in when the rules arrive (`verified()`, `staleNotice()`).
- The planner draws the example note first and starts the first calculation (rules, optimizer worker) only when the browser reports the page as drawn (`drawn()` in `views/planner.js`, 200 ms timer as fallback). The note is one element for the whole visit.
- Finland's engine is no longer downloaded by everyone: `js/engine/countries.js` loads a pack other than Norway on demand (`loadCountry(id)`, `loadAllCountries()` for scripts and tests; `countryPack` throws `countryNotLoaded` before that). The router, `compute()`, the worker and `loadRuleModule` load the country first. `COUNTRIES` now holds only the loaded packs; `COUNTRY_IDS` lists all registered ones.
- Result (local, three runs): performance 0.93, accessibility 0.97, best practices 1; first paint 1.1 s, largest paint 3.2 s, layout shift 0. Checks: `build:modules -- --check`, `validate:data`, `check:sources`, `check:i18n` pass; `test:coverage` 341 pass, 0 fail (lines 94.1 %, branches 89.9 %); `bench` slowest median 265 ms; `test:e2e` 112 passed.

- Route `#/planner` is the default; every unknown address, `#/start` and `#/plans` included, is replaced by it. Tabs for now: Planlegger, Lagret, Regler (Detaljer and Mine planer come in Phases 4 and 5). `#/plan/<n>` is still the details page and is reached from "Detaljer og tall".
- Example values instead of `state.touched`: the answers stay empty (`date: ''`, incomes `null`) and `withExamples(answers, today)` in `js/app/model.js` fills in an example date (first day of the month six months ahead) and `EXAMPLE_INCOME` (600 000) for the calculation only. `isExample(answers)` is true until the date and every asked income are given. `currentComputation()` in `shared.js` uses `withExamples`, so the plan page works for the example too. Saving and sharing are hidden while `isExample`; the rules page does not offer "my situation" for the example.
- `js/app/model.js`: `groups(a)` puts the steps into child, p0, p1, wishes and more. Two new steps: `unpaid` per parent (`unpaid`, `unpaidWeeks`, `unpaidAfter`; field type `decimal`) and `sharedSplit` (`sharedMode`, `partnerSharedWeeks`; the `sharing` question is only asked while the split is left to the app). The exact share of leave for the whole leave (`leaveMode: 'exact'`, `leavePercent`) has no control any more; the model still honours it for saved plans. Part-time is set per period on the timeline.
- `js/app/components/panel.js`: `createPanel({ onChange, onReset })` returns `{ el, redraw, focusStep(id) }`. A choice of two is a segmented control, a choice of more is a `<select>`; help texts are behind "Forklaring". Every block is `.panel-field[data-step][data-parent]`; field ids are `f-<path with a dash>` (`#f-date`, `#f-p0-employee`). Groups are `details.panel-group[data-group]`; child and parents are open, wishes and more are closed.
- `js/app/views/planner.js`: recalculates 250 ms after the last change; a result for older answers is dropped; `data-ready` on the view is false while a calculation is waiting or running (the e2e helper relies on this). An invalid field keeps the last plan on show under a note naming the field. Order in the main column: example note, chooser (pick buttons `#picks`, slider `#weight`, use-by line), timeline card, rule breaks, figures (`#top-plan`, with the link to the details), save/share, suggested plans with compare, and two closed sections (`#entitled`, `#other`).
- `js/app/views/editor.js`: `planEditor({ data, index, labelOf, onChange })` returns `{ plan, check, edited, card, problems }`; it holds the timeline card, the sheets, undo (per calculation and plan, 20 steps) and the Ctrl/Cmd+Z listener. Used by the planner and the plan page.
- Removed: `views/onboarding.js`, `views/results.js`, `views/customize.js`, `collectedPot` and `chapters` in `js/app/pot.js`, `session.celebrate`, `state.step`, `state.reached`, `state.done` (deleted from a stored state when read). `components/avatar.js` stays: the pot on the plan page uses it.
- Not done here, moved to Phase 6: unused texts (`custom.*`, `onboarding.*`, `chapter.*`, old `step.*.title` wording is still used as labels) and unused rules in `css/game.css`; the README; a Lighthouse run (`lighthouserc.json` now points at `#/planner` but `lhci` was not run locally).
- Tests: `answerQuestions(page, { date, income, choose, set })` in `tests/e2e/helpers.mjs` now fills the panel (same arguments as before: `choose` is the option index per question id); `openPanel(page)` returns `{ panel, close }`.

Verification (2026-12-27, Windows): `build:modules -- --check`, `validate:data`, `check:sources`, `check:i18n` (1035 keys) pass; `npm run test:coverage` 338 pass, 0 fail, lines 94.0 %, branches 89.8 %; `npm run bench` slowest median 269 ms; `npm run test:e2e` 112 passed (mobile, desktop, firefox, webkit), including the example plan on empty storage; `ls js/app/views/onboarding.js` fails and `grep -rn "views/onboarding" js/ sw.js` prints nothing. Lighthouse not run.

## Phase 4: Suggested plans as chips, and Mine planer
Status: Complete

- [x] Labels in all four languages. Bokmål: `label.mostPay` "Høyest inntekt", `label.bestBalance` "Balansert", `label.mostTime` "Lengst permisjon", `label.mostTogether` "Mest hjemme samtidig", `label.morePay` "Mer inntekt", `label.moreTime` "Lengre permisjon", `label.between` "Mellomting"; `compare.together` "Hjemme samtidig"; `plans.moreTime` "Lengst permisjon", `plans.morePay` "Høyest inntekt". Search every language file for the old "time together" wording, including `together.tradeoff` and `plans.sliderHelp`.
- [x] Chips in `planner.js`: one per pick, each with its name and one line built from the figures: "{share} % av lønnen · {weeks} uker" and, with two parents and at least one week at the same time, " · {n} uker samtidig". The chosen chip has `aria-pressed="true"`.
- [x] "Flere alternativer": the existing slider over `result.frontier`, collapsed by default, with the named picks as tick marks; moving it loads that plan into the timeline.
- [x] `js/app/plans.js`: own plans. The first edit of a suggested plan creates "Min plan N" (up to 5; at the limit the user is asked which to replace). An own plan stores the answers key it was made for, the plan, the name number and the time. Migrate `state.edits` into own plans once, then stop writing `state.edits`.
- [x] When the parameters change so that an own plan no longer fits (other dates, other entitlement), keep it, mark it "laget for andre svar", and offer "Tilpass til de nye svarene" (re-validate; `nearestValid` against the closest suggested plan) or "Åpne med svarene den ble laget for".
- [x] Unify with saved scenarios: own plans and saved scenarios are one list on the tab "Mine planer" (`#/mine`, with `#/scenarios` redirecting). Storage stays `vugge.scenarios.v1` via `js/app/storage.js`; add what own plans need as optional fields; the scenario format gets `version: 2`, and version 1 files and links are still read (fixtures for both under `tests/fixtures/scenarios/valid/`).
- [x] Mine planer: each plan shows its name, the one-line meaning and a small read-only timeline; actions Åpne i planleggeren, Sammenlign (two at a time: timelines above each other and a short table: share of normal pay, weeks at home, weeks at the same time, last day of leave, coverage), Del, Last ned, Slett. The long kroner comparison moves to Details.
- [x] Tests: `tests/app/plans.test.mjs` (limit of 5, migration of `state.edits`, a plan made for other answers), updates to `tests/app/scenario.test.mjs` and `tests/engine/validate.property.test.mjs` for version 2, and e2e: "editing a suggested plan makes an own plan that survives a reload", "two own plans are compared", plus updates to `scenarios.spec.mjs` and the release test "...most-time-together plan, saved and reopened".

### Verification Plan
- `npm run validate:data && npm run check:i18n && npm run test:coverage && npm run test:e2e` exits 0.
- `grep -c "Mest tid sammen" data/i18n/nb.json` prints `0`.
- The e2e test "a share link opened in another browser shows the same plan" passes for a version 2 link, and a version 1 fixture link opens with identical figures (assert in `scenarios.spec.mjs`).

### Phase Summary
Done 2026-12-27. Pushed to `main` on 2026-12-27 after the user's go (commit ffc3fb2).

- **Chips** (`#picks .plan-chip`, `data-pick`, `data-plan`, `data-last`): name plus one line from `planLine()` in `views/shared.js` ("92 % av lønnen · 54 uker · 6 uker samtidig", whole weeks). The cards of suggested plans and the compare sheet on the planner are gone. Names: Høyest inntekt, Høyere inntekt, Balansert, Lengre permisjon, Lengst permisjon, Mest hjemme samtidig (all four languages). The note about the trade-off of "Mest hjemme samtidig" shows under the chips when that plan is chosen.
- **Flere alternativer**: `details#more-options` (closed; stays open for the visit once opened) with the slider `#weight` and `datalist#weight-ticks` marking the suggested plans. Tests open it with `slider(page)` from `tests/e2e/helpers.mjs`.
- **Own plans**: `js/app/plans.js` (`ownPlans(storage)`: `list/get/create/update/remove/migrate`, `MAX_OWN = 5`, `planOf`, `keyOf`, `isOwn`). An own plan is an item in the saved list (`vugge.scenarios.v1`) whose scenario has `own: { number }`; the plan is `edits[plan.index]`. `state.ownId` names the own plan on show. `editsFor(key)` in `js/app/engine.js` keeps its shape (`has/get/set/delete/entries`, plus `own()` and `setForVisit`) but is backed by own plans; `set` returns `false` at five, and the editor then asks which to replace (`#own-limit`). While the figures are the example's, a change lives for the visit only (the example answers are not a complete scenario). `state.edits` is read once, made into own plans by the planner, and never written again.
- **Made for other answers**: chip with `data-stale`; its sheet (`#own-stale`) offers `#own-adapt` (`nearestValid` against the suggested plan at the same place, or the slider's; kept unchanged with a message if that fails) and `#own-original` (opens it with its own answers, asking first).
- **Scenario format version 2**: `version` 1 or 2 is read, 2 is written; `own` is the only new field. Fixture `valid/own-plan-v2.json`; `invalid/wrong-version.json` is now version 3.
- **Mine planer**: route `#/mine` (view name is still `scenarios`; `#/scenarios` redirects; a share link leaves `#/mine` in the address). `views/scenarios.js` shows each plan's name, one line and a read-only timeline, and compares two in five rows. `storage.js` got `update(id, scenario, summary)`.
- **Also changed**: the planner stores nothing when it is only opened (it saved on every draw for a while during this phase, which a test caught); the move from the old storage key drops `step/reached/done` itself.
- **Deviations from the checklist**: "Åpne" on Mine planer still goes to the plan page `#/plan/<n>` (the Details view of Phase 5 replaces that page; point it at the planner then). The verification item "a version 1 fixture link opens with identical figures" in `scenarios.spec.mjs` was not written: version 1 is covered by the unit tests that read every file under `fixtures/scenarios/valid/` (three of them version 1) and by `tests/app/plans.test.mjs`. `tests/engine/validate.property.test.mjs` needed no change. Texts that are no longer used (`compare.*` of the planner, `scenarios.compareHint` rows, `plans.sliderHelp`, `adjust.edited` on the planner) are left for Phase 6.
- **Verified 2026-12-27**: `build:modules -- --check`, `validate:data`, `check:sources`, `check:i18n` (1053 keys) pass; `test:coverage` 347 pass, 0 fail (lines 94.1 %, branches 89.9 %); `bench` within limit; `test:e2e` 116 passed; `grep -c "Mest tid sammen" data/i18n/nb.json` prints 0; Lighthouse performance 0.93–0.94, accessibility 0.97, best practices 1.

### Consistency pass after phase 4 (2026-12-27, on the user's feedback "UI component inconsistencies everywhere")
Rules now in force; keep to them in later phases:
- **Buttons**: every button is outlined; one `primary` (filled) per card at most. `.quiet` no longer differs from the default.
- **Chosen**: one look everywhere (`--accent-soft` fill with a 2 px `--accent` ring): pressed buttons, plan chips, two-way choices (`.segmented`), rule filters.
- **One of several**: a pill row when the options are short and fit on one line; a dropdown for three or more in the panel. Two answers in the panel sit side by side when both are short (14 characters or fewer) and one under the other otherwise (`.segmented.is-stacked`), so no answer wraps and all are the same height.
- **Expandable sections**: the global `details > summary` style; no per-place colours or weights. `[hidden]` always hides (this fixed the rules page showing "Ingen regler passer" above a full list).
- **Corners**: cards and panel groups `--r-card`, controls and plan chips `--r-control`, buttons pills.
- **Numbers**: whole weeks (`wholeWeeks` in `views/shared.js`) on the planner, the chips and Mine planer; exact days on the timeline and in the details.
- **Words**: "samtidig" for both parents at home (not "sammen"); "Mine planer" (not "lagrede planer"); the details page is titled as its button, "Detaljer og tall".
- **Timeline scale**: a month label every second, third or sixth month, the year written out on the first label and at each new year (`monthName`, `monthYear` in `format.js`).
- On a phone the plan chips are one row to swipe, so the timeline stays near the top. The not-NAV text is in the footer of every page and no longer repeated as a card on the planner.
- Left as it is: saved suggestions are still "Plan A/B" beside "Min plan 1"; the plan page keeps its old design until Phase 5.
- Verified: `check:i18n` pass, `npm test` 347 pass, `test:e2e` 116 passed.

### Usability step after phase 4 (2026-12-27)
An expert walkthrough with measurements at 1440x900 and 360x740 (not a test with people). The user chose the three priority recommendations; the rest is the backlog below. Phase 4 and the consistency pass were pushed on 2026-12-27 (commits ffc3fb2, 35f0ba2, 5b3bdaf).

Done, committed locally, not pushed:
- **Timeline fits the screen**: the editor shows the whole plan in the width there is (`.timeline.is-fit`); `#timeline-zoom` ("Zoom inn" / "Vis hele planen", state for the visit in `views/editor.js`, option `zoomed` of `timeline()`) makes it wide to scroll. On a touch screen (`pointer: coarse`) the grips are hidden while fitted, and a period is changed by pressing it; every grip has a larger hit area. The buttons (`#timeline-actions`) and the legend are now under the timeline.
- **First phone screen**: the example note is one sentence with its button; the page title is hidden visually on a narrow screen; the use-by line (`#use-by-shown`) is under the timeline. The timeline now starts at 0.71 of the first phone screen (was 0.99, and its bars at 1.24).
- **Panel**: only "Barnet" is open on a first visit; a closed group says what it holds (`.group-summary`: date, or work and income); on a phone the sheet has a line at the top with the result of the answers (`#panel-result`). Panel height on first visit 1,452 px (was 3,768).
- Verified: `check:i18n` (1057 keys) pass; `npm test` 347 pass; `test:e2e` 118 passed; Lighthouse performance 0.93-0.94.

- **Panel answers, equal size** (user's screenshot, 2026-12-27): the answers of one question are equal in width and height by CSS, and the long answer texts were shortened in all four languages ("Nei / vet ikke", "Ja", "Én forelder", "Vugge foreslår", "Ja, likt"), so in Norwegian only "Hvor bor dere?" is stacked. The example about a fixed monthly salary moved into that question's explanation. Keep an answer in the panel to 14 characters or fewer.

### Backlog from the usability walkthrough (for the week of 2027-01-04)
- [ ] Phone: only one plan chip is visible and nothing says there are more to the side. Let the next chip show clearly, or add "1 av 6".
- [ ] 5 of 8 periods have no text label because they are narrow; colour is the only clue. Show the label on hover and focus, and consider a wider smallest block.
- [ ] Keyboard: 56 tab stops before the timeline on desktop. Add a skip link "Hopp til tidslinjen".
- [ ] The headline figure ("98 %") is 1.4 to 2 screens down. Make the chosen chip's line larger or pin a slim summary under the chooser.
- [ ] "Tilpass" does not say what it adjusts. Consider "Endre svarene".
- [ ] Phone: the fixed bars (top bar, "Tilpass", bottom menu) take about a quarter of the screen. Let the "Tilpass" bar scroll away or move it into the bottom menu.
- [ ] Period sheet on a phone: "20 %" breaks onto two lines in the six-way row. Shorten "Ingen jobb" or let the row scroll.
- [ ] Small buttons are 36 px high and the language switch 33 px; make them 44 px on touch screens.
- [ ] Legend: show only the kinds of period that are in the plan.
- [ ] Saved suggestions are "Plan A/B" beside "Min plan 1": decide on one naming scheme.
- [ ] Details page: 21 phone screens and 10 tables. Handled by Phase 5 (start closed and short).
- [ ] Test with five people on phone and laptop: (1) "You are due 10 March. When would your leave start and end?" (2) "You want the baby home until barnehage starts. Which plan, and what does it cost you?" (3) "Make the father's leave four weeks longer." (4) "Work 50 % for a while." (5) "Send the plan to your partner."

## Phase 5: Details view
Status: Not started

- [ ] `js/app/views/details.js` at `#/details/<plan>` (a suggested plan's index or an own plan's id), replacing `js/app/views/plan.js`; `#/plan/<n>` redirects. Tab "Detaljer" opens the plan currently in the planner.
- [ ] Sections, each a closed `<details>` except the first: (1) Inntekt i perioden: share of normal pay with the kroner behind it, by source and by month, for leave start to use-by date (the existing "until kindergarten" tables, re-based on the leave period); (2) Inntekt per år with the whole-years note; (3) Inntekt med datoer; (4) Månedsgraf; (5) Dagkrukka with the extra-days list; (6) Avstemming (reconciliation); (7) Dette har dere rett til (entitlement table, window bars, deadline, ordinary salary), moved from `results.js`; (8) Andre ytelser; (9) Hver linje med regel; (10) Dette må dere søke om eller avtale.
- [ ] The barnehage start date field on the old plan page is removed; the date now comes from the panel (barnehage month and use-by date). Remove `state.kindergarten` and migrate a stored value into `useBy: date` once.
- [ ] Delete `js/app/views/results.js`, `js/app/views/plan.js` and `js/app/views/customize.js` once nothing imports them; move what is still shared into `js/app/views/shared.js`.
- [ ] The planner's rule notes show only what needs action for the shown plan (agreements with the employer, applications, warnings); the full lists are in Details.
- [ ] Rewrite the e2e tests that read these sections at their new address: "a plan shows a source link on every line...", "the entitlement is shown in weeks...", "salary and plan totals...", "the income from birth to kindergarten...", "reconciliation...", "other benefits...", "extra days are drawn apart...".
- [ ] Copy-to-spreadsheet (`copyable`, `numberTable`) still works on every table in Details.

### Verification Plan
- `npm run check:i18n && npm run test:coverage && npm run test:e2e` exits 0.
- `grep -rn "views/results\|views/plan.js\|views/customize" js/ sw.js` prints nothing, and `npm run build:modules -- --check` exits 0 (precache list matches the files).
- An e2e assertion that the planner view (`[data-view="planner"]`) contains no `<table>` outside a closed disclosure.

### Phase Summary
_(write when phase completes)_

## Phase 6: Hardening and 2.0 release
Status: Not started

- [ ] Remove unused texts from all four language files (extend `scripts/check-i18n.mjs` to fail on keys no source file references, if it does not already) and unused rules from `css/game.css` and `css/components.css`.
- [ ] Accessibility: axe tests for the planner, the open parameter sheet, the open period sheet, Details and Mine planer in both themes; every timeline action reachable by keyboard; focus order panel → chips → headline → timeline; touch targets at least 44 px on the handles.
- [ ] Reduced motion: no animated plan transitions under `prefers-reduced-motion`.
- [ ] Performance: `npm run bench` under 500 ms; a parameter change to a redrawn timeline under 1 s on the `mobile` Playwright project (measure in an e2e test with `performance.now()`).
- [ ] Privacy: `privacy.spec.mjs` runs a whole session through the planner (parameters, editing a period, own plan, share, Details, four languages, both themes, offline reload); the README table of what is stored is updated (`state.touched`, own plans; `state.kindergarten`, `step`, `reached`, `done` removed).
- [ ] README: rewrite "What a plan shows" for the planner, and the paths table.
- [ ] `package.json` version `2.0.0`; service-worker cache name follows the version as today.
- [ ] Ask the user to run the planner past the same testers; record their response in the Final Recap.

### Verification Plan
- Every CI step locally, in CI order: `npm run build:modules -- --check`, `npm run validate:data`, `npm run check:sources`, `npm run check:i18n`, `npm run test:coverage`, `npm run bench`, `npm run test:e2e`, `npx --yes @lhci/cli@0.15.1 autorun`: all exit 0.
- After the push: `gh run list --branch main --limit 1 --json conclusion -q ".[0].conclusion"` prints `success`, and a fresh browser context on https://vugge.fibr0.com/ lands on `#/planner` (the smoke test run against the live URL with `BASE_URL` set).

### Phase Summary
_(write when phase completes)_

## Release

Decided by the user: phase by phase to `main`, with a local check by the user before every push.
For each phase:

1. Run its Verification Plan and record the result in the Phase Summary.
2. Commit locally. Do not push.
3. Start the site with `npm run serve` (http://localhost:4173/) and tell the user what changed
   and what to try. Leave it running while they check.
4. Fix what the user reports, re-run the affected checks, and commit again.
5. Push to `main` only after the user says go, then confirm that the CI and Pages runs for that
   commit succeed before starting the next phase. To roll back, revert in a new commit;
do not rewrite `main`.

## Final Recap
_(write when all phases complete: summary of the entire piece of work)_

## Deployment Plan
_(write when all phases complete: step-by-step deployment instructions)_
