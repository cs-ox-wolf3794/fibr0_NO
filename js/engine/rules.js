// Access to the rule data in data/rules. Pure: the caller supplies the parsed JSON files.
//
//   const rules = createRules(files);
//   rules.get('foreldrepenger.quotaDays', { birthOrTakeover: '2027-03-01' }).value
//
// Every lookup returns the value together with its source, so results can cite it.

export const RULE_FILES = [
  'foreldrepenger', 'uttak', 'beregning', 'permisjon', 'grunnbelop', 'kontantstotte', 'barnehage', 'holidays', 'tax', 'stotte',
];

export class RuleError extends Error {
  constructor(code, message, detail = {}) {
    super(message);
    this.name = 'RuleError';
    this.code = code;
    this.detail = detail;
  }
}

// readJson(name) -> parsed data/rules/<name>.json. Works with fetch in the browser and fs in Node.
export async function loadRules(readJson) {
  return createRules(await Promise.all(RULE_FILES.map((name) => readJson(name))));
}

const isInForce = (v) => (v.status ?? 'inForce') === 'inForce';
const covers = (v, date) => (v.validFrom === null || v.validFrom <= date) && (v.validTo === null || date <= v.validTo);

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

  // Grunnbeløpet on a given calendar date.
  const g = (date) => get('grunnbelop.amount', { date });

  const ref = (id, when) => {
    const r = get(id, when);
    return { ruleId: r.id, sourceUrl: r.sourceUrl };
  };

  return { get, proposed, g, ref, has: (id) => byId.has(id), ids: () => [...byId.keys()] };
}
