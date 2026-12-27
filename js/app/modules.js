// The rule data reaches the browser as ES modules generated from data/rules/ by
// scripts/build-modules.mjs (js/generated/rules-<code>.js), loaded with import() like the app's
// own code (the texts likewise, in i18n.js). The app itself never requests anything by script;
// the page's Content Security Policy (connect-src 'none') would not let it.
import { countryPack, loadCountry } from '../engine/countries.js';

// { pack, files, rules, checkedOn } for a registered country. The module name comes from the
// registry, never from input.
export async function loadRuleModule(country) {
  await loadCountry(country);
  const pack = countryPack(country);
  const module = await import(`../generated/rules-${pack.code}.js`);
  return { pack, files: module.default, rules: pack.createRules(module.default), checkedOn: module.checkedOn };
}
