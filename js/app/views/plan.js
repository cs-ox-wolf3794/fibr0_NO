// One plan in detail: figures, timeline (with manual adjustment), income per month, the rule
// behind every line, and what has to be applied for or agreed.
import { h, icon } from '../dom.js';
import { t, tCode, sentence } from '../i18n.js';
import { kr, num, num1, date, weeks, month as formatMonth } from '../format.js';
import { reconcilePlan } from '../../engine/reconcile.js';
import { validatePlan } from '../../engine/validate.js';
import { countDaysOff } from '../../engine/daysoff.js';
import { explainPlan } from '../../engine/explain.js';
import { segmentWeekdays } from '../../engine/plan.js';
import { button, linkButton, stat, notice, sourceLinks, toast } from '../components/controls.js';
import { timeline, timelineLegend } from '../components/timeline.js';
import { incomeChart } from '../components/chart.js';
import { currentComputation, ruleLabeller, notNavNotice, needsAnswers, daysAtHome, parentDaysAtHome, ownerLabel, incomeByYear, monthsIn, netCost, yearsCovering, payOver } from './shared.js';
import { amount } from '../components/controls.js';

export async function renderPlan(root, isCurrent, index) {
  const heading = h('h1', { tabindex: -1 }, t('plan.title'));
  root.replaceChildren(heading, h('div', { class: 'skeleton', role: 'status', 'aria-label': t('plans.calculating') }));
  const data = await currentComputation();
  const labelOf = await ruleLabeller();
  if (!isCurrent()) return;
  const candidate = data?.result?.frontier[index];
  if (!candidate) { root.replaceChildren(heading, needsAnswers()); return; }

  const { ctx, result, edits } = data;
  const roleOf = (parent) => t(`role.${ctx.people[parent].role}`);
  const pick = result.picks.find((p) => JSON.stringify(p.recipe) === JSON.stringify(candidate.recipe));
  const violationText = (v) => tCode('violation', v.code, { ...v, role: v.parent && ctx.people[v.parent] ? roleOf(v.parent) : '' });
  const segmentWhat = (s) => (s.type === 'benefit' ? t('segment.benefitWithPercent', { percent: s.benefitPercent, bucket: t(`bucket.${s.bucket}`) }) : t(`segment.${s.type}`));
  let adjust = false;

  // --- reconciliation: what the plan uses against what the household is entitled to ---
  const table = (id, caption, head, body) => h('div', { class: 'scroll-x', tabindex: 0, role: 'group', 'aria-label': caption },
    h('table', { id },
      h('caption', { class: 'visually-hidden' }, caption),
      h('thead', {}, h('tr', {}, head.map((text, i) => h('th', { scope: 'col', class: i === 0 ? '' : 'num' }, text)))),
      h('tbody', {}, body.map((row) => h('tr', {}, row.map((text, i) => (i === 0 ? h('th', { scope: 'row' }, text) : h('td', { class: 'num' }, text))))))));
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
          perParent(t('recon.row.percent'), (p) => (p.averageBenefitPercent === null ? '–' : `${num1(p.averageBenefitPercent)} %`)),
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
    const check = validatePlan(plan, ctx);
    // Amounts are shown for the years the plans have leave in (and this plan, if it was moved further).
    const pay = check.ok ? payOver(plan, ctx, yearsCovering([...result.frontier.map((c) => c.plan), plan], ctx)) : null;
    const off = check.ok ? (edited ? countDaysOff(plan, ctx) : candidate.daysOff) : null;
    const explained = check.ok ? explainPlan(plan, ctx) : null;
    const scrollLeft = root.querySelector('.timeline-scroll')?.scrollLeft ?? null;

    const status = h('p', { class: 'small', role: 'status', id: 'plan-status' }, check.ok ? t('adjust.valid') : t('adjust.invalid', { count: check.violations.length }));

    // --- figures, or what is wrong ---
    let figures;
    if (check.ok) {
      const time = daysAtHome(off);
      const years = incomeByYear(pay, ctx);
      const total = (key) => years.reduce((n, y) => n + y[key], 0);
      const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${kr(Math.abs(n))}`;
      figures = h('section', { class: 'card hero', id: 'figures', 'aria-label': t('plan.figures') },
        h('div', { class: 'row' }, h('span', { class: 'chip' }, t(pick ? `label.${pick.label}` : 'label.between')), edited && h('span', { class: 'chip' }, t('adjust.edited'))),
        h('p', { class: 'small muted' }, t('plan.totalExplained', { months: monthsIn(pay), from: pay.years.fromYear, to: pay.years.toYear })),
        h('div', { class: 'money-pair' },
          h('div', { class: 'stat' }, h('span', { class: 'label' }, t('plan.beforeTax')), amount(num(pay.gross), 'kr', 'hero')),
          h('div', { class: 'stat' }, h('span', { class: 'label' }, t('plan.afterTax')), amount(num(pay.estimatedNet), 'kr', 'hero'))),
        h('div', { class: 'stats' },
          h('div', { class: 'stat' }, h('span', { class: 'label' }, t('plan.timeAtHome')), h('strong', {}, weeks(time))),
          stat(t('plan.daysAtHome'), num1(time), t('unit.days')),
          stat(t('plan.netPerMonth'), num(pay.estimatedNet / monthsIn(pay)), 'kr'),
          stat(t('plan.netCostVersusWorking'), num(netCost(pay, ctx)), 'kr')),
        h('h3', {}, t('years.title')),
        table('income-years', t('years.title'),
          [t('recon.col.year'), t('plan.beforeTax'), t('plan.afterTax'), t('years.workingNet'), t('years.difference')],
          [...years.map((y) => [String(y.year), kr(y.gross), kr(y.net), kr(y.workingNet), signed(Math.round(y.net - y.workingNet))]),
            [t('recon.total'), kr(total('gross')), kr(total('net')), kr(total('workingNet')), signed(Math.round(total('net') - total('workingNet')))]]),
        h('p', { class: 'small muted' }, t('years.help'), ' ', t('plan.netIsEstimate'), pay.usesEarlierYearTaxRates ? ` ${t('plan.earlierTaxRates')}` : ''));
    } else {
      figures = h('section', { class: 'card', id: 'violations', 'aria-labelledby': 'violations-h' },
        h('h2', { id: 'violations-h' }, t('adjust.notAllowed')),
        notice('critical', h('ul', {}, check.violations.map((v) => h('li', { class: 'stack-s violation' }, h('span', {}, violationText(v)), v.sourceUrl && sourceLinks([v], labelOf))))),
        h('p', { class: 'small muted' }, t('adjust.fixOrReset')));
    }

    // --- timeline ---
    const adjustButton = button(t(adjust ? 'adjust.done' : 'adjust.start'), { variant: 'small', 'aria-pressed': String(adjust), dataset: { handle: 'adjust' }, onClick: () => { adjust = !adjust; draw('adjust'); } });
    const resetButton = edited && button(t('adjust.reset'), { variant: 'quiet small', onClick: () => { edits.delete(index); toast(t('adjust.resetDone')); draw('adjust'); } });
    const arrivalLabel = t(ctx.isBirth ? (ctx.household.event.birthDate ? 'timeline.birth' : 'timeline.due') : 'timeline.takeover');
    const timelineCard = h('section', { class: 'card', 'aria-labelledby': 'timeline-h' },
      h('div', { class: 'row spread' }, h('h2', { id: 'timeline-h' }, t('timeline.title')), h('div', { class: 'row' }, resetButton, adjustButton)),
      timelineLegend(),
      timeline({
        plan, ctx, roleOf, adjust, arrivalLabel,
        onPreview: (next) => {
          const live = validatePlan(next, ctx);
          status.textContent = live.ok ? t('adjust.valid') : `${t('adjust.notAllowed')}: ${violationText(live.violations[0])}`;
        },
        onCommit: (next, key) => { edits.set(index, next); draw(key); },
      }),
      h('p', { class: 'small muted' }, t('timeline.mark', { mark: arrivalLabel, date: date(ctx.arrival) })),
      adjust && h('p', { class: 'small muted' }, t('adjust.help')),
      status,
      h('details', {},
        h('summary', {}, t('timeline.showTable')),
        h('div', { class: 'scroll-x', tabindex: 0, role: 'group', 'aria-label': t('timeline.tableLabel') },
          h('table', {},
            h('caption', { class: 'visually-hidden' }, t('timeline.tableLabel')),
            h('thead', {}, h('tr', {}, ['timeline.col.who', 'timeline.col.what', 'timeline.col.from', 'timeline.col.to'].map((k) => h('th', { scope: 'col' }, t(k))), h('th', { scope: 'col', class: 'num' }, t('timeline.col.weekdays')))),
            h('tbody', {}, [...plan.segments].sort((a, b) => a.from.localeCompare(b.from)).map((s) => h('tr', {},
              h('td', {}, sentence(roleOf(s.parent))), h('td', {}, sentence(segmentWhat(s))),
              h('td', {}, date(s.from)), h('td', {}, date(s.to)), h('td', { class: 'num' }, num(segmentWeekdays(s, ctx.cal))))))))));

    const sections = [figures, timelineCard];
    if (check.ok) sections.push(reconciliation(reconcilePlan(plan, ctx), off));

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
        if (line.kind === 'benefit') return t(line.workPercent > 0 ? 'line.benefitGraded' : 'line.benefit', { ...vars, used: t('line.used', { weeks: weeks(line.benefitDaysUsed), days: num1(line.benefitDaysUsed) }) });
        if (line.kind === 'publicHolidayPause') return t('line.publicHolidayPause', { role: vars.role, count: line.count, dates: line.dates.map(date).join(', ') });
        if (line.kind === 'careLeave') return t(line.paidByEmployer ? 'line.careLeavePaid' : 'line.careLeaveUnpaid', vars);
        if (line.kind === 'kontantstotte') return t('line.kontantstotte', { count: line.months.length, first: formatMonth(line.months[0]), last: formatMonth(line.months.at(-1)), monthly: kr(line.monthlyAmount), total: kr(line.total) });
        if (line.kind === 'engangsstonad') return t(line.certain ? 'line.engangsstonad' : 'line.engangsstonadUncertain', { total: kr(line.total), role: t(`role.${line.toRole}`) });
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
