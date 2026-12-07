// Times the optimizer on the fixture households. Exits 1 if any household's median run is
// over the limit. Usage: node scripts/bench-optimize.mjs [limitMs]
import { readFile } from 'node:fs/promises';
import { loadRules } from '../js/engine/rules.js';
import { createContext } from '../js/engine/plan.js';
import { optimize } from '../js/engine/optimize.js';
import { FIXTURES } from '../tests/engine/optimize-fixtures.mjs';

const limit = Number(process.argv[2]) || 500;
const RUNS = 7;
const rules = await loadRules(async (name) => JSON.parse(await readFile(new URL(`../data/rules/${name}.json`, import.meta.url), 'utf8')));

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
let worst = 0;
for (const [name, household] of Object.entries(FIXTURES)) {
  const times = [];
  let result;
  for (let i = 0; i < RUNS; i += 1) {
    const started = performance.now();
    // The context is built inside the timing: it is part of what the user waits for.
    result = optimize(createContext(household, rules));
    times.push(performance.now() - started);
  }
  const ms = median(times);
  worst = Math.max(worst, ms);
  console.log(`${name.padEnd(22)} median ${ms.toFixed(0).padStart(4)} ms   ${String(result.stats.valid).padStart(5)} valid plans, ${result.frontier.length} on the frontier, ${result.picks.length} picks`);
}
console.log(`Slowest median: ${worst.toFixed(0)} ms (limit ${limit} ms)`);
if (worst > limit) {
  console.error('Optimizer is over the time limit');
  process.exit(1);
}
