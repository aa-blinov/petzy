import { describe, expect, it } from 'vitest';
import { encodeQrMatrix, qrMatrixToPath, type QrMatrix } from '../../src/utils/qrSvg';

const ISO_FORMAT_M = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];
const ISO_VERSION_INFO: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
};

const SPECS = [
  { version: 1, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0, align: [] as number[] },
  { version: 2, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0, align: [6, 18] },
  { version: 3, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0, align: [6, 22] },
  { version: 4, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0, align: [6, 26] },
  { version: 5, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0, align: [6, 30] },
  { version: 6, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0, align: [6, 34] },
  { version: 7, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0, align: [6, 22, 38] },
  { version: 8, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39, align: [6, 24, 42] },
  { version: 9, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37, align: [6, 26, 46] },
  { version: 10, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44, align: [6, 28, 50] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function maskMatches(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function decodeAndVerify(matrix: QrMatrix): string {
  const { version, size, modules } = matrix;
  expect(size).toBe(17 + 4 * version);
  const spec = SPECS.find((s) => s.version === version)!;
  expect(spec).toBeTruthy();

  // Dark module
  expect(modules[size - 8][8]).toBe(true);

  // Read both copies of format info
  let fmt1 = 0;
  for (let i = 0; i <= 5; i += 1) fmt1 = (fmt1 << 1) | (modules[8][i] ? 1 : 0);
  fmt1 = (fmt1 << 1) | (modules[8][7] ? 1 : 0);
  fmt1 = (fmt1 << 1) | (modules[8][8] ? 1 : 0);
  fmt1 = (fmt1 << 1) | (modules[7][8] ? 1 : 0);
  for (let i = 5; i >= 0; i -= 1) fmt1 = (fmt1 << 1) | (modules[i][8] ? 1 : 0);

  let fmt2 = 0;
  for (let i = 0; i <= 6; i += 1) fmt2 = (fmt2 << 1) | (modules[size - 1 - i][8] ? 1 : 0);
  for (let i = 0; i <= 7; i += 1) fmt2 = (fmt2 << 1) | (modules[8][size - 8 + i] ? 1 : 0);

  expect(fmt1).toBe(fmt2);
  const mask = ISO_FORMAT_M.indexOf(fmt1);
  expect(mask).toBeGreaterThanOrEqual(0);

  // Version info for V7+
  if (version >= 7) {
    let ver1 = 0;
    let ver2 = 0;
    for (let i = 0; i < 18; i += 1) {
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      if (modules[a][b]) ver1 |= 1 << i;
      if (modules[b][a]) ver2 |= 1 << i;
    }
    expect(ver1).toBe(ISO_VERSION_INFO[version]);
    expect(ver2).toBe(ISO_VERSION_INFO[version]);
  }

  // Build reserved matrix independently
  const reserved = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const mark = (r: number, c: number) => {
    if (r >= 0 && r < size && c >= 0 && c < size) reserved[r][c] = true;
  };
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      mark(dr, dc);
      mark(dr, size - 7 + dc);
      mark(size - 7 + dr, dc);
    }
  }
  for (let i = 8; i < size - 8; i += 1) {
    mark(6, i);
    mark(i, 6);
  }
  for (const ar of spec.align) {
    for (const ac of spec.align) {
      const overlap = (ar <= 8 && ac <= 8) || (ar <= 8 && ac >= size - 9) || (ar >= size - 9 && ac <= 8);
      if (overlap) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) mark(ar + dr, ac + dc);
      }
    }
  }
  for (let i = 0; i <= 8; i += 1) {
    mark(8, i);
    mark(i, 8);
  }
  for (let i = 0; i < 8; i += 1) mark(8, size - 1 - i);
  for (let i = 0; i < 7; i += 1) mark(size - 1 - i, 8);
  mark(size - 8, 8);
  if (version >= 7) {
    for (let i = 0; i < 18; i += 1) {
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      mark(a, b);
      mark(b, a);
    }
  }

  // Extract bits in zig-zag order and unmask
  const bits: number[] = [];
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (reserved[r][c]) continue;
        const dark = maskMatches(mask, r, c) ? !modules[r][c] : modules[r][c];
        bits.push(dark ? 1 : 0);
      }
    }
    upward = !upward;
  }

  const totalCodewords =
    spec.g1Blocks * (spec.g1Data + spec.ecPerBlock) + spec.g2Blocks * (spec.g2Data + spec.ecPerBlock);
  const codewords = new Uint8Array(totalCodewords);
  for (let i = 0; i < totalCodewords; i += 1) {
    let v = 0;
    for (let b = 0; b < 8; b += 1) v = (v << 1) | bits[i * 8 + b];
    codewords[i] = v;
  }

  // De-interleave data and EC blocks
  const blockLengths = [
    ...Array<number>(spec.g1Blocks).fill(spec.g1Data),
    ...Array<number>(spec.g2Blocks).fill(spec.g2Data),
  ];
  const dataBlocks = blockLengths.map((len) => new Uint8Array(len));
  const ecBlocks = blockLengths.map(() => new Uint8Array(spec.ecPerBlock));
  const maxDataLen = Math.max(...blockLengths);
  let cursor = 0;
  for (let i = 0; i < maxDataLen; i += 1) {
    for (let b = 0; b < blockLengths.length; b += 1) {
      if (i < blockLengths[b]) dataBlocks[b][i] = codewords[cursor++];
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (let b = 0; b < blockLengths.length; b += 1) {
      ecBlocks[b][i] = codewords[cursor++];
    }
  }

  // Verify every Reed-Solomon block has zero syndrome at α^0 .. α^(ecPerBlock - 1)
  for (let b = 0; b < blockLengths.length; b += 1) {
    const full = new Uint8Array(dataBlocks[b].length + ecBlocks[b].length);
    full.set(dataBlocks[b], 0);
    full.set(ecBlocks[b], dataBlocks[b].length);
    for (let rootIdx = 0; rootIdx < spec.ecPerBlock; rootIdx += 1) {
      const root = GF_EXP[rootIdx];
      let val = 0;
      for (let i = 0; i < full.length; i += 1) {
        val = gfMul(val, root) ^ full[i];
      }
      expect(val).toBe(0);
    }
  }

  // Decode Byte-mode payload
  const dataBits: number[] = [];
  for (const block of dataBlocks) {
    for (const byte of block) {
      for (let i = 7; i >= 0; i -= 1) dataBits.push((byte >> i) & 1);
    }
  }
  const readBits = (start: number, len: number) => {
    let v = 0;
    for (let i = 0; i < len; i += 1) v = (v << 1) | dataBits[start + i];
    return v;
  };
  expect(readBits(0, 4)).toBe(0b0100);
  const countBits = version >= 10 ? 16 : 8;
  const byteLen = readBits(4, countBits);
  const out = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i += 1) {
    out[i] = readBits(4 + countBits + i * 8, 8);
  }
  return new TextDecoder().decode(out);
}

describe('qrSvg ISO/IEC 18004 encoder', () => {
  it('round-trips short, typical vet-share, and V7+ long URLs with zero RS syndromes', () => {
    const inputs = [
      'https://a.co',
      'https://petzy.ru/share/medical/abcdef1234567890_ABCDEF1234567890-1234567890',
      'https://petzy.duckdns.org/share/medical/0123456789abcdef_ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789abcdef_extra_query=1&mode=readonly&pet=rex',
      'https://petzy.duckdns.org/share/medical/' + 'x'.repeat(160),
    ];

    for (const input of inputs) {
      const matrix = encodeQrMatrix(input);
      expect(decodeAndVerify(matrix)).toBe(input);
      const path = qrMatrixToPath(matrix);
      expect(path.startsWith('M')).toBe(true);
    }
  });

  it('round-trips UTF-8 text correctly', () => {
    const text = 'https://petzy.ru/медкарта/Рекс';
    expect(decodeAndVerify(encodeQrMatrix(text))).toBe(text);
  });

  it('throws on oversized payloads', () => {
    expect(() => encodeQrMatrix('x'.repeat(300))).toThrow();
  });
});
