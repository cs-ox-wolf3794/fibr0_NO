# Fibr0

Fibr0 helps people living in Norway plan parental leave (foreldrepenger) for the best
balance of household pay and time at home, using only what the rules allow.

**Fibr0 is not NAV and gives no official advice.** It is a planning aid. Applications are
made at [nav.no](https://www.nav.no/foreldrepenger), and NAV's decision is what counts.

Status: under development. See `plans/fibr0-parental-leave-optimizer.md`.

## Principles

- **Honest plans only.** No sick leave as a lever, and no plan that depends on a statement
  that is not true. Every line of a plan points to the rule that permits it.
- **No personal identifiers.** Fibr0 never asks for a national ID number, name, phone,
  email, address or employer name.
- **Your figures stay on your device** unless you choose to save a scenario publicly.
- **Sourced rules.** Every rule value is stored with a link to the official page it came
  from (NAV, Lovdata, Skatteetaten) and the date it was last checked.

## How it runs

Everything is on GitHub. The site is plain HTML, CSS and JavaScript with no build step,
published to GitHub Pages by Actions. All data is JSON in this repository.

| Path | Contents |
|---|---|
| `index.html`, `css/`, `js/app/` | The interface |
| `js/engine/` | The rules engine (no DOM) |
| `data/rules/` | Rule values with source links |
| `data/scenarios/` | Publicly saved scenarios |
| `scripts/`, `tests/` | Tooling used by Actions; not shipped to the site |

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
