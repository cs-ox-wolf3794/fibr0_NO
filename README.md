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
- **Your figures stay on your device** unless you choose to save a scenario publicly.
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

## How it runs

Everything is on GitHub. The site is plain HTML, CSS and JavaScript with no build step,
published to GitHub Pages by Actions. All data is JSON in this repository.

| Path | Contents |
|---|---|
| `index.html`, `css/`, `js/app/` | The interface |
| `js/engine/core/` | Country-neutral engine parts: rule loading, dates (no DOM) |
| `js/engine/no/` | The Norwegian country pack: household, entitlement, optimizer, explanations |
| `js/engine/countries.js` | The country registry the app and worker go through |
| `data/rules/<country>/` | Rule values with source links, one folder per country (`no`) |
| `data/scenarios/` | Publicly saved scenarios |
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
`node scripts/build-sources.mjs` to refresh the source index (`data/rules/<country>/sources.json`, one per registered country).

Values that are only proposed (for example in a government budget) are stored with
`"status": "proposed"` and are never used in calculations.

## Run locally

Requires Node 22 or newer (for tooling only).

Install the tooling once:

```
npm ci
npx playwright install chromium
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

## Font

The interface uses Inter, self-hosted in `fonts/` under the SIL Open Font License 1.1
(`fonts/Inter-OFL.txt`). No font or other file is loaded from another site.
