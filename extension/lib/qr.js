// Minimal QR encoder: byte mode, ECC level M, versions 1-10 (<= 213 bytes; our URL is ~55).
// Own implementation instead of a vendored library: only one input shape needed.
"use strict";

// ========== Tables (ISO/IEC 18004, level M) ==========

// Per version: [EC codewords per block, [[block count, data codewords per block], ...]]
const QR_BLOCKS = [
  [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]],
  [16, [[4, 27]]], [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]],
];
const QR_ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const QR_MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

// ========== Utilities ==========

/** GF(256) multiply, modulus x^8+x^4+x^3+x^2+1 (0x11D). Basis of Reed-Solomon. */
function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

/** Reed-Solomon over GF(256): ECC codewords for a data block (generator roots 2^0..2^(n-1)). */
function rsEncode(data, ecLen) {
  const gen = new Array(ecLen).fill(0);
  gen[ecLen - 1] = 1;
  for (let i = 0, root = 1; i < ecLen; i++, root = gfMul(root, 2)) {
    for (let j = 0; j < ecLen; j++) {
      gen[j] = gfMul(gen[j], root);
      if (j + 1 < ecLen) gen[j] ^= gen[j + 1];
    }
  }
  const rem = new Array(ecLen).fill(0);
  for (const b of data) {
    const f = b ^ rem.shift();
    rem.push(0);
    for (let i = 0; i < ecLen; i++) rem[i] ^= gfMul(gen[i], f);
  }
  return rem;
}

/** ISO 18004 mask penalty (N1 runs, N2 2x2 blocks, N3 finder-like patterns, N4 dark balance).
 *  Any mask decodes; the lowest score just scans most reliably. */
function qrPenalty(m) {
  const n = m.length;
  let p = 0, dark = 0;
  const lines = [];
  for (let i = 0; i < n; i++) {
    lines.push(m[i].map(Number).join(""), m.map((r) => +r[i]).join(""));
  }
  for (const l of lines) {
    for (const run of l.match(/0{5,}|1{5,}/g) ?? []) p += run.length - 2;
    const padded = `0000${l}0000`; // quiet zone counts as light
    for (const pat of ["10111010000", "00001011101"]) {
      for (let i = padded.indexOf(pat); i >= 0; i = padded.indexOf(pat, i + 1)) p += 40;
    }
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      dark += m[y][x];
      if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) p += 3;
    }
  }
  return p + (Math.ceil(Math.abs(dark * 20 - n * n * 10) / (n * n)) - 1) * 10;
}

// ========== Encoder ==========

/** Place finder/timing/alignment/format/version patterns + data bits, try 8 masks,
 *  keep lowest penalty. Returns boolean[][] (true = dark), no quiet zone. */
function qrMatrix(text) {
  const data = new TextEncoder().encode(text);

  // --- Version: smallest that fits mode(4) + count(8|16) + data bits ---
  let ver = 1;
  const cap = (v) => QR_BLOCKS[v - 1][1].reduce((s, [c, d]) => s + c * d, 0);
  while (ver <= 10 && 4 + (ver < 10 ? 8 : 16) + 8 * data.length > cap(ver) * 8) ver++;
  if (ver > 10) throw new RangeError("QR: text too long");
  const [ecLen, groups] = QR_BLOCKS[ver - 1];

  // --- Bit stream: mode, length, bytes, terminator, byte align, 0xEC/0x11 padding ---
  const bits = [];
  const put = (v, len) => { for (let i = len - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(0b0100, 4);
  put(data.length, ver < 10 ? 8 : 16);
  for (const b of data) put(b, 8);
  const capBits = cap(ver) * 8;
  put(0, Math.min(4, capBits - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11) put(pad, 8);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

  // --- Blocks + ECC, interleaved column-wise ---
  const blocks = [];
  let k = 0;
  for (const [count, len] of groups) {
    for (let i = 0; i < count; i++, k += len) {
      const d = words.slice(k, k + len);
      blocks.push([d, rsEncode(d, ecLen)]);
    }
  }
  const out = [];
  for (let i = 0; i < Math.max(...blocks.map(([d]) => d.length)); i++) for (const [d] of blocks) if (i < d.length) out.push(d[i]);
  for (let i = 0; i < ecLen; i++) for (const [, e] of blocks) out.push(e[i]);

  // --- Function patterns (`fn` marks modules data/masking must skip) ---
  const size = 17 + 4 * ver;
  const m = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, v) => { m[y][x] = v; fn[y][x] = true; };
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, d !== 2 && d !== 4);
      }
    }
  }
  for (let i = 8; i < size - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  const al = QR_ALIGN[ver - 1], last = al.length - 1;
  al.forEach((ay, j) => al.forEach((ax, i) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return; // finder corners
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const format = (mask) => {
    const v = mask; // level M = 0b00 in the top two bits
    let r = v;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((v << 10) | r) ^ 0x5412, bit = (i) => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true); // dark module
  };
  format(0); // reserve area
  if (ver >= 7) {
    let r = ver;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (ver << 12) | r;
    for (let i = 0; i < 18; i++) {
      const v = ((b >>> i) & 1) === 1, a = size - 11 + (i % 3), c = Math.floor(i / 3);
      set(a, c, v); set(c, a, v);
    }
  }

  // --- Data: zigzag column pairs from bottom-right, skipping the vertical timing column ---
  let bi = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const up = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const y = up ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        if (fn[y][x] || bi >= out.length * 8) continue;
        m[y][x] = ((out[bi >>> 3] >>> (7 - (bi & 7))) & 1) === 1;
        bi++;
      }
    }
  }

  // --- Mask: XOR is its own inverse, so apply -> score -> apply again undoes it ---
  const applyMask = (f) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && f(x, y)) m[y][x] = !m[y][x]; };
  let best = 0, bestScore = Infinity;
  QR_MASKS.forEach((f, i) => {
    applyMask(f);
    format(i);
    const s = qrPenalty(m);
    if (s < bestScore) { best = i; bestScore = s; }
    applyMask(f);
  });
  applyMask(QR_MASKS[best]);
  format(best);
  return m;
}
