import { addDays } from './dates.js';

// Access to a country's rule data in data/rules/<country>/. Pure and country-neutral: the
// caller supplies the parsed JSON files (each country pack lists its own file names).
//
//   const rules = createRules(files);
//   rules.get('foreldrepenger.quotaDays', { birthOrTakeover: '2027-03-01' }).value
//
// Every lookup returns the value together with its source, so results can cite it.

export class RuleError extends Error {
  constructor(code, message, detail = {}) {
    super(message);
    this.name = 'RuleError';
    this.code = code;
    this.detail = detail;
  }
}

// readJson(name) -> parsed data/rules/<country>/<name>.json for each name in `names`.
// Works with fetch in the browser and fs in Node.
export async function loadRules(readJson, names) {
  if (!Array.isArray(names) || names.length === 0) throw new RuleError('noRuleFiles', 'loadRules needs the list of rule files');
  return createRules(await Promise.all(names.map((name) => readJson(name))));
}

const isInForce = (v) => (v.status ?? 'inForce') === 'inForce';
const covers = (v, date) => (v.validFrom === null || v.validFrom <= date) && (v.validTo === null || date <= v.validTo);

export function hasStaleRules(files, today, asOf = today) {
  const cutoff = addDays(today, -45);
  return files.some(({ rules }) => rules.some(({ appliesBy, versions }) => {
    const adopted = versions.filter(isInForce);
    if (adopted.some((v) => (v.validTo === null || v.validTo >= asOf) && v.checkedOn < cutoff)) return true;
    if (appliesBy !== 'incomeYear' || adopted.some((v) => covers(v, asOf))) return false;
    const fallback = adopted.filter((v) => v.validFrom && v.validFrom <= asOf)
      .sort((a, b) => a.validFrom.localeCompare(b.validFrom)).at(-1);
    return Boolean(fallback && fallback.checkedOn < cutoff);
  }));
}

export function createRules(files) {
  const byId = new Map();
  for (const file of files) {
    for (const rule of file.rules) {
      if (byId.has(rule.id)) throw new RuleError('duplicateRule', `Rule ${rule.id} is defined twice`);
      byId.set(rule.id, rule);
    }
  }

  function rule(id) {
    const r = byId.get(id);
    if (!r) throw new RuleError('unknownRule', `No rule with id ${id}`, { id });
    return r;
  }

  // when: { birthOrTakeover?, date?, incomeYear? }. The rule's appliesBy picks which one is used.
  function get(id, when = {}) {
    const r = rule(id);
    const versions = r.versions.filter(isInForce);
    let date;
    if (r.appliesBy === 'birthOrTakeover') date = when.birthOrTakeover;
    else if (r.appliesBy === 'incomeYear') date = when.incomeYear ? `${when.incomeYear}-07-01` : undefined;
    else date = when.date;

    // Rules with a single open-ended version need no date.
    if (date === undefined) {
      if (versions.length === 1 && versions[0].validTo === null && versions[0].validFrom === null) date = '9999-01-01';
      else throw new RuleError('missingDate', `Rule ${id} needs a ${r.appliesBy} date`, { id, appliesBy: r.appliesBy });
    }

    let version = versions.find((v) => covers(v, date));
    let fallback = false;
    if (!version && r.appliesBy === 'incomeYear') {
      // Rates for a later year are not adopted yet: use the latest adopted year and say so.
      const earlier = versions.filter((v) => v.validFrom !== null && v.validFrom <= date).sort((a, b) => a.validFrom.localeCompare(b.validFrom));
      version = earlier.at(-1);
      fallback = Boolean(version);
    }
    if (!version) {
      throw new RuleError('noVersionForDate', `Rule ${id} has no value for ${date}`, { id, date, appliesBy: r.appliesBy });
    }
    return {
      id,
      label: r.label,
      value: version.value,
      unit: version.unit,
      validFrom: version.validFrom,
      sourceUrl: version.sourceUrl,
      sourceQuote: version.sourceQuote,
      checkedOn: version.checkedOn,
      note: version.note,
      fallback,
    };
  }

  // Proposed (not adopted) versions of a rule, for warnings only. Never used in calculations.
  function proposed(id) {
    return rule(id).versions.filter((v) => v.status === 'proposed').map((v) => ({
      id, value: v.value, unit: v.unit, validFrom: v.validFrom, sourceUrl: v.sourceUrl, note: v.note,
    }));
  }

  const ref = (id, when) => {
    const r = get(id, when);
    return { ruleId: r.id, sourceUrl: r.sourceUrl };
  };

  return { get, proposed, ref, has: (id) => byId.has(id), ids: () => [...byId.keys()] };
}
