// The scenario format: what is saved on this device, downloaded as a file and put in a share link.
// { format: 'vugge-scenario', version: 2, country, answers, plan: { weight, index }, edits, own? }
// Version 2 added own ({ number }): the plan is one the user made (Min plan 1 to 5), and the plan
// itself is edits[plan.index]. Version 1 files and links are still read.
// It holds the answers (numbers, dates, yes/no and fixed choices only), the chosen plan and the
// plans changed by hand. data/schema/scenario.schema.json describes it; the browser checks files
// and links against that schema with the small validator below (no library), and a Node test
// checks that it agrees with ajv. Unknown fields are rejected, not removed.
import SCHEMA from '../generated/scenario-schema.js';
import { defaultAnswers, isComplete, isAvailableCountry } from './model.js';

export const FORMAT = 'vugge-scenario';
export const VERSION = 2;
// A share link longer than this is not offered; the file is.
export const MAX_LINK = 8000;
// The most a file or a link may hold once unpacked.
export const MAX_BYTES = 256 * 1024;
export { SCHEMA };

// --- the validator ---------------------------------------------------------------------------
// Understands the keywords the scenario schema uses, and refuses a schema with any other, so the
// two can never silently drift apart.
const KEYWORDS = new Set(['$schema', '$id', 'title', 'description', '$defs', '$ref', 'type', 'const', 'enum', 'anyOf', 'format',
  'pattern', 'minimum', 'maximum', 'exclusiveMinimum', 'properties', 'required', 'additionalProperties', 'propertyNames',
  'maxProperties', 'items', 'maxItems']);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const TYPES = {
  object: isObject,
  array: Array.isArray,
  string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  integer: (v) => Number.isInteger(v),
  boolean: (v) => typeof v === 'boolean',
  null: (v) => v === null,
};

function equal(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]));
  }
  return false;
}

// A real calendar day, like ajv-formats' "date" (without a time zone).
export function isDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return month >= 1 && month <= 12 && day >= 1 && day <= days;
}
const FORMATS = { date: isDate };

const patterns = new Map();
const regex = (p) => {
  if (!patterns.has(p)) patterns.set(p, new RegExp(p, 'u'));
  return patterns.get(p);
};

function resolve(ref, root) {
  const m = /^#\/\$defs\/([A-Za-z0-9]+)$/.exec(ref);
  if (!m || !Object.hasOwn(root.$defs ?? {}, m[1])) throw new Error(`unsupported $ref ${ref}`);
  return root.$defs[m[1]];
}

function check(schema, value, path, root, errors) {
  for (const key of Object.keys(schema)) if (!KEYWORDS.has(key)) throw new Error(`unsupported keyword ${key}`);
  const fail = (message) => { errors.push({ path: path || '/', message }); };
  const before = errors.length;
  if (schema.$ref !== undefined) check(resolve(schema.$ref, root), value, path, root, errors);
  if (schema.type !== undefined) {
    const types = [schema.type].flat();
    for (const type of types) if (!Object.hasOwn(TYPES, type)) throw new Error(`unsupported type ${type}`);
    if (!types.some((type) => TYPES[type](value))) { fail(`must be ${types.join(' or ')}`); return; }
  }
  if (schema.const !== undefined && !equal(value, schema.const)) fail(`must be ${JSON.stringify(schema.const)}`);
  if (schema.enum !== undefined && !schema.enum.some((option) => equal(value, option))) fail('must be one of the allowed values');
  if (schema.anyOf !== undefined && !schema.anyOf.some((branch) => { const e = []; check(branch, value, path, root, e); return e.length === 0; })) fail('must match one of the allowed forms');
  if (typeof value === 'string') {
    if (schema.format !== undefined) {
      if (!Object.hasOwn(FORMATS, schema.format)) throw new Error(`unsupported format ${schema.format}`);
      if (!FORMATS[schema.format](value)) fail(`must be a ${schema.format}`);
    }
    if (schema.pattern !== undefined && !regex(schema.pattern).test(value)) fail('has the wrong form');
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && !(value >= schema.minimum)) fail(`must be at least ${schema.minimum}`);
    if (schema.maximum !== undefined && !(value <= schema.maximum)) fail(`must be at most ${schema.maximum}`);
    if (schema.exclusiveMinimum !== undefined && !(value > schema.exclusiveMinimum)) fail(`must be more than ${schema.exclusiveMinimum}`);
  }
  if (Array.isArray(value)) {
    if (schema.maxItems !== undefined && value.length > schema.maxItems) fail(`must have at most ${schema.maxItems} items`);
    if (schema.items !== undefined) value.forEach((item, i) => check(schema.items, item, `${path}/${i}`, root, errors));
  }
  if (isObject(value)) {
    const keys = Object.keys(value);
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) fail(`must have ${key}`);
    if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) fail(`must have at most ${schema.maxProperties} fields`);
    for (const key of keys) {
      const at = `${path}/${key}`;
      if (schema.propertyNames !== undefined) check(schema.propertyNames, key, at, root, errors);
      if (schema.properties && Object.hasOwn(schema.properties, key)) check(schema.properties[key], value[key], at, root, errors);
      else if (schema.additionalProperties === false) errors.push({ path: at, message: 'is not allowed' });
      else if (isObject(schema.additionalProperties)) check(schema.additionalProperties, value[key], at, root, errors);
    }
  }
  return errors.length === before;
}

// { ok, errors: [{ path, message }] } for any value against a schema (the scenario schema by default).
export function validate(value, schema = SCHEMA) {
  const errors = [];
  check(schema, value, '', schema, errors);
  return { ok: errors.length === 0, errors };
}

// The schema, and what it cannot say: the country is the answers' country and one the app can
// calculate, and the answers are complete. Returns { ok, errors, reason } where reason is
// 'invalid', 'country' or 'incomplete'.
export function checkScenario(value) {
  const checked = validate(value);
  if (!checked.ok) return { ok: false, reason: 'invalid', errors: checked.errors };
  if (value.country !== value.answers.country || !isAvailableCountry(value.country)) return { ok: false, reason: 'country', errors: [{ path: '/country', message: 'is not a country the app can calculate' }] };
  if (!isComplete(value.answers)) return { ok: false, reason: 'incomplete', errors: [{ path: '/answers', message: 'is not complete' }] };
  return { ok: true, errors: [] };
}

// --- making a scenario -----------------------------------------------------------------------
// Only the fields the questions have today, so an answer kept from an older version of the app
// never ends up in a file.
function pick(template, source) {
  const out = {};
  for (const [key, fallback] of Object.entries(template)) {
    const value = source?.[key];
    out[key] = isObject(fallback) ? pick(fallback, value) : value === undefined ? fallback : value;
  }
  return out;
}

const copy = (value) => JSON.parse(JSON.stringify(value));

// The scenario for these answers, plan choice and changed plans ({ index: plan }).
export function toScenario({ answers, weight, index, edits = {}, kindergarten = null, own = null }) {
  const a = pick(defaultAnswers(), answers);
  return {
    format: FORMAT,
    version: VERSION,
    country: a.country,
    answers: copy(a),
    kindergarten: kindergarten ? { date: kindergarten.date, expected: kindergarten.expected } : null,
    plan: { weight, index },
    edits: copy(edits),
    ...(own ? { own: { number: own.number } } : {}),
  };
}

// --- share links ------------------------------------------------------------------------------
// The scenario as JSON, packed with deflate (CompressionStream) and written in base64url, for the
// part of a link after # (the fragment, which the browser never sends to a server).
async function pipe(bytes, transform, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new RangeError('too large');
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

export function toBase64url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) throw new SyntaxError('not base64url');
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export async function encodeShare(scenario) {
  const json = new TextEncoder().encode(JSON.stringify(scenario));
  return toBase64url(await pipe(json, new CompressionStream('deflate-raw')));
}

// The scenario in a share link's data, checked. Returns { ok, scenario } or { ok: false, reason }.
export async function decodeShare(data) {
  let value;
  let decompressor;
  try {
    decompressor = new DecompressionStream('deflate-raw');
  } catch {
    return { ok: false, reason: 'unsupported' };
  }
  try {
    if (data.length > MAX_BYTES) throw new RangeError('too large');
    const bytes = await pipe(fromBase64url(data), decompressor, MAX_BYTES);
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  return readScenario(value);
}

// A parsed value (from a file or a link) as a scenario: { ok, scenario } or { ok: false, reason }.
export function readScenario(value) {
  const checked = checkScenario(value);
  return checked.ok ? { ok: true, scenario: value } : { ok: false, reason: checked.reason, errors: checked.errors };
}

// The text of a file, as a scenario.
export function parseScenarioFile(text) {
  if (typeof text !== 'string' || text.length > MAX_BYTES) return { ok: false, reason: 'unreadable' };
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  return readScenario(value);
}

export const scenarioFile = (scenario) => `${JSON.stringify(scenario, null, 2)}\n`;
