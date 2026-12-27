// App shell: header, navigation, routing between views, language and theme.
import { APP_NAME, COMPANY_NAME, COMPANY_URL, NAV_APPLY_URL } from './config.js';
import { h, icon, logo } from './dom.js';
import { t, setLanguage, LANGUAGES } from './i18n.js';
import { date } from './format.js';
import { state, save } from './store.js';
import { loadEngine } from './engine.js';
import { segmented, button } from './components/controls.js';
import { hasStaleRules } from '../engine/core/rules.js';
import { loadCountry } from '../engine/countries.js';

const root = document.getElementById('app');
let view;
let checkedOn = '';
let ruleFiles = [];
let renderId = 0;

const TABS = [
  { route: 'planner', icon: 'plans', label: 'nav.planner' },
  { route: 'mine', icon: 'saved', label: 'nav.scenarios' },
  { route: 'rules', icon: 'rules', label: 'nav.rules' },
];
const TITLES = { planner: 'nav.planner', plan: 'plan.title', rules: 'nav.rules', privacy: 'privacy.title', scenarios: 'scenarios.title' };
const renderers = {
  planner: () => import('./views/planner.js').then((m) => m.renderPlanner),
  plan: () => import('./views/plan.js').then((m) => m.renderPlan),
  rules: () => import('./views/rules.js').then((m) => m.renderRules),
  privacy: () => import('./views/privacy.js').then((m) => m.renderPrivacy),
  scenarios: () => import('./views/scenarios.js').then((m) => m.renderScenarios),
};
// The browser's own colour around the app (the address bar on phones), per theme.
const THEME_COLOR = { dark: '#0a0b0f', light: '#f3f4f7' };

function applyTheme() {
  const theme = state.theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
}

function parseRoute() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  if (name === 'plan' && /^\d+$/.test(arg ?? '')) return { name: 'plan', tab: 'planner', index: Number(arg) };
  if (name === 'rules' && arg) return { name, tab: name, arg: decodeURIComponent(arg) };
  if (name === 'privacy') return { name, tab: null };
  // A share link: the plan is in the fragment, which the browser never sends to a server.
  if (name === 's' && /^[A-Za-z0-9_-]+$/.test(arg ?? '')) return { name: 'scenarios', tab: 'mine', shared: arg };
  // Own and saved plans are one list; the address of the saved plans from before leads there.
  if (name === 'mine') return { name: 'scenarios', tab: 'mine' };
  if (name === 'scenarios') return { redirect: true };
  if (TABS.some((tab) => tab.route === name)) return { name, tab: name };
  return null;
}

// The notice that the rules may be out of date, from the rule files once they have loaded.
function staleNotice() {
  const today = new Date().toISOString().slice(0, 10);
  const { eventType, born, birthDate, date: plannedDate } = state.answers;
  const eventDate = eventType === 'birth' && born && birthDate ? birthDate : plannedDate;
  document.getElementById('rules-stale').hidden = !hasStaleRules(ruleFiles, today, eventDate && eventDate < today ? eventDate : today);
}

async function route(moveFocus = true) {
  // A saved or shared plan can be for another country than Norway: its code is fetched here.
  await loadCountry(state.answers.country);
  const current = parseRoute();
  // The shared plan is taken out of the address at once, so it is not kept in the history.
  if (current?.shared) history.replaceState(null, '', '#/mine');
  if (current?.redirect) {
    location.replace('#/mine');
    return;
  }
  if (!current) {
    // Everything else, the addresses of the earlier questions and plans pages included.
    location.replace('#/planner');
    return;
  }
  renderId += 1;
  const id = renderId;
  const isCurrent = () => id === renderId;
  for (const link of document.querySelectorAll('.tab')) {
    if (link.dataset.route === current.tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  view.dataset.ready = 'false';
  view.dataset.view = current.name;
  staleNotice();
  document.title = `${t(TITLES[current.name])} · ${APP_NAME}`;
  try {
    const render = await renderers[current.name]();
    if (isCurrent()) await render(view, isCurrent, current.index ?? current.arg);
  } catch (error) {
    console.error(error);
    if (isCurrent()) view.replaceChildren(h('h1', { tabindex: -1 }, t('error.title')), h('p', {}, t('error.text')));
  }
  if (!isCurrent()) return;
  if (current.shared) await showShared(current.shared);
  if (!isCurrent()) return;
  view.dataset.ready = 'true';
  if (moveFocus && !current.shared) {
    view.querySelector('h1')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

async function showShared(data) {
  const [{ decodeShare }, { openIncoming, incomingProblem }] = await Promise.all([
    import('./scenario.js'),
    import('./views/share.js'),
  ]);
  const read = await decodeShare(data);
  const reload = () => route(false);
  if (read.ok) openIncoming(read.scenario, 'link', reload);
  else incomingProblem(read.reason);
}

function buildShell() {
  const themeButton = button(icon(state.theme === 'light' ? 'moon' : 'sun'), {
    variant: 'icon-btn', id: 'theme-toggle', 'aria-label': t(state.theme === 'light' ? 'theme.toDark' : 'theme.toLight'),
    onClick: () => {
      state.theme = state.theme === 'light' ? 'dark' : 'light';
      save();
      applyTheme();
      buildShell();
      route(false).then(() => document.getElementById('theme-toggle')?.focus());
    },
  });
  view = h('div', { class: 'view' });
  root.replaceChildren(
    h('a', { class: 'skip-link', href: '#main', onClick: (e) => { e.preventDefault(); document.getElementById('main').focus(); } }, t('nav.skip')),
    h('div', { class: 'shell' },
      h('header', { class: 'topbar' },
        h('a', { class: 'brand', href: '#/planner', 'aria-label': t('nav.home', { app: APP_NAME }) }, logo(), h('span', {}, APP_NAME)),
        h('div', { class: 'topbar-tools' },
          segmented({
            label: t('language.label'), name: 'language', value: state.language,
            options: LANGUAGES.map((l) => ({ value: l, label: l.toUpperCase(), title: t(`language.${l}`) })),
            onChange: async (l) => {
              state.language = l;
              save();
              await setLanguage(l);
              buildShell();
              await route(false);
              document.querySelector('input[name="language"]:checked')?.focus();
            },
          }),
          themeButton)),
      h('nav', { class: 'tabs', 'aria-label': t('nav.label') },
        TABS.map((tab) => h('a', { class: 'tab', href: `#/${tab.route}`, dataset: { route: tab.route } }, icon(tab.icon), h('span', {}, t(tab.label))))),
      h('main', { id: 'main', tabindex: -1 },
        h('aside', { id: 'rules-stale', hidden: true },
          t('notice.staleRules'), ' ', h('a', { href: '#/rules' }, t('footer.seeRules'))),
        view),
      h('footer', { class: 'footer' },
        h('p', {}, t('notice.notNav'), ' ', h('a', { href: NAV_APPLY_URL, target: '_blank', rel: 'noopener noreferrer' }, t('notice.navLink'))),
        h('p', {}, t('footer.privacy'), ' ', h('a', { href: '#/privacy', id: 'privacy-link' }, t('footer.verify'))),
        verified(h('p', { id: 'rules-verified' })),
        byline())),
    h('div', { id: 'toast', class: 'toast', role: 'status' }));
}

// When the rules were last checked against their sources. Empty until the rules have loaded.
function verified(el = document.getElementById('rules-verified')) {
  el.hidden = !checkedOn;
  if (checkedOn) el.replaceChildren(t('footer.verified', { date: date(checkedOn) }), ' ', h('a', { href: '#/rules' }, t('footer.seeRules')));
  return el;
}

// "Vugge by fibr0", with the company name as a link. The text keeps {company} so the link can sit
// wherever the language puts it.
function byline() {
  const [before, after = ''] = t('footer.by', { app: APP_NAME }).split('{company}');
  return h('p', { class: 'byline' }, before, h('a', { href: COMPANY_URL, target: '_blank', rel: 'noopener noreferrer' }, COMPANY_NAME), after);
}

// The offline copy (sw.js) is only used when the page comes from a web server. A new version
// found during a visit waits; at the start of the next visit it takes over and the page reloads
// once, so that every file comes from the same version. Returns true when the page reloads.
const offlineCopy = () => 'serviceWorker' in navigator && /^https?:$/.test(location.protocol);

async function takeNewVersion() {
  if (!offlineCopy()) return false;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.waiting || !navigator.serviceWorker.controller) return false;
    const changed = await new Promise((resolve) => {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(true), { once: true });
      setTimeout(() => resolve(false), 3000);
      registration.waiting.postMessage('activate');
    });
    if (changed) location.reload();
    return changed;
  } catch {
    return false;
  }
}

function keepOfflineCopy() {
  if (!offlineCopy()) return;
  navigator.serviceWorker.register(new URL('../../sw.js', import.meta.url), { updateViaCache: 'none' }).catch((error) => console.warn(error));
}

async function start() {
  applyTheme();
  if (await takeNewVersion()) return;
  const failed = (error) => {
    console.error(error);
    root.replaceChildren(h('p', {}, `${APP_NAME}: could not load. Check your connection and reload the page.`));
  };
  try {
    await setLanguage(state.language);
  } catch (error) {
    failed(error);
    return;
  }
  // The page is drawn as soon as the texts are there. The rules follow: the views that need them
  // wait for them, and the footer and the notice about old rules are filled in when they arrive.
  buildShell();
  const engine = loadEngine().then((loaded) => {
    ({ checkedOn, files: ruleFiles } = loaded);
    verified();
    staleNotice();
  });
  window.addEventListener('hashchange', () => route());
  window.addEventListener('vugge:refresh-route', () => route());
  await route(false);
  try {
    await engine;
  } catch (error) {
    failed(error);
    return;
  }
  document.documentElement.dataset.ready = 'true';
  keepOfflineCopy();
}

start();
