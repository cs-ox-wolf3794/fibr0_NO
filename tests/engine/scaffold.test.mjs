import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { APP_NAME } from '../../js/app/config.js';

test('app name is defined in one place', () => {
  assert.equal(APP_NAME, 'Vugge');
});

test('index.html has a same-origin Content Security Policy and no inline script', async () => {
  const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  assert.match(html, /Content-Security-Policy" content="default-src 'self'/);
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html, /https?:\/\/(?!www\.nav\.no)/);
});
