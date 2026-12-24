// A QR Code encoder (ISO/IEC 18004): byte mode, error correction level M, versions 1 to 40,
// Reed–Solomon error correction over GF(256), all eight masks scored with the standard penalty
// rules, and format and version information. No DOM: qrMatrix returns the modules as rows of
// booleans (true = dark), and the share sheet draws them as an SVG.

// Error correction level M: codewords per block and number of blocks, by version (index 0 unused).
const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
// The two format bits of level M (L = 01, M = 00, Q = 11, H = 10).
const LEVEL_M = 0b00;

// --- GF(256) with the polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D) ---------------------------
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
}
const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

// The generator polynomial (x - α^0)(x - α^1)…(x - α^(n-1)), highest power first, leading 1 left out.
function generator(n) {
  let poly = [1];
  for (let i = 0; i < n; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= mul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly.slice(1);
}

// The n error correction codewords for these data codewords.
export function reedSolomon(data, n) {
  const gen = generator(n);
  const rest = new Array(n).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift();
    rest.push(0);
    for (let i = 0; i < n; i += 1) rest[i] ^= mul(gen[i], factor);
  }
  return rest;
}

// --- sizes -----------------------------------------------------------------------------------
export const sizeOf = (version) => version * 4 + 17;

// Centre coordinates of the alignment patterns along one axis.
export function alignmentPositions(version) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
  const out = [6];
  for (let pos = sizeOf(version) - 7; out.length < count; pos -= step) out.splice(1, 0, pos);
  return out;
}

// Modules available for data and error correction, after the function patterns.
function rawModules(version) {
  let n = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const count = Math.floor(version / 7) + 2;
    n -= (25 * count - 10) * count - 55;
    if (version >= 7) n -= 36;
  }
  return n;
}
const totalCodewords = (version) => Math.floor(rawModules(version) / 8);
export const dataCodewords = (version) => totalCodewords(version) - ECC_PER_BLOCK[version] * BLOCKS[version];
// Bits of the character count in byte mode.
const countBits = (version) => (version < 10 ? 8 : 16);
// The most bytes a version holds in byte mode at level M.
export const capacity = (version) => Math.floor((dataCodewords(version) * 8 - 4 - countBits(version)) / 8);
export const MAX_BYTES = capacity(40);

// --- the codewords ---------------------------------------------------------------------------
function dataBits(bytes, version) {
  const bits = [];
  const put = (value, length) => { for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, countBits(version));
  for (const b of bytes) put(b, 8);
  const room = dataCodewords(version) * 8;
  put(0, Math.min(4, room - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) codewords.push(bits.slice(i, i + 8).reduce((n, b) => (n << 1) | b, 0));
  for (let pad = 0xec; codewords.length < dataCodewords(version); pad ^= 0xec ^ 0x11) codewords.push(pad);
  return codewords;
}

// The data split into blocks, each with its error correction, interleaved.
export function codewords(data, version) {
  const blocks = BLOCKS[version];
  const ecc = ECC_PER_BLOCK[version];
  const total = totalCodewords(version);
  const short = blocks - (total % blocks);
  const shortLength = Math.floor(total / blocks) - ecc;
  const dataBlocks = [];
  const eccBlocks = [];
  for (let i = 0, at = 0; i < blocks; i += 1) {
    const length = shortLength + (i < short ? 0 : 1);
    const part = data.slice(at, at + length);
    at += length;
    dataBlocks.push(part);
    eccBlocks.push(reedSolomon(part, ecc));
  }
  const out = [];
  for (let i = 0; i <= shortLength; i += 1) for (const block of dataBlocks) if (i < block.length) out.push(block[i]);
  for (let i = 0; i < ecc; i += 1) for (const block of eccBlocks) out.push(block[i]);
  return out;
}

// --- format and version information ------------------------------------------------------------
// 15 bits: level and mask with a BCH(15,5) code, masked with 101010000010010.
export function formatBits(mask, level = LEVEL_M) {
  const data = (level << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}
// 18 bits: the version with a BCH(18,6) code, for versions 7 and up.
export function versionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

// --- the matrix ------------------------------------------------------------------------------
const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function functionPatterns(version) {
  const size = sizeOf(version);
  const dark = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, value) => { if (x >= 0 && y >= 0 && x < size && y < size) { dark[y][x] = value; fixed[y][x] = true; } };
  for (let i = 0; i < size; i += 1) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  // Finder patterns with their separators.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
    }
  }
  const positions = alignmentPositions(version);
  const last = positions.length - 1;
  positions.forEach((cy, i) => positions.forEach((cx, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  // Reserve the format areas (written for real once the mask is chosen) and the dark module.
  placeFormat({ dark, fixed, size }, 0);
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, bit);
      set(b, a, bit);
    }
  }
  return { dark, fixed, size };
}

function placeFormat({ dark, fixed, size }, mask) {
  const bits = formatBits(mask);
  const set = (x, y, value) => { dark[y][x] = value; fixed[y][x] = true; };
  const bit = (i) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) set(8, i, bit(i));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true);
}

// The codewords in the zigzag order, upwards and downwards in two-module columns from the right.
function placeData({ dark, fixed, size }, words) {
  let i = 0;
  const total = words.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (fixed[y][x]) continue;
        if (i < total) dark[y][x] = ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i += 1;
      }
    }
  }
}

function applyMask({ dark, fixed, size }, mask) {
  const test = MASKS[mask];
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (!fixed[y][x] && test(x, y)) dark[y][x] = !dark[y][x];
}

// The penalty of a finished matrix (ISO/IEC 18004 7.8.3): runs, 2×2 blocks, finder-like
// patterns and the balance of dark and light.
export function penalty(dark) {
  const size = dark.length;
  let score = 0;
  const lines = [];
  for (let y = 0; y < size; y += 1) lines.push(dark[y]);
  for (let x = 0; x < size; x += 1) lines.push(dark.map((row) => row[x]));
  const finderLike = [true, false, true, true, true, false, true];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i += 1) {
      if (i < size && line[i] === line[i - 1]) { run += 1; continue; }
      if (run >= 5) score += 3 + (run - 5);
      run = 1;
    }
    // 1:1:3:1:1 with four light modules on either side (outside the symbol counts as light).
    const at = (i) => (i >= 0 && i < size ? line[i] : false);
    for (let i = -4; i < size; i += 1) {
      if (!finderLike.every((v, k) => at(i + k) === v)) continue;
      const lightBefore = [1, 2, 3, 4].every((k) => !at(i - k));
      const lightAfter = [7, 8, 9, 10].every((k) => !at(i + k));
      if (lightBefore) score += 40;
      if (lightAfter) score += 40;
    }
  }
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const c = dark[y][x];
      if (c === dark[y][x + 1] && c === dark[y + 1][x] && c === dark[y + 1][x + 1]) score += 3;
    }
  }
  const darkCount = dark.reduce((n, row) => n + row.filter(Boolean).length, 0);
  const total = size * size;
  score += Math.floor(Math.abs(darkCount * 20 - total * 10) / total) * 10;
  return score;
}

export const textBytes = (text) => new TextEncoder().encode(text);

// The smallest version that holds the bytes, or null when even version 40 is too small.
export function versionFor(length) {
  for (let v = 1; v <= 40; v += 1) if (length <= capacity(v)) return v;
  return null;
}

// { version, mask, size, modules } for a text (UTF-8) or bytes. modules[y][x] is true for dark.
// Throws a RangeError when the data does not fit in version 40. `mask` forces a mask (tests).
export function qrMatrix(input, { mask: forced } = {}) {
  const bytes = typeof input === 'string' ? textBytes(input) : Uint8Array.from(input);
  const version = versionFor(bytes.length);
  if (version === null) throw new RangeError(`too long for a QR code: ${bytes.length} bytes, at most ${MAX_BYTES}`);
  const words = codewords(dataBits(bytes, version), version);
  let best = null;
  for (let mask = 0; mask < 8; mask += 1) {
    if (forced !== undefined && mask !== forced) continue;
    const m = functionPatterns(version);
    placeData(m, words);
    applyMask(m, mask);
    placeFormat(m, mask);
    const score = penalty(m.dark);
    if (!best || score < best.score) best = { score, mask, matrix: m };
  }
  return { version, mask: best.mask, size: best.matrix.size, modules: best.matrix.dark };
}
