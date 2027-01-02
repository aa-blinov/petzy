/**
 * Pure TypeScript ISO/IEC 18004 Byte-mode QR Code encoder (Versions 1-10, ECC Level M).
 * Zero external dependencies and zero network calls (safe under strict CSP).
 */

interface VersionSpec {
  version: number;
  dataCodewords: number;
  ecPerBlock: number;
  group1Blocks: number;
  group1Data: number;
  group2Blocks: number;
  group2Data: number;
  alignment: readonly number[];
}

const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, dataCodewords: 16, ecPerBlock: 10, group1Blocks: 1, group1Data: 16, group2Blocks: 0, group2Data: 0, alignment: [] },
  { version: 2, dataCodewords: 28, ecPerBlock: 16, group1Blocks: 1, group1Data: 28, group2Blocks: 0, group2Data: 0, alignment: [6, 18] },
  { version: 3, dataCodewords: 44, ecPerBlock: 26, group1Blocks: 1, group1Data: 44, group2Blocks: 0, group2Data: 0, alignment: [6, 22] },
  { version: 4, dataCodewords: 64, ecPerBlock: 18, group1Blocks: 2, group1Data: 32, group2Blocks: 0, group2Data: 0, alignment: [6, 26] },
  { version: 5, dataCodewords: 86, ecPerBlock: 24, group1Blocks: 2, group1Data: 43, group2Blocks: 0, group2Data: 0, alignment: [6, 30] },
  { version: 6, dataCodewords: 108, ecPerBlock: 16, group1Blocks: 4, group1Data: 27, group2Blocks: 0, group2Data: 0, alignment: [6, 34] },
  { version: 7, dataCodewords: 124, ecPerBlock: 18, group1Blocks: 4, group1Data: 31, group2Blocks: 0, group2Data: 0, alignment: [6, 22, 38] },
  { version: 8, dataCodewords: 154, ecPerBlock: 22, group1Blocks: 2, group1Data: 38, group2Blocks: 2, group2Data: 39, alignment: [6, 24, 42] },
  { version: 9, dataCodewords: 182, ecPerBlock: 22, group1Blocks: 3, group1Data: 36, group2Blocks: 2, group2Data: 37, alignment: [6, 26, 46] },
  { version: 10, dataCodewords: 216, ecPerBlock: 26, group1Blocks: 4, group1Data: 43, group2Blocks: 1, group2Data: 44, alignment: [6, 28, 50] },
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
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function pickVersion(byteLength: number): VersionSpec {
  for (const spec of VERSION_SPECS) {
    const countBits = spec.version >= 10 ? 16 : 8;
    const totalBits = 4 + countBits + byteLength * 8;
    if (totalBits <= spec.dataCodewords * 8) return spec;
  }
  throw new Error('Текст слишком длинный для QR-кода');
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };
  // Byte mode indicator (0100) + character count.
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = spec.dataCodewords * 8;
  const terminatorLen = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < terminatorLen; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(spec.dataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j += 1) v = (v << 1) | bits[i + j];
    codewords[byteIdx++] = v;
  }
  let padIdx = 0;
  while (byteIdx < spec.dataCodewords) {
    codewords[byteIdx++] = padIdx % 2 === 0 ? 0xec : 0x11;
    padIdx += 1;
  }
  return codewords;
}

function buildFinalCodewords(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < spec.group1Blocks; i += 1) {
    const block = data.slice(offset, offset + spec.group1Data);
    offset += spec.group1Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.group2Blocks; i += 1) {
    const block = data.slice(offset, offset + spec.group2Data);
    offset += spec.group2Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, spec.ecPerBlock));
  }

  const out: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) out.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const block of ecBlocks) {
      out.push(block[i]);
    }
  }
  return new Uint8Array(out);
}

function bchRemainder(value: number, poly: number, degree: number): number {
  let rem = value << degree;
  for (let i = 31; i >= degree; i -= 1) {
    if ((rem >>> i) & 1) rem ^= poly << (i - degree);
  }
  return rem;
}

function formatBits(mask: number): number {
  // ECC Level M = 00
  const data = (0b00 << 3) | mask;
  const rem = bchRemainder(data, 0x537, 10);
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version: number): number {
  return (version << 12) | bchRemainder(version, 0x1f25, 12);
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

function createBaseMatrix(spec: VersionSpec): { modules: boolean[][]; reserved: boolean[][] } {
  const size = 17 + 4 * spec.version;
  const modules = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const reserved = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const set = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark;
    reserved[r][c] = true;
  };

  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = inOuter && (dr === 0 || dr === 6 || dc === 0 || dc === 6);
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        set(r, c, onBorder || inCenter);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const coords = spec.alignment;
  for (const ar of coords) {
    for (const ac of coords) {
      const overlapsFinder =
        (ar <= 8 && ac <= 8) ||
        (ar <= 8 && ac >= size - 9) ||
        (ar >= size - 9 && ac <= 8);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          set(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  // Reserve format info cells
  for (let i = 0; i <= 8; i += 1) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][size - 1 - i] = true;
  }
  for (let i = 0; i < 7; i += 1) {
    reserved[size - 1 - i][8] = true;
  }
  // Dark module
  set(size - 8, 8, true);

  // Version info for V7+
  if (spec.version >= 7) {
    const bits = versionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }

  return { modules, reserved };
}

function writeFormatInfo(modules: boolean[][], mask: number): void {
  const size = modules.length;
  const bits = formatBits(mask);
  const bit = (i: number) => ((bits >> i) & 1) === 1;

  // Top-left copy (MSB at 8,0 down to LSB at 0,8)
  for (let i = 0; i <= 5; i += 1) modules[8][i] = bit(14 - i);
  modules[8][7] = bit(8);
  modules[8][8] = bit(7);
  modules[7][8] = bit(6);
  for (let i = 0; i <= 5; i += 1) modules[i][8] = bit(i);

  // Bottom-left and top-right copy
  for (let i = 0; i <= 6; i += 1) modules[size - 1 - i][8] = bit(14 - i);
  for (let i = 0; i <= 7; i += 1) modules[8][size - 8 + i] = bit(7 - i);
}

function placeData(modules: boolean[][], reserved: boolean[][], codewords: Uint8Array): void {
  const size = modules.length;
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (reserved[r][c]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          const byte = codewords[bitIndex >> 3];
          dark = ((byte >> (7 - (bitIndex & 7))) & 1) === 1;
        }
        modules[r][c] = dark;
        bitIndex += 1;
      }
    }
    upward = !upward;
  }
}

function penaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let score = 0;

  // Rule 1: 5+ consecutive same-color modules in row/col
  const scanLine = (get: (i: number) => boolean) => {
    let run = 1;
    let prev = get(0);
    for (let i = 1; i < size; i += 1) {
      const cur = get(i);
      if (cur === prev) {
        run += 1;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        prev = cur;
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  };
  for (let i = 0; i < size; i += 1) {
    scanLine((c) => modules[i][c]);
    scanLine((r) => modules[r][i]);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r][c];
      if (modules[r][c + 1] === v && modules[r + 1][c] === v && modules[r + 1][c + 1] === v) {
        score += 3;
      }
    }
  }

  // Rule 3: finder-like pattern (1:1:3:1:1 with 4 light on either side)
  const patA = [true, false, true, true, true, false, true, false, false, false, false];
  const patB = [false, false, false, false, true, false, true, true, true, false, true];
  const matchAt = (get: (i: number) => boolean, start: number, pat: boolean[]) => {
    for (let k = 0; k < 11; k += 1) if (get(start + k) !== pat[k]) return false;
    return true;
  };
  for (let i = 0; i < size; i += 1) {
    for (let j = 0; j <= size - 11; j += 1) {
      if (matchAt((c) => modules[i][c], j, patA) || matchAt((c) => modules[i][c], j, patB)) score += 40;
      if (matchAt((r) => modules[r][i], j, patA) || matchAt((r) => modules[r][i], j, patB)) score += 40;
    }
  }

  // Rule 4: dark module balance
  let darkCount = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) if (modules[r][c]) darkCount += 1;
  }
  const percent = (darkCount * 100) / (size * size);
  const k = Math.floor(Math.abs(percent - 50) / 5);
  score += k * 10;

  return score;
}

export interface QrMatrix {
  version: number;
  size: number;
  modules: boolean[][];
}

/** Encodes a UTF-8 string into a QR matrix using Byte mode and ECC Level M. */
export function encodeQrMatrix(value: string): QrMatrix {
  const bytes = new TextEncoder().encode(value);
  const spec = pickVersion(bytes.length);
  const data = encodeDataCodewords(bytes, spec);
  const finalCodewords = buildFinalCodewords(data, spec);
  const { modules: base, reserved } = createBaseMatrix(spec);
  placeData(base, reserved, finalCodewords);

  const size = base.length;
  let bestMask = 0;
  let bestScore = Infinity;
  let bestMatrix: boolean[][] = base;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = base.map((row, r) =>
      row.map((val, c) => (reserved[r][c] ? val : maskMatches(mask, r, c) ? !val : val)),
    );
    writeFormatInfo(candidate, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }
  void bestMask;

  return { version: spec.version, size, modules: bestMatrix };
}

/** Builds an SVG path string containing every dark module of the QR matrix. */
export function qrMatrixToPath(matrix: QrMatrix): string {
  const parts: string[] = [];
  for (let r = 0; r < matrix.size; r += 1) {
    for (let c = 0; c < matrix.size; c += 1) {
      if (matrix.modules[r][c]) {
        parts.push(`M${c},${r}h1v1h-1z`);
      }
    }
  }
  return parts.join('');
}
