// Lightweight ISO/IEC 18004 QR Code SVG generator (Versions 1-4, Byte mode, ECC Level L)

const VERSION_SPEC = [
  null,
  { size: 21, totalData: 19, ecLen: 7, maxBytes: 17, align: [] },
  { size: 25, totalData: 34, ecLen: 10, maxBytes: 32, align: [6, 18] },
  { size: 29, totalData: 55, ecLen: 15, maxBytes: 53, align: [6, 22] },
  { size: 33, totalData: 80, ecLen: 20, maxBytes: 78, align: [6, 26] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(dataBytes, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Array(dataBytes.length + ecLen).fill(0);
  for (let i = 0; i < dataBytes.length; i++) res[i] = dataBytes[i];
  for (let i = 0; i < dataBytes.length; i++) {
    const coef = res[i];
    if (coef === 0) continue;
    for (let j = 0; j < gen.length; j++) {
      res[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return res.slice(dataBytes.length);
}

function encodeByteCodewords(bytes, totalData) {
  const bits = [];
  const pushBits = (val, count) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Mode: Byte (0100), Length: 8 bits (for versions 1-9)
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = totalData * 8;
  const term = Math.min(4, maxBits - bits.length);
  pushBits(0, term);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    codewords.push(val);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < totalData) {
    codewords.push(padBytes[padIdx % 2]);
    padIdx++;
  }
  return codewords;
}

function createMatrix(size) {
  return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
}

function placeFinder(mat, reserved, r0, c0) {
  const size = mat.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = r0 + dr;
      const c = c0 + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      reserved[r][c] = 1;
      if (dr === -1 || dr === 7 || dc === -1 || dc === 7) {
        mat[r][c] = 0;
      } else if (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)) {
        mat[r][c] = 1;
      } else {
        mat[r][c] = 0;
      }
    }
  }
}

function placeAlignment(mat, reserved, cr, cc) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const r = cr + dr;
      const c = cc + dc;
      reserved[r][c] = 1;
      mat[r][c] = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0) ? 1 : 0;
    }
  }
}

function formatBitsForMask(mask) {
  // EC Level L = 01
  const data = (0b01 << 3) | (mask & 7);
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function writeFormatInfo(mat, reserved, mask) {
  const size = mat.length;
  const bits = formatBitsForMask(mask);
  const getBit = (idx) => (bits >> idx) & 1;

  // Around top-left
  for (let i = 0; i <= 5; i++) {
    reserved[8][i] = 1;
    mat[8][i] = getBit(14 - i);
  }
  reserved[8][7] = 1;
  mat[8][7] = getBit(8);
  reserved[8][8] = 1;
  mat[8][8] = getBit(7);
  reserved[7][8] = 1;
  mat[7][8] = getBit(6);
  for (let i = 0; i <= 5; i++) {
    reserved[5 - i][8] = 1;
    mat[5 - i][8] = getBit(5 - i);
  }

  // Bottom-left & top-right
  for (let i = 0; i <= 6; i++) {
    reserved[size - 1 - i][8] = 1;
    mat[size - 1 - i][8] = getBit(14 - i);
  }
  for (let i = 0; i <= 7; i++) {
    reserved[8][size - 8 + i] = 1;
    mat[8][size - 8 + i] = getBit(7 - i);
  }
}

function maskCondition(mask, r, c) {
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

function penaltyScore(mat) {
  const n = mat.length;
  let score = 0;

  // Rule 1: 5+ consecutive same color in row/col
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (mat[r][c] === mat[r][c - 1]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (mat[r][c] === mat[r - 1][c]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = mat[r][c];
      if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 4: Balance dark vs light
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c] === 1) dark++;
    }
  }
  const pct = (dark * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  score += k * 10;
  return score;
}

function buildQrMatrix(text) {
  const bytes = Buffer.from(String(text || ''), 'utf8');
  let spec = null;
  let version = 1;
  for (let v = 1; v < VERSION_SPEC.length; v++) {
    if (bytes.length <= VERSION_SPEC[v].maxBytes) {
      spec = VERSION_SPEC[v];
      version = v;
      break;
    }
  }
  if (!spec) {
    throw new Error('Nội dung mã QR vượt quá độ dài hỗ trợ.');
  }

  const dataWords = encodeByteCodewords(bytes, spec.totalData);
  const ecWords = rsRemainder(dataWords, spec.ecLen);
  const allBytes = [...dataWords, ...ecWords];
  const bitStream = [];
  for (const b of allBytes) {
    for (let i = 7; i >= 0; i--) bitStream.push((b >> i) & 1);
  }

  const size = spec.size;
  const baseMat = createMatrix(size);
  const reserved = createMatrix(size).map((row) => row.fill(0));

  placeFinder(baseMat, reserved, 0, 0);
  placeFinder(baseMat, reserved, 0, size - 7);
  placeFinder(baseMat, reserved, size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    reserved[6][i] = 1;
    baseMat[6][i] = i % 2 === 0 ? 1 : 0;
    reserved[i][6] = 1;
    baseMat[i][6] = i % 2 === 0 ? 1 : 0;
  }

  // Alignment patterns
  for (const r of spec.align) {
    for (const c of spec.align) {
      if (reserved[r][c] === 1) continue;
      placeAlignment(baseMat, reserved, r, c);
    }
  }

  // Dark module
  const darkR = 4 * version + 9;
  reserved[darkR][8] = 1;
  baseMat[darkR][8] = 1;

  // Reserve format info cells cleanly before data placement
  writeFormatInfo(baseMat, reserved, 0);

  // Place data bits in zig-zag
  let bitIdx = 0;
  let dirUp = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = dirUp ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (reserved[r][c] === 1) continue;
        baseMat[r][c] = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
      }
    }
    dirUp = !dirUp;
  }

  let bestMat = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseMat.map((row, r) =>
      row.map((val, c) => (reserved[r][c] === 1 ? val : maskCondition(mask, r, c) ? val ^ 1 : val))
    );
    writeFormatInfo(candidate, reserved, mask);
    const sc = penaltyScore(candidate);
    if (sc < bestScore) {
      bestScore = sc;
      bestMat = candidate;
    }
  }
  return bestMat;
}

function renderQrSvg(text, sizePx = 176) {
  const mat = buildQrMatrix(text);
  const n = mat.length;
  const quiet = 3;
  const total = n + quiet * 2;
  let path = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c] === 1) {
        path += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" rx="2" fill="#ffffff"/><path d="${path}" fill="#0b0f19"/></svg>`;
}

module.exports = {
  buildQrMatrix,
  renderQrSvg,
};
