// The QR Code encoder in js/app/qr.js: Reed–Solomon against the ISO/IEC 18004 examples, the
// structure of the symbol, and a round trip through an independent decoder (jsQR, dev only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import jsQR from 'jsqr';
import {
  qrMatrix, reedSolomon, codewords, formatBits, versionBits, versionFor, capacity, dataCodewords, sizeOf,
  alignmentPositions, penalty, textBytes, MAX_BYTES,
} from '../../js/app/qr.js';
import { encodeShare } from '../../js/app/scenario.js';

// Decodes a module matrix with jsQR: 4 modules of quiet zone, `scale` pixels per module.
function decode({ modules, size }, scale = 3) {
  const quiet = 4;
  const n = (size + quiet * 2) * scale;
  const rgba = new Uint8ClampedArray(n * n * 4).fill(255);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!modules[y][x]) continue;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const at = (((y + quiet) * scale + dy) * n + (x + quiet) * scale + dx) * 4;
          rgba[at] = 0; rgba[at + 1] = 0; rgba[at + 2] = 0;
        }
      }
    }
  }
  return jsQR(rgba, n, n, { inversionAttempts: 'dontInvert' });
}

// A small deterministic random generator, so a failure can be repeated.
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const bitsAt = (modules, places) => places.reduce((n, [x, y], i) => n | ((modules[y][x] ? 1 : 0) << i), 0);
// The two copies of the 15 format bits (bit 0 first), as ISO/IEC 18004 places them.
function formatCopies({ modules, size }) {
  const first = [];
  for (let i = 0; i <= 5; i += 1) first.push([8, i]);
  first.push([8, 7], [8, 8], [7, 8]);
  for (let i = 9; i < 15; i += 1) first.push([14 - i, 8]);
  const second = [];
  for (let i = 0; i < 8; i += 1) second.push([size - 1 - i, 8]);
  for (let i = 8; i < 15; i += 1) second.push([8, size - 15 + i]);
  return [bitsAt(modules, first), bitsAt(modules, second)];
}

test('Reed–Solomon codewords match the ISO/IEC 18004 examples (version 1-M)', () => {
  // Annex I: "01234567" in numeric mode.
  assert.deepEqual(reedSolomon([16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17], 10),
    [165, 36, 212, 193, 237, 54, 199, 135, 44, 85]);
  // "HELLO WORLD" in alphanumeric mode.
  assert.deepEqual(reedSolomon([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10),
    [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('sizes, capacities and alignment positions follow the standard tables', () => {
  assert.equal(sizeOf(1), 21);
  assert.equal(sizeOf(40), 177);
  // Byte-mode capacity at level M (ISO/IEC 18004 table 7).
  for (const [version, bytes] of [[1, 14], [2, 26], [7, 122], [10, 213], [20, 666], [27, 1125], [40, 2331]]) assert.equal(capacity(version), bytes, `v${version}`);
  assert.equal(MAX_BYTES, 2331);
  assert.equal(dataCodewords(1), 16);
  assert.equal(dataCodewords(40), 2334);
  assert.deepEqual(alignmentPositions(1), []);
  assert.deepEqual(alignmentPositions(2), [6, 18]);
  assert.deepEqual(alignmentPositions(7), [6, 22, 38]);
  assert.deepEqual(alignmentPositions(32), [6, 34, 60, 86, 112, 138]);
  assert.deepEqual(alignmentPositions(40), [6, 30, 58, 86, 114, 142, 170]);
  assert.equal(versionFor(14), 1);
  assert.equal(versionFor(15), 2);
  assert.equal(versionFor(2331), 40);
  assert.equal(versionFor(2332), null);
  assert.throws(() => qrMatrix(new Uint8Array(2332)), RangeError);
});

test('format and version information use the published BCH codes', () => {
  assert.equal(formatBits(0), 0b101010000010010);
  // Level M, masks 0–7 (ISO/IEC 18004 table C.1).
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((m) => formatBits(m)), [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0]);
  assert.equal(versionBits(7), 0x07c94);
  assert.equal(versionBits(21), 0x15683);
  assert.equal(versionBits(40), 0x28c69);
});

test('a symbol has finder, timing and alignment patterns, the dark module, and level M format bits', () => {
  for (const text of ['A', 'https://vugge.fibr0.com/', 'x'.repeat(300), 'y'.repeat(1200)]) {
    const qr = qrMatrix(text);
    const { modules, size, version, mask } = qr;
    assert.equal(size, sizeOf(version));
    assert.equal(modules.length, size);
    assert.ok(modules.every((row) => row.length === size));
    assert.equal(version, versionFor(textBytes(text).length));
    for (const [ox, oy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      for (let dy = 0; dy < 7; dy += 1) {
        for (let dx = 0; dx < 7; dx += 1) {
          const d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
          assert.equal(modules[oy + dy][ox + dx], d !== 2, `finder at ${ox},${oy}`);
        }
      }
    }
    // Separators are light.
    for (let i = 0; i < 8; i += 1) {
      assert.equal(modules[7][i], false);
      assert.equal(modules[i][7], false);
      assert.equal(modules[7][size - 1 - i], false);
      assert.equal(modules[size - 8][i], false);
    }
    for (let i = 8; i < size - 8; i += 1) {
      assert.equal(modules[6][i], i % 2 === 0, 'horizontal timing');
      assert.equal(modules[i][6], i % 2 === 0, 'vertical timing');
    }
    const positions = alignmentPositions(version);
    for (const cy of positions) {
      for (const cx of positions) {
        if ((cx === 6 && cy === 6) || (cx === 6 && cy === positions.at(-1)) || (cy === 6 && cx === positions.at(-1))) continue;
        assert.equal(modules[cy][cx], true);
        assert.equal(modules[cy][cx + 1], false);
        assert.equal(modules[cy + 2][cx + 2], true);
      }
    }
    assert.equal(modules[size - 8][8], true, 'dark module');
    const [first, second] = formatCopies(qr);
    assert.equal(first, second);
    assert.equal(first, formatBits(mask));
    const unmasked = first ^ 0b101010000010010;
    assert.equal(unmasked >> 13, 0b00, 'level M');
    assert.equal((unmasked >> 10) & 7, mask);
    if (version >= 7) {
      const below = [];
      const right = [];
      for (let i = 0; i < 18; i += 1) {
        below.push([Math.floor(i / 3), size - 11 + (i % 3)]);
        right.push([size - 11 + (i % 3), Math.floor(i / 3)]);
      }
      assert.equal(bitsAt(modules, below), versionBits(version));
      assert.equal(bitsAt(modules, right), versionBits(version));
      assert.equal(bitsAt(modules, below) >> 12, version);
    }
  }
});

test('the mask chosen has the lowest penalty of the eight', () => {
  for (const text of ['Vugge', 'https://vugge.fibr0.com/#/s/abc', 'z'.repeat(100)]) {
    const chosen = qrMatrix(text);
    const scores = [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => penalty(qrMatrix(text, { mask }).modules));
    assert.equal(scores[chosen.mask], Math.min(...scores));
    // Each forced mask still decodes.
    for (let mask = 0; mask < 8; mask += 1) assert.equal(decode(qrMatrix(text, { mask }))?.data, text, `mask ${mask}`);
  }
});

test('codewords are the data followed by its error correction, interleaved by block', () => {
  const hello = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(codewords(hello, 1), [...hello, 196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  // Version 5-M: two blocks of 43 data codewords and 24 error correction codewords each.
  const data = Array.from({ length: dataCodewords(5) }, (_, i) => i % 256);
  const words = codewords(data, 5);
  assert.equal(words.length, 134);
  assert.deepEqual(words.slice(0, 4), [data[0], data[43], data[1], data[44]]);
  const first = reedSolomon(data.slice(0, 43), 24);
  const second = reedSolomon(data.slice(43), 24);
  assert.deepEqual(words.slice(86, 90), [first[0], second[0], first[1], second[1]]);
});

test('random payloads of many lengths decode to exactly the same bytes', () => {
  const next = random(18004);
  const lengths = [0, 1, 2, 13, 14, 15, 26, 27, 60, 106, 122, 123, 200, 331, 500, 666, 667, 900, 1093, 1400, 1800, 2331];
  for (const length of lengths) {
    const bytes = Uint8Array.from({ length }, () => Math.floor(next() * 256));
    const qr = qrMatrix(bytes);
    assert.equal(qr.version, versionFor(length));
    const read = decode(qr, qr.version > 30 ? 2 : 3);
    assert.ok(read, `length ${length} (version ${qr.version}) did not decode`);
    assert.deepEqual(Uint8Array.from(read.binaryData), bytes, `length ${length}`);
  }
  for (let i = 0; i < 25; i += 1) {
    const text = Array.from({ length: 1 + Math.floor(next() * 400) }, () => 'abcdefghijklmnopqrstuvwxyzæøåÆØÅ0123456789-_/#:.'[Math.floor(next() * 47)]).join('');
    assert.equal(decode(qrMatrix(text)).data, text);
  }
});

test('a full share link decodes to the same link', async () => {
  for (const name of ['two-parents', 'born-with-edits']) {
    const scenario = JSON.parse(await readFile(new URL(`../fixtures/scenarios/valid/${name}.json`, import.meta.url), 'utf8'));
    const link = `https://vugge.fibr0.com/#/s/${await encodeShare(scenario)}`;
    const qr = qrMatrix(link);
    assert.equal(decode(qr).data, link);
  }
});
