// Validates every JSON file in data/rules/<country> (for each registered country) against its
// schema in data/schema.
// Exits non-zero on any invalid file, unparseable JSON, or data without a schema.
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { COUNTRY_CODES, publisherOf } from './lib/rule-files.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

// data directory -> schema file used for every *.json in it
const TARGETS = [
  ...COUNTRY_CODES.map((code) => ({ dir: `data/rules/${code}`, schema: 'data/schema/rules.schema.json' })),
];

// files that use a schema of their own instead of their directory's
const OWN_SCHEMA = Object.fromEntries(COUNTRY_CODES.flatMap((code) => [
  [`data/rules/${code}/sources.json`, 'data/schema/sources.schema.json'],
  [`data/rules/${code}/bounds.json`, 'data/schema/rule-bounds.schema.json'],
  [`data/rules/${code}/quoted-values.json`, 'data/schema/quoted-values.schema.json'],
]));

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function listJson(dir) {
  try {
    return (await readdir(join(root, dir))).filter((f) => f.endsWith('.json')).sort();
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
addFormats(ajv);

// Each schema is compiled once: several countries share one, and Ajv refuses a second schema with the same id.
const compiled = new Map();
async function compile(schema) {
  if (!compiled.has(schema)) compiled.set(schema, ajv.compile(await readJson(join(root, schema))));
  return compiled.get(schema);
}

let checked = 0;
const problems = [];

for (const { dir, schema } of TARGETS) {
  const files = await listJson(dir);
  if (files.length === 0) continue;

  let validate;
  try {
    validate = await compile(schema);
  } catch (err) {
    problems.push(`${dir}: ${files.length} file(s) but schema ${schema} is missing or invalid (${err.message})`);
    continue;
  }

  for (const file of files) {
    const rel = `${dir}/${file}`;
    checked += 1;
    try {
      const data = await readJson(join(root, rel));
      if (OWN_SCHEMA[rel]) {
        const own = await compile(OWN_SCHEMA[rel]);
        if (!own(data)) for (const e of own.errors) problems.push(`${rel}: ${e.instancePath || '/'} ${e.message}`);
        continue;
      }
      if (!validate(data)) {
        for (const e of validate.errors) problems.push(`${rel}: ${e.instancePath || '/'} ${e.message}`);
      }
      // The schema lists every country's official domains; each country may cite only its own.
      const code = dir.split('/').at(-1);
      for (const rule of data.rules ?? []) {
        for (const v of rule.versions ?? []) {
          if (v.sourceUrl && !publisherOf(v.sourceUrl, code)) problems.push(`${rel}: ${rule.id} cites ${v.sourceUrl}, which is not an official ${code.toUpperCase()} domain`);
        }
      }
    } catch (err) {
      problems.push(`${rel}: ${err.message}`);
    }
  }
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s) in ${checked} file(s)`);
  process.exit(1);
}
console.log(`${checked} data file(s) valid`);
