// "Verify it yourself": what this page has loaded, the Content Security Policy the browser
// enforces, what is stored on this device, what the host can see, how to check it without
// trusting the app, and a button that deletes everything the app keeps on this device.
import { h, icon } from '../dom.js';
import { t } from '../i18n.js';
import { num } from '../format.js';
import { KEY, OLD_KEY } from '../store.js';
import { SCENARIOS_KEY } from '../storage.js';
import { SOURCE_URL, PRIVACY_TEST_URL } from '../config.js';
import { button, notice, openSheet } from '../components/controls.js';

// What each key the app writes holds.
const STORED = { [KEY]: 'privacy.stored.state', [SCENARIOS_KEY]: 'privacy.stored.scenarios' };
const ours = (key) => key.startsWith('vugge.') || key === OLD_KEY;

const KINDS = [
  ['page', /(\/|\.html)$/], ['script', /\.m?js$/], ['style', /\.css$/], ['font', /\.woff2?$/],
  ['image', /\.(png|svg|ico)$/], ['manifest', /\.webmanifest$/],
];
const KIND_TEXT = {
  page: () => t('privacy.kind.page'), script: () => t('privacy.kind.script'), style: () => t('privacy.kind.style'), font: () => t('privacy.kind.font'),
  image: () => t('privacy.kind.image'), manifest: () => t('privacy.kind.manifest'), other: () => t('privacy.kind.other'),
};
const kindOf = (path) => KINDS.find(([, pattern]) => pattern.test(path))?.[0] ?? 'other';

// Every file the browser has loaded for this page, in the order it loaded them.
function loadedFiles() {
  const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')];
  const seen = new Set();
  const files = [];
  for (const entry of entries) {
    const url = new URL(entry.name);
    const own = url.origin === location.origin;
    const shown = own ? url.pathname : url.href;
    if (seen.has(shown)) continue;
    seen.add(shown);
    files.push({ shown, own, kind: own ? kindOf(url.pathname) : 'other' });
  }
  return files;
}

function filesCard() {
  const files = loadedFiles();
  const foreign = files.filter((f) => !f.own);
  const counts = Object.keys(KIND_TEXT).map((kind) => [kind, files.filter((f) => f.kind === kind).length]).filter(([, n]) => n > 0);
  return h('section', { class: 'card', 'aria-labelledby': 'privacy-files-h', id: 'privacy-files' },
    h('h2', { id: 'privacy-files-h' }, t('privacy.files.title')),
    h('p', {}, t('privacy.files.text')),
    foreign.length === 0
      ? notice('good', h('p', {}, t('privacy.files.allOwn', { count: num(files.length), host: location.host })))
      : notice('critical', h('p', {}, t('privacy.files.foreign', { count: num(foreign.length) })), h('ul', {}, foreign.map((f) => h('li', {}, h('code', {}, f.shown))))),
    h('ul', { class: 'privacy-kinds' }, counts.map(([kind, n]) => h('li', { class: 'chip small-chip' }, `${KIND_TEXT[kind]()}: ${num(n)}`))),
    h('details', { class: 'privacy-files' },
      h('summary', {}, t('privacy.files.show', { count: num(files.length) })),
      h('ol', { class: 'file-list' }, files.map((f) => h('li', {}, h('code', {}, f.shown), h('span', { class: 'muted small' }, KIND_TEXT[f.kind]()))))),
    h('p', { class: 'small muted' }, t('privacy.files.worker')));
}

function policyCard() {
  const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '';
  const directives = policy.split(';').map((d) => d.trim()).filter(Boolean);
  return h('section', { class: 'card', 'aria-labelledby': 'privacy-csp-h', id: 'privacy-csp' },
    h('h2', { id: 'privacy-csp-h' }, t('privacy.csp.title')),
    h('p', {}, t('privacy.csp.text')),
    h('ul', { class: 'privacy-points' },
      h('li', {}, h('code', {}, "connect-src 'none'"), ' ', t('privacy.csp.connect')),
      h('li', {}, h('code', {}, "default-src 'self'"), ' ', t('privacy.csp.self')),
      h('li', {}, h('code', {}, "form-action 'none'"), ' ', t('privacy.csp.form'))),
    directives.length
      ? h('div', { class: 'stack-s' }, h('h3', {}, t('privacy.csp.label')), h('ul', { class: 'policy', id: 'privacy-policy' }, directives.map((d) => h('li', {}, h('code', {}, d)))))
      : notice('warning', h('p', {}, t('privacy.csp.missing'))));
}

function readStorage() {
  try {
    return Object.keys(localStorage).sort().map((key) => ({ key, value: localStorage.getItem(key) ?? '' }));
  } catch {
    return [];
  }
}

const pretty = (value) => {
  try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; }
};

// The service worker's copies: [{ name, count }].
async function offlineCopies() {
  if (!('caches' in window)) return [];
  try {
    const names = await caches.keys();
    return Promise.all(names.map(async (name) => ({ name, count: (await (await caches.open(name)).keys()).length })));
  } catch {
    return [];
  }
}

function storedCard(stored, copies) {
  return h('section', { class: 'card', 'aria-labelledby': 'privacy-stored-h', id: 'privacy-stored' },
    h('h2', { id: 'privacy-stored-h' }, t('privacy.stored.title')),
    h('p', {}, t('privacy.stored.text')),
    stored.length === 0
      ? h('p', { class: 'muted' }, t('privacy.stored.none'))
      : h('ul', { class: 'stack-s', id: 'privacy-keys' }, stored.map(({ key, value }) => h('li', { class: 'stored-key stack-s' },
        h('div', { class: 'row spread' }, h('code', {}, key), h('span', { class: 'muted small' }, t('privacy.stored.size', { count: num(value.length) }))),
        h('p', { class: 'small' }, t(STORED[key] ?? (ours(key) ? 'privacy.stored.old' : 'privacy.stored.unknown'))),
        h('details', {}, h('summary', { class: 'small' }, t('privacy.stored.showValue')),
          h('pre', { class: 'stored-value', tabindex: 0 }, pretty(value)))))),
    copies.length === 0
      ? h('p', { class: 'small muted', id: 'privacy-cache' }, t('privacy.stored.noCache'))
      : h('p', { class: 'small', id: 'privacy-cache' }, copies.map(({ name, count }) => t('privacy.stored.cache', { count: num(count), version: name.replace(/^vugge-/, '') })).join(' ')),
    h('p', { class: 'small' }, t('privacy.stored.nothingElse')));
}

const external = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

function hostCard() {
  return h('section', { class: 'card', 'aria-labelledby': 'privacy-host-h' },
    h('h2', { id: 'privacy-host-h' }, t('privacy.host.title')),
    h('p', {}, t('privacy.host.text')),
    h('p', {}, t('privacy.host.never')));
}

function checkCard() {
  return h('section', { class: 'card', 'aria-labelledby': 'privacy-check-h' },
    h('h2', { id: 'privacy-check-h' }, t('privacy.check.title')),
    h('ol', { class: 'privacy-steps' },
      h('li', {}, t('privacy.check.offline')),
      h('li', {}, t('privacy.check.devtools')),
      h('li', {}, t('privacy.check.source'), ' ', external(SOURCE_URL, t('privacy.check.sourceLink'))),
      h('li', {}, t('privacy.check.ci'), ' ', external(PRIVACY_TEST_URL, t('privacy.check.ciLink')))));
}

// Deletes everything the app keeps in this browser: its storage keys, the service worker and
// its copies of the site's files.
async function deleteEverything() {
  try {
    for (const key of Object.keys(localStorage)) if (ours(key)) localStorage.removeItem(key);
  } catch { /* blocked storage holds nothing */ }
  if ('serviceWorker' in navigator) {
    for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
  }
  if ('caches' in window) {
    for (const name of await caches.keys()) await caches.delete(name);
  }
}

function deleteCard() {
  const open = () => {
    const sheet = openSheet(t('privacy.delete.confirmTitle'), h('div', { class: 'stack' },
      h('p', {}, t('privacy.delete.confirmText')),
      h('div', { class: 'row' },
        button(t('privacy.delete.confirm'), { variant: 'danger', id: 'delete-confirm', onClick: async () => {
          sheet.close();
          // Go to the start first, so nothing on this page can write again after the delete.
          location.replace('#/planner');
          await new Promise((resolve) => { setTimeout(resolve, 0); });
          await deleteEverything();
          location.reload();
        } }),
        button(t('privacy.delete.cancel'), { variant: 'quiet', onClick: () => sheet.close() }))));
  };
  return h('section', { class: 'card', 'aria-labelledby': 'privacy-delete-h' },
    h('h2', { id: 'privacy-delete-h' }, t('privacy.delete.title')),
    h('p', {}, t('privacy.delete.text')),
    h('div', {}, button([icon('cross'), t('privacy.delete.button')], { variant: 'danger', id: 'delete-everything', onClick: open })));
}

export async function renderPrivacy(root, isCurrent) {
  const heading = h('h1', { tabindex: -1 }, t('privacy.title'));
  root.replaceChildren(heading);
  const copies = await offlineCopies();
  if (!isCurrent()) return;
  root.replaceChildren(heading,
    h('p', { class: 'lead' }, t('privacy.intro')),
    filesCard(),
    policyCard(),
    storedCard(readStorage(), copies),
    hostCard(),
    checkCard(),
    deleteCard());
}
