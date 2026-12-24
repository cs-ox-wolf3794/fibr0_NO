# Vugge

Vugge, by [fibr0](https://fibr0.com), is a Nordic parental leave optimizer. It helps parents
plan parental leave for the best balance of household pay and time at home, using only what
the rules allow. Norway (foreldrepenger) is supported today; Finland, Sweden, Denmark and
Iceland are planned as country packs. The app is available in Norwegian, English, Finnish
and Swedish.

**Vugge is not NAV and gives no official advice.** It is a planning aid. Applications are
made at [nav.no](https://www.nav.no/foreldrepenger), and NAV's decision is what counts.

Status: under development. See `plans/vugge.md`.

## Principles

- **Honest plans only.** No sick leave as a lever, and no plan that depends on a statement
  that is not true. Every line of a plan points to the rule that permits it.
- **No personal identifiers.** Vugge never asks for a national ID number, name, phone,
  email, address or employer name.
- **Nothing you type ever leaves your device.** No server of our own, no accounts, no cookies,
  no analytics. This is enforced by the browser and tested on every change; see [Privacy](#privacy).
- **Sourced rules.** Every rule value is stored with a link to the official page it came
  from (NAV, Lovdata, Skatteetaten) and the date it was last checked.

## What a plan shows

- The benefit period in weeks as NAV counts them (five benefit days per week), at 100 % or
  80 % coverage, and what belongs to the mother, the father or co-mother, and both.
- Public holidays: a public holiday on a weekday inside a benefit period uses a benefit day.
  For a parent whose employer pays salary on public holidays, a plan can pause the benefit
  on those days and take the benefit days later. Pay is the same; the time at home is longer.
- Paid holiday, including days carried over from the previous year.
- A reconciliation of every plan: weeks entitled, used and left, public holidays, and paid
  holiday year by year.
- A pot of days: ordinary leave as round balls, and the extra days the plan adds as stars
  above a dashed line. Extra means public holidays that save a benefit day, paid holiday next
  to the leave, care leave around the birth, and unpaid leave. Unpaid days are outlined and
  stated separately because they lower the income. NAV gives no more days than before.
- The income with the dates it covers, and the income from the birth until the child starts in
  barnehage. The start date is the month given in the questions, or else the date the child
  has a right to a place, and can be changed on the plan page. Every table of figures can be
  copied to a spreadsheet.
- The parents’ own choices, set on the plans page: an exact share of partial leave in decimals
  (37.5 %, for example), and unpaid leave after the leave or during it. During the leave the
  benefit is paused and continues afterwards. A table shows what the choices change compared
  with the automatic plan. They spread the benefit days over a longer time; they do not add any.
- The split of the shared period (fellesperioden). Parents can choose how many whole weeks the
  father or co-mother takes; the mother takes the rest. His share can only be used while the
  mother works or studies. Only the shared period moves: quota transfers that need illness or
  similar grounds are never planned.
- Weeks together on every plan, and a plan labelled "Most time together". It uses simultaneous
  leave from week 7 (one parent's quota with the other's shared period at 50 %, 150 % in
  total), holiday or unpaid leave alongside the other parent's leave, and the two weeks around
  the birth. More time together usually means fewer weeks with someone at home, and the plan
  says how many.

### Not covered in 1.0

- **Two fathers (adoption or surrogacy).** NAV splits the period differently for surrogacy
  followed by stepchild adoption and for joint adoption, and those rules are not in the data
  yet. The app says so and links to nav.no rather than showing a plan. This is on the roadmap.
- Other countries are shown as "In roadmap" and cannot be chosen.

## How it runs

Everything is on GitHub. The site is plain HTML, CSS and JavaScript with no build step,
published to GitHub Pages by Actions. All data is JSON in this repository;
`scripts/build-modules.mjs` turns it into ES modules in `js/generated/` (committed), so the
browser loads rules and texts with `import()` like the rest of the code and never requests data.
After it has been opened once, the app also works offline.

| Path | Contents |
|---|---|
| `index.html`, `css/`, `js/app/` | The interface |
| `js/engine/core/` | Country-neutral engine parts: rule loading, dates (no DOM) |
| `js/engine/no/` | The Norwegian country pack: household, entitlement, optimizer, explanations |
| `js/engine/countries.js` | The country registry the app and worker go through |
| `data/rules/<country>/` | Rule values with source links, one folder per country (`no`) |
| `data/i18n/` | Texts in Norwegian, English, Finnish and Swedish |
| `js/generated/` | ES modules generated from `data/` and the list of site files (`npm run build:modules`; do not edit) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline copy (service worker), app manifest and icons (`npm run make:icons`) |
| `scripts/`, `tests/` | Tooling used by Actions; not shipped to the site |

## Rule data

Rule values live in `data/rules/<country>/` (for Norway `data/rules/no/`). Each value has the official page it was read from, a
word-for-word quote from that page, and the date it was last checked. Nothing is entered
from memory.

```
npm run check:sources
npm run check:sources:live
```

The first command checks that every value has a source. The second requests every source
page and confirms that each quote is still on it. After editing a rule file, run
`node scripts/build-sources.mjs` to refresh the source index (`data/rules/<country>/sources.json`, one per registered country),
and `npm run build:modules` to refresh the modules the browser loads.

Values that are only proposed (for example in a government budget) are stored with
`"status": "proposed"` and are never used in calculations.

The Norway rule-review workflow runs scheduled, read-only checks. Run
`node scripts/check-rules.mjs --dry-run` to see the same results locally. Each rule gets one
of three checks:

- **Extracted number** (`bounds.json`): the current number is read from the page and
  compared, with sanity bounds. Used for G and the kindergarten maximum fee.
- **Values in quote** (`quoted-values.json`): the important rules (quotas, total weeks,
  coverage, 6G, the simultaneous-leave limits, the activity threshold, tax, grants and
  benefit amounts) must state every stored number in their quote, and the quote must still be
  on the official page. If the page changes a number, the quote no longer matches and the
  rule is reported. A unit test checks the stored numbers against the quotes on every change.
- **Quote only**: the remaining rules are reported when their quote disappears from the page.

Changed or unreadable sources are reported in one tracking issue; a maintainer
must verify the applicable dates and values and submit corrections through normal
review and CI. The checker has no permission to update or publish rule data.

## Privacy

Nothing you type ever leaves your device. The site is a set of static files; Vugge has no
server of its own, no accounts, no cookies, no analytics and no third-party requests. The
view *Verify it yourself* (`#/privacy`, linked in the footer) shows the same facts in the app,
and has a button that deletes everything Vugge keeps on the device.

**What is stored where**

| Where | What |
|---|---|
| `localStorage` key `vugge.state.v1` | The answers to the questions, how far they got, the language, the theme, the slider between money and time, and the chosen barnehage start. Never sent anywhere. |
| `localStorage` key `fibr0.state.v1` | Only from versions before the rename; moved to `vugge.state.v1` once and removed. |
| Cache Storage `vugge-<version>` | The service worker's copy of the site's own files (the list in `js/generated/precache.js`), so the app works offline. No answers, no figures. |

There are no cookies, no IndexedDB, no sessionStorage and nothing on any server.

**What the host sees.** GitHub Pages serves the files. Like any web server it sees the IP
address, the time, the browser (user agent) and which static files were requested. Those files
are the same for everyone, requests carry no query string and no body, and the page sends no
referrer (`<meta name="referrer" content="no-referrer">`). Nothing typed or chosen in the app
is ever part of a request.

**How it is enforced**

- A Content Security Policy in `index.html` with `connect-src 'none'`: the browser refuses
  every `fetch`, XHR, beacon, WebSocket or EventSource from the page. Scripts, styles, fonts and
  images may only come from the site itself, and forms may not be submitted anywhere.
- No `fetch` in the app: rules and texts are ES modules generated from `data/`
  (`js/generated/`). Only the service worker (`sw.js`) fetches, and only the site's own files
  listed in `js/generated/precache.js`.
- `tests/engine/privacy-static.test.mjs` scans every file in `js/` and `sw.js` and fails on
  `fetch(` outside `sw.js`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `EventSource`,
  `document.cookie`, `indexedDB`, `<form`, `window.open(`, a non-relative `import()`, and any
  navigation (`location`, `.href =`, `.src =`) except an explicit allowlist of literal hash
  routes. It also checks the policy in `index.html`.
- `tests/e2e/privacy.spec.mjs` runs a whole session in Chromium (questions, plans, adjusting a
  plan, rules search, the privacy view, all four languages, both themes, reload and reload in
  airplane mode) and records every request of the page, the optimizer worker and the service
  worker. It fails on any request to another origin, any method but GET, any query string or
  body, any file not in the precache list, any request after loading other than a module from
  the list, any cookie, any CSP violation, any `localStorage` key not starting with `vugge.`,
  and any IndexedDB database.

**Check it yourself.** Open the site once, turn on airplane mode and reload: it still works. Or
open the browser's developer tools, choose Network and type a salary: no request appears. The
source code and the tests are in this repository.

## Run locally

Requires Node 22 or newer (for tooling only).

Install the tooling once:

```
npm ci
npx playwright install chromium firefox webkit
```

Start the site at http://localhost:4173/ (add a port number to use another one, for
example `node scripts/serve.mjs 8080`):

```
npm run serve
```

Check data files against their schemas, run the engine and script tests, and run the
browser tests:

```
npm run validate:data
npm test
npm run test:e2e
```

After changing anything in `data/`, or any file the site serves, regenerate `js/generated/`
(CI fails when it is stale: `npm run build:modules -- --check`):

```
npm run build:modules
```

Redraw the app icons in `icons/` from `favicon.svg` (needs Playwright's Chromium):

```
npm run make:icons
```

Check that the Norwegian, English, Finnish and Swedish texts match and that nothing the app shows lacks a text:

```
npm run check:i18n
```

Time the optimizer on the sample households (fails if the slowest takes more than 500 ms):

```
npm run bench
```

## Domain

The site is served at https://vugge.fibr0.com. The `CNAME` file in the repository root holds
the domain and is copied into the published site by `.github/workflows/deploy.yml`. The owner
must, once:

1. Add a DNS `CNAME` record for `vugge` (in the `fibr0.com` zone) pointing to
   `cs-ox-wolf3794.github.io`.
2. In the repository's Settings > Pages, set the custom domain to `vugge.fibr0.com` and turn on
   *Enforce HTTPS* once the certificate is issued.
3. Rename the GitHub repository from `fibr0_NO` to `vugge`.

Select **GitHub Actions** as the Pages source. A push to `main` must pass CI before
the Pages workflow publishes that same commit. Check the CI and Pages runs for the
release commit and open the live site in a fresh browser context to verify the update.
To roll back, revert the release change in a new commit and let CI and Pages deploy
that commit; do not rewrite `main`. Existing offline copies are refreshed on a later
visit, so verify the updated site after opening it again.

## Font

The interface uses Inter, self-hosted in `fonts/` under the SIL Open Font License 1.1
(`fonts/Inter-OFL.txt`). No font or other file is loaded from another site.
