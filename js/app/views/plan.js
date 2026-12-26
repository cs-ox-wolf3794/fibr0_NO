// One plan in detail: figures, timeline (with manual adjustment), income per month, the rule
// behind every line, and what has to be applied for or agreed.
import { h, icon } from '../dom.js';
import { t, tCode, sentence } from '../i18n.js';
import { kr, num, signedNum, signedKr, monthLong, num1, num2, date, weeks, month as formatMonth, currencySymbol } from '../format.js';
import { packOf } from '../engine.js';
import { button, linkButton, stat, notice, sourceLinks, toast, dateInput } from '../components/controls.js';
import { timeline, timelineLegend, periodsInViolation } from '../components/timeline.js';
import { openPeriodSheet, openAddSheet } from '../components/period-sheet.js';
import { numberTable } from '../components/data-table.js';
import { state, save } from '../store.js';
import { incomeChart } from '../components/chart.js';
import { periodFor, periodFigures, shareHeadline, periodText, currentComputation, ruleLabeller, notNavNotice, needsAnswers, daysAtHome, parentDaysAtHome, ownerLabel, incomeByYear, monthsIn, yearlyMoney, yearsCovering, payOver, datesOver, moneyTable, kindergartenStart, canStartOn, incomeUntilKindergarten } from './shared.js';
import { planPot } from '../pot.js';
import { createScene, potDetails } from '../components/pot.js';
import { saveShareCard } from './share.js';

// Ctrl+Z or Cmd+Z outside a field takes back the last change to the plan on show.
let undoShown = () => {};
window.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 'z' || event.target.closest?.('input, textarea, select')) return;
  event.preventDefault();
  undoShown();
});

export async function renderPlan(root, isCurrent, index) {
  const heading = h('h1', { tabindex: -1 }, t('plan.title'));
  root.replaceChildren(heading, h('div', { class: 'skeleton', role: 'status', 'aria-label': t('plans.calculating') }));
  const data = await currentComputation();
  const labelOf = await ruleLabeller();
  if (!isCurrent()) return;
  const candidate = data?.result?.plans[index];
  if (!candidate) { root.replaceChildren(heading, needsAnswers()); return; }

  const { ctx, result, edits } = data;
  if (state.planIndex !== index) { state.planIndex = index; save(); }
  const shareCard = saveShareCard(data, () => index);
  const roleOf = (parent) => t(`role.${ctx.people[parent].role}`);
  const pick = result.picks.find((p) => JSON.stringify(p.recipe) === JSON.stringify(candidate.recipe));
  const violationText = (v) => tCode('violation', v.code, { ...v, role: v.parent && ctx.people[v.parent] ? roleOf(v.parent) : '' });
  const segmentWhat = (s) => (s.type === 'benefit' ? t('segment.benefitWithPercent', { percent: num2(s.benefitPercent), bucket: t(`bucket.${s.bucket}`) }) : t(`segment.${s.type}`));
  const datesText = (r) => {
    if (r.kind === 'navHolidayPay') return t('dates.by', { date: date(r.to) });
    if (r.kind === 'lessHolidayPay') return t('dates.during', { year: r.paidYear });
    if (r.kind === 'engangsstonad') return t('dates.after', { date: date(r.from) });
    return r.from === r.to ? date(r.from) : t('dates.span', { from: date(r.from), to: date(r.to) });
  };
  // --- the income from the birth until the child starts in barnehage, with a start date to adjust ---
  const kind = ctx.isBirth ? 'birth' : 'adoption';
  const untilKindergarten = (plan) => {
    const body = h('div', { class: 'stack' });
    const fill = () => {
      const start = kindergartenStart(ctx);
      const { pay, working } = incomeUntilKindergarten(plan, ctx, start.date);
      const { parents } = pay;
      const names = parents.map((p) => sentence(roleOf(p)));
      const cells = (row) => parents.map((p) => num(row[p]));
      const total = (row, key) => parents.map((p) => num(row.byParent[p][key]));
      const main = (row) => Object.assign(row, { main: true });
      const anyTaxFree = pay.taxFree > 0;
      const monthLabel = (m, i) => {
        const from = i === 0 ? pay.from : `${m.month}-01`;
        const lastDay = new Date(Date.UTC(Number(m.month.slice(0, 4)), Number(m.month.slice(5)), 0)).toISOString().slice(0, 10);
        const to = i === pay.months.length - 1 ? pay.to : lastDay;
        const whole = from.endsWith('-01') && to === lastDay;
        return { text: sentence(monthLong(m.month)), sub: whole ? null : t('dates.span', { from: date(from), to: date(to) }), copy: m.month };
      };
      body.replaceChildren(
        h('p', {}, t('until.period', { from: date(pay.from), to: date(pay.to), start: date(start.date) })),
        h('p', { class: 'small muted' }, t(`until.basis.${start.basis}`, { expected: date(start.expected.date) }), ' ', start.refs.length > 0 && sourceLinks(start.refs, labelOf)),
        h('h3', {}, t('until.bySource')),
        numberTable({
          id: 'until-sources', caption: t('until.bySource'), strong: (row) => row.main,
          head: [currencySymbol(), t('recon.total'), ...names, anyTaxFree && t('until.taxFree')].filter(Boolean),
          groups: [[
            ...pay.sources.map((s) => [sentence(t(`until.source.${s.kind}`)), num(parents.reduce((n, p) => n + s[p], s.shared)), ...cells(s), ...(anyTaxFree ? [num(s.shared)] : [])]),
            main([t('plan.beforeTax'), num(pay.gross), ...total(pay, 'gross'), ...(anyTaxFree ? [num(pay.taxFree)] : [])]),
            main([t('plan.afterTax'), num(pay.net), ...total(pay, 'net'), ...(anyTaxFree ? [num(pay.taxFree)] : [])]),
            [t('until.working'), num(working.net), ...total(working, 'net'), ...(anyTaxFree ? [num(working.taxFree)] : [])],
            [t('years.difference'), signedNum(pay.net - working.net), ...parents.map((p) => signedNum(pay.byParent[p].net - working.byParent[p].net)), ...(anyTaxFree ? [signedNum(pay.taxFree - working.taxFree)] : [])],
          ]],
        }),
        h('h3', {}, t('until.byMonth')),
        numberTable({
          id: 'until-months', caption: t('until.byMonth'), strong: (row) => row.main,
          head: [t('chart.month'), t('plan.beforeTax'), t('plan.afterTax'), ...names, anyTaxFree && t('until.taxFree')].filter(Boolean),
          groups: [[
            ...pay.months.map((m, i) => [monthLabel(m, i), num(m.gross), num(m.net), ...cells(m.parents), ...(anyTaxFree ? [num(m.taxFree)] : [])]),
            main([t('recon.total'), num(pay.gross), num(pay.net), ...total(pay, 'gross'), ...(anyTaxFree ? [num(pay.taxFree)] : [])]),
          ]],
        }),
        h('p', { class: 'small muted' }, t('until.help')));
    };
    const field = dateInput({
      label: t('until.start'), id: 'kindergarten-date', value: kindergartenStart(ctx).date, hint: t('until.startHint'),
      onChange: (value) => {
        const valid = canStartOn(value, ctx);
        field.querySelector('input').setAttribute('aria-invalid', String(!valid));
        if (!valid) return;
        state.kindergarten = { date: value, expected: kindergartenStart(ctx).expected.date };
        save();
        fill();
        document.getElementById('figures-money')?.replaceChildren(figuresMoney(plan));
      },
    });
    const input = field.querySelector('input');
    input.min = ctx.cal.dates[ctx.cal.idx(ctx.arrival) + 1];
    input.max = ctx.window.to;
    fill();
    return h('section', { class: 'card', id: 'until-kindergarten', 'aria-labelledby': 'until-h' }, h('h2', { id: 'until-h' }, t(`until.title.${kind}`)), field, body);
  };
  const payFor = (plan) => payOver(plan, ctx, yearsCovering([...result.plans.map((c) => c.plan), plan], ctx));
  const figuresMoney = (plan) => moneyTable(plan, payFor(plan), ctx, t('money.caption', { plan: t(pick ? `label.${pick.label}` : 'label.between') }));
  // Changes made in this visit, newest last, for Undo: each entry is the plan before a change
  // (null for the plan as suggested).
  const history = [];
  let lastValid = candidate.plan;
  const planNow = () => edits.get(index) ?? candidate.plan;
  const scene = createScene({ large: true, baby: true, capacity: Math.max(...result.plans.map((c) => c.daysOff.planDays)) });

  // --- reconciliation: what the plan uses against what the household is entitled to ---
  const table = (id, caption, head, body) => numberTable({ id, caption, head, groups: [body] });
  const reconciliation = (r, off) => {
    const names = Object.keys(r.parents);
    const perParent = (label, value) => [label, ...names.map((p) => value(r.parents[p], p))];
    const refOf = (ruleId) => r.refs.filter((x) => x.ruleId === ruleId);
    return h('section', { class: 'card', id: 'reconciliation', 'aria-labelledby': 'recon-h' },
      h('h2', { id: 'recon-h' }, t('recon.title')),
      h('p', { class: 'small muted' }, t('recon.help', { perWeek: r.daysPerWeek })),
      h('div', { class: 'stats' },
        stat(t('recon.rate'), r.coveragePercent, '%'),
        h('div', { class: 'stat' }, h('span', { class: 'label' }, t('recon.period')), h('strong', {}, weeks(r.totals.entitledDays))),
        h('div', { class: 'stat' }, h('span', { class: 'label' }, t('recon.used')), h('strong', {}, weeks(r.totals.usedDays))),
        h('div', { class: 'stat' }, h('span', { class: 'label' }, t('recon.left')), h('strong', {}, weeks(r.totals.remainingDays))),
        r.latestUseDate && h('div', { class: 'stat' }, h('span', { class: 'label' }, t('recon.deadline')), h('strong', {}, date(r.latestUseDate))),
        r.lastBenefitDay && h('div', { class: 'stat' }, h('span', { class: 'label' }, t('recon.lastBenefit')), h('strong', {}, date(r.lastBenefitDay)))),
      sourceLinks([...refOf(ctx.isBirth ? 'foreldrepenger.totalDays.birth' : 'foreldrepenger.totalDays.adoption'), ...refOf('foreldrepenger.latestUseYears')], labelOf),

      h('h3', {}, t('recon.quotaTitle')),
      table('recon-quota', t('recon.quotaTitle'),
        [t('recon.col.part'), t('recon.col.who'), t('recon.col.entitled'), t('recon.col.used'), t('recon.col.left')],
        [...r.buckets.map((b) => [sentence(t(`bucket.${b.bucket}`)), sentence(ownerLabel(b.owner, ctx)), weeks(b.entitledDays), weeks(b.usedDays), weeks(b.remainingDays)]),
          [t('recon.total'), '', weeks(r.totals.entitledDays), weeks(r.totals.usedDays), weeks(r.totals.remainingDays)]]),

      h('h3', {}, t('recon.parentTitle')),
      table('recon-parents', t('recon.parentTitle'),
        ['', ...names.map((p) => sentence(roleOf(p)))],
        [
          perParent(t('recon.row.span'), (p) => (p.firstDay ? `${date(p.firstDay)} – ${date(p.lastDay)}` : '–')),
          perParent(t('recon.row.benefit'), (p) => weeks(p.benefitDays)),
          perParent(t('recon.row.percent'), (p) => (p.averageBenefitPercent === null ? '–' : `${num2(p.averageBenefitPercent)} %`)),
          perParent(t('recon.row.graded'), (p) => weeks(p.gradedWeekdays)),
          perParent(t('recon.row.holiday'), (p) => weeks(p.holidayWeekdays)),
          perParent(t('recon.row.unpaid'), (p) => weeks(p.unpaidWeekdays)),
          perParent(t('recon.row.care'), (p) => weeks(p.careLeaveWeekdays)),
          perParent(t('recon.row.paused'), (p) => num(p.publicHolidaysPaused.length)),
          perParent(t('recon.row.onBenefit'), (p) => num(p.publicHolidaysOnBenefit)),
          perParent(t('recon.row.total'), (p, name) => weeks(parentDaysAtHome(off.parents[name]))),
        ]),
      sourceLinks([...refOf('foreldrepenger.publicHolidaysUseBenefitDays'), ...refOf('uttak.postponement.free')], labelOf),

      h('h3', {}, t('recon.holidayTitle')),
      names.some((p) => r.parents[p].holidayByYear.length)
        ? table('recon-holiday', t('recon.holidayTitle'),
          [t('recon.col.year'), t('recon.col.who'), t('recon.col.entitlement'), t('recon.col.carriedIn'), t('recon.col.usedInPlan'), t('recon.col.leftNext')],
          names.flatMap((p) => r.parents[p].holidayByYear.map((y) => [String(y.year), sentence(roleOf(p)), num(y.entitlement), num(y.carriedIn), num(y.usedInPlan), num(y.leftForNextYear)])))
        : h('p', { class: 'small muted' }, t('recon.noHoliday')),
      h('p', { class: 'small muted' }, t('recon.holidayNote', { days: r.holidayCarryOverLimitByAgreement.days })),
      sourceLinks([...refOf('holidays.statutoryHolidayDays'), ...refOf('holidays.carryOverDays'), ...refOf('holidays.carryOverAfterParentalLeave')], labelOf));
  };

  const draw = (focusKey) => {
    const edited = edits.has(index);
    const plan = edits.get(index) ?? candidate.plan;
    const check = packOf(ctx).validatePlan(plan, ctx);
    // Amounts are shown for the years the plans have leave in (and this plan, if it was moved further).
    const pay = check.ok ? payFor(plan) : null;
    const off = check.ok ? (edited ? packOf(ctx).countDaysOff(plan, ctx) : candidate.daysOff) : null;
    const explained = check.ok ? packOf(ctx).explainPlan(plan, ctx) : null;
    const scrollLeft = root.querySelector('.timeline-scroll')?.scrollLeft ?? null;
    if (check.ok) lastValid = plan;
    const commit = (next, focusKey) => {
      history.push(edits.get(index) ?? null);
      if (history.length > 20) history.shift();
      edits.set(index, next);
      draw(focusKey);
    };
    const undo = () => {
      if (history.length === 0) return;
      const previous = history.pop();
      if (previous) edits.set(index, previous);
      else edits.delete(index);
      draw('undo');
    };
    const fix = () => commit(packOf(ctx).nearestValid(planNow(), lastValid, ctx), 'fix');
    undoShown = () => { if (root.isConnected && root.dataset.view === 'plan') undo(); };

    const status = h('p', { class: 'small', role: 'status', id: 'plan-status' }, check.ok ? t('adjust.valid') : t('adjust.invalid', { count: check.violations.length }));

    // --- figures, or what is wrong ---
    let figures;
    if (check.ok) {
      const time = daysAtHome(off);
      const period = periodFor(data, [plan]);
      const inPeriod = periodFigures(plan, ctx, period);
      const years = incomeByYear(pay, ctx);
      const total = (key) => years.reduce((n, y) => n + y[key], 0);
      figures = h('section', { class: 'card hero', id: 'figures', 'aria-label': t('plan.figures') },
        h('div', { class: 'row' }, h('span', { class: 'chip' }, t(pick ? `label.${pick.label}` : 'label.between')), edited && h('span', { class: 'chip' }, t('adjust.edited'))),
        ...shareHeadline(inPeriod),
        h('p', { class: 'small muted', id: 'period-explained' }, periodText(period, result.useBy)),
        h('div', { class: 'stats' },
          h('div', { class: 'stat' }, h('span', { class: 'label' }, t('plan.timeAtHome')), h('strong', {}, weeks(time))),
          stat(t('plan.daysAtHome'), num1(time), t('unit.days')),
          ctx.people.mother && ctx.people.partner && h('div', { class: 'stat', id: 'plan-together' }, h('span', { class: 'label' }, t('compare.together')), h('strong', {}, weeks(off.daysWithBothHome ?? 0))),
          inPeriod.lastLeaveDay && h('div', { class: 'stat', id: 'plan-last-day' }, h('span', { class: 'label' }, t('period.lastDay')), h('strong', {}, date(inPeriod.lastLeaveDay)))),
        h('div', { id: 'figures-money' }, figuresMoney(plan)),
        h('h3', {}, t('years.title')),
        h('p', { class: 'small muted', id: 'total-explained' }, t('plan.totalExplained', { months: monthsIn(pay), from: pay.years.fromYear, to: pay.years.toYear })),
        table('income-years', t('years.title'),
          [t('recon.col.year'), t('plan.beforeTax'), t('plan.afterTax'), t('years.workingNet'), t('years.difference')],
          [...years.map((y) => [String(y.year), kr(y.gross), kr(y.net), kr(y.workingNet), signedKr(Math.round(y.net - y.workingNet))]),
            [t('recon.total'), kr(total('gross')), kr(total('net')), kr(total('workingNet')), signedKr(Math.round(total('net') - total('workingNet')))]]),
        h('p', { class: 'small muted' }, t('years.help'), ' ', t('plan.netIsEstimate'), pay.usesEarlierYearTaxRates ? ` ${t('plan.earlierTaxRates')}` : ''));
    } else {
      figures = h('section', { class: 'card', id: 'violations', 'aria-labelledby': 'violations-h' },
        h('h2', { id: 'violations-h' }, t('adjust.notAllowed')),
        notice('critical', h('ul', {}, check.violations.map((v) => h('li', { class: 'stack-s violation' }, h('span', {}, violationText(v)), v.sourceUrl && sourceLinks([v], labelOf))))),
        h('div', { class: 'row' }, button(t('period.fix'), { variant: 'primary small', id: 'plan-fix', dataset: { handle: 'fix' }, onClick: fix })),
        h('p', { class: 'small muted' }, t('adjust.fixOrReset')));
    }

    // --- timeline ---
    const sheetOptions = { getPlan: planNow, ctx, roleOf, labelOf, onChange: (next) => commit(next), onFix: fix };
    const addButton = button(t('timeline.add'), { variant: 'small', id: 'period-add', dataset: { handle: 'add' }, onClick: () => openAddSheet(sheetOptions) });
    const undoButton = button(t('timeline.undo'), { variant: 'quiet small', id: 'plan-undo', disabled: history.length === 0, dataset: { handle: 'undo' }, onClick: undo });
    const resetButton = edited && button(t('adjust.reset'), { variant: 'quiet small', dataset: { handle: 'reset' }, onClick: () => { history.push(edits.get(index) ?? null); edits.delete(index); toast(t('adjust.resetDone')); draw('add'); } });
    const period = periodFor(data, [plan]);
    const useByDate = result.useBy?.date ?? null;
    const firstDay = plan.segments.map((s) => s.from).sort()[0];
    const arrivalLabel = t(ctx.isBirth ? (ctx.household.event.birthDate ? 'timeline.birth' : 'timeline.due') : 'timeline.takeover');
    const timelineCard = h('section', { class: 'card', 'aria-labelledby': 'timeline-h' },
      h('div', { class: 'row spread' }, h('h2', { id: 'timeline-h' }, t('timeline.title')), h('div', { class: 'row' }, resetButton, undoButton, addButton)),
      timelineLegend(),
      timeline({
        plan, ctx, roleOf, arrivalLabel, editable: true, range: { from: period.from, to: period.to }, useBy: useByDate,
        invalid: check.ok ? new Set() : periodsInViolation(packOf(ctx).toPeriods(plan, ctx), check.violations),
        onOpen: (at) => openPeriodSheet({ ...sheetOptions, index: at }),
        onPreview: (next) => {
          const live = packOf(ctx).validatePlan(next, ctx);
          status.textContent = live.ok ? t('adjust.valid') : `${t('adjust.notAllowed')}: ${violationText(live.violations[0])}`;
        },
        onCommit: (next, key) => commit(next, key),
      }),
      h('p', { class: 'small muted', id: 'timeline-marks' }, [
        firstDay && t('timeline.starts', { date: date(firstDay) }),
        t('timeline.mark', { mark: arrivalLabel, date: date(ctx.arrival) }),
        useByDate && t('timeline.useBy', { date: date(useByDate) }),
      ].filter(Boolean).join(' ')),
      h('p', { class: 'small muted' }, t('timeline.help')),
      status,
      h('details', {},
        h('summary', {}, t('timeline.showTable')),
        h('div', { class: 'scroll-x', tabindex: 0, role: 'group', 'aria-label': t('timeline.tableLabel') },
          h('table', {},
            h('caption', { class: 'visually-hidden' }, t('timeline.tableLabel')),
            h('thead', {}, h('tr', {}, ['timeline.col.who', 'timeline.col.what', 'timeline.col.from', 'timeline.col.to'].map((k) => h('th', { scope: 'col' }, t(k))), h('th', { scope: 'col', class: 'num' }, t('timeline.col.weekdays')))),
            h('tbody', {}, [...plan.segments].sort((a, b) => a.from.localeCompare(b.from)).map((s) => h('tr', {},
              h('td', {}, sentence(roleOf(s.parent))), h('td', {}, sentence(segmentWhat(s))),
              h('td', {}, date(s.from)), h('td', {}, date(s.to)), h('td', { class: 'num' }, num(packOf(ctx).segmentWeekdays(s, ctx.cal))))))))));

    const sections = [timelineCard, figures, shareCard];
    if (check.ok) {
      sections.push(untilKindergarten(plan), h('section', { class: 'card', id: 'income-dates', 'aria-labelledby': 'dates-h' },
        h('h2', { id: 'dates-h' }, t('dates.title')),
        h('p', { class: 'small muted' }, t('dates.help')),
        numberTable({
          id: 'dated-income', caption: t('dates.title'), labels: 2, strong: (row) => row.main,
          head: [{ text: t('dates.col.when'), copy: [t('timeline.col.from'), t('timeline.col.to')].join('\t') }, { text: t('dates.col.what'), copy: [t('recon.col.who'), t('dates.col.what')].join('\t') }, t('dates.col.amount')],
          groups: datesOver(plan, ctx, pay.years).map((y) => [
            ...y.rows.map((r) => {
              const role = r.parent ? sentence(roleOf(r.parent)) : '';
              const what = t(`dates.kind.${r.kind}`, { percent: r.percent === null || r.percent === undefined ? '' : num2(r.percent) });
              const dates = r.kind === 'lessHolidayPay' ? `${r.paidYear}\t${r.paidYear}` : `${r.from ?? ''}\t${r.to ?? ''}`;
              return [{ text: datesText(r), copy: dates }, { text: role ? `${role}: ${what}` : sentence(what), sub: r.laterYear && t('dates.laterYear', { year: y.year }), copy: `${role}\t${sentence(what)}` }, r.amount < 0 ? signedNum(r.amount) : num(r.amount)];
            }),
            Object.assign([{ text: String(y.year), copy: `${y.year}-01-01\t${y.year}-12-31` }, { text: t('recon.total'), copy: `\t${t('recon.total')}` }, num(y.total)], { main: true }),
          ]),
        })));
      const days = planPot(plan, ctx, off);
      scene.update(days);
      sections.push(h('section', { class: 'card', id: 'pot', 'aria-labelledby': 'pot-h' },
        h('h2', { id: 'pot-h' }, t('pot.title')), scene.el, h('p', { class: 'small muted' }, t('pot.key')), potDetails(days)));
    }
    if (check.ok) sections.push(reconciliation(packOf(ctx).reconcilePlan(plan, ctx), off));

    if (check.ok) {
      const first = plan.segments.map((s) => s.from).sort()[0] ?? ctx.arrival;
      const last = plan.segments.map((s) => s.to).sort().at(-1) ?? ctx.arrival;
      const lastKs = [...(plan.kontantstotteMonths ?? [])].sort().at(-1) ?? '';
      const to = [last.slice(0, 7), lastKs].sort().at(-1);
      sections.push(h('section', { class: 'card', 'aria-labelledby': 'income-h' },
        h('h2', { id: 'income-h' }, t('chart.title')),
        h('p', { class: 'small muted' }, t('chart.subtitle')),
        incomeChart(pay.monthly, first.slice(0, 7), to)));

      // --- every line with its rule ---
      const lineText = (line) => {
        const vars = {
          ...line,
          role: line.parent ? roleOf(line.parent) : '', from: line.from && date(line.from), to: line.to && date(line.to),
          bucket: line.bucket && t(`bucket.${line.bucket}`),
        };
        if (line.kind === 'benefit') return t(line.workPercent > 0 ? 'line.benefitGraded' : 'line.benefit', { ...vars, benefitPercent: num2(line.benefitPercent), workPercent: num2(line.workPercent), used: t('line.used', { weeks: weeks(line.benefitDaysUsed), days: num1(line.benefitDaysUsed) }) });
        if (line.kind === 'publicHolidayPause') return t('line.publicHolidayPause', { role: vars.role, count: line.count, dates: line.dates.map(date).join(', ') });
        if (line.kind === 'careLeave') return t(line.paidByEmployer ? 'line.careLeavePaid' : 'line.careLeaveUnpaid', vars);
        if (line.kind === 'kontantstotte') return t('line.kontantstotte', { count: line.months.length, first: formatMonth(line.months[0]), last: formatMonth(line.months.at(-1)), monthly: kr(line.monthlyAmount), total: kr(line.total) });
        if (line.kind === 'engangsstonad') return t(line.certain ? 'line.engangsstonad' : 'line.engangsstonadUncertain', { total: kr(line.total), role: t(`role.${line.toRole}`) });
        if (line.kind === 'unpaidLeave' && line.during) return t('line.unpaidLeaveDuring', vars);
        return t(`line.${line.kind}`, vars);
      };
      sections.push(h('section', { class: 'card', 'aria-labelledby': 'lines-h' },
        h('h2', { id: 'lines-h' }, t('lines.title')),
        h('p', { class: 'small muted' }, t('lines.help')),
        h('ul', { class: 'lines' }, explained.lines.map((line) => h('li', { class: 'explain-line' }, h('span', {}, sentence(lineText(line))), sourceLinks(line.rules, labelOf))))));

      sections.push(h('section', { class: 'card', 'aria-labelledby': 'todo-h' },
        h('h2', { id: 'todo-h' }, t('todo.title')),
        h('ul', { class: 'lines' }, explained.checklist.map((item) => h('li', { class: 'check-item' }, icon('check'), h('div', { class: 'stack-s' },
          h('span', {}, sentence(tCode('todo', item.code, {
            role: item.parent ? roleOf(item.parent) : '',
            date: item.firstBenefitDay ? date(item.firstBenefitDay) : item.latestNoticeDate ? date(item.latestNoticeDate) : '',
            weeks: item.noticeWeeks ?? '',
            count: item.count ?? '',
          }))),
          sourceLinks(item.rules, labelOf)))))));

      if (pay.notes.length) sections.push(notice('', h('ul', {}, pay.notes.map((n) => h('li', {}, tCode('note', n))))));
    }

    root.replaceChildren(heading, notNavNotice(), ...sections, linkButton([icon('back'), t('plan.back')], '#/plans', 'quiet'));
    const scroller = root.querySelector('.timeline-scroll');
    if (scroller && scrollLeft !== null) scroller.scrollLeft = scrollLeft;
    if (focusKey) root.querySelector(`[data-handle="${focusKey}"]`)?.focus();
  };
  draw();
}
