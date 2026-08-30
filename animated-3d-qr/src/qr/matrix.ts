import qrcode from 'qrcode-generator';

export type Ecc = 'L' | 'M' | 'Q' | 'H';

/** What a module is used for. Function patterns are kept intact (and can be
 *  rendered as solid structures) so scanners always lock on. */
export type ModuleRole = 'finder' | 'separator' | 'alignment' | 'timing' | 'format' | 'data';

export interface QrMatrix {
  /** Text that was encoded. */
  text: string;
  /** Modules per side (21 for version 1 … 177 for version 40). */
  size: number;
  version: number;
  ecc: Ecc;
  /** `dark[row][col]` — true means "this module must read as dark from above". */
  dark: boolean[][];
  role: ModuleRole[][];
  /** Number of dark modules, useful for perf budgeting. */
  darkCount: number;
}

// Row/column centres of the alignment patterns, per version (index = version).
const ALIGNMENT: number[][] = [
  [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62],
  [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82],
  [6, 30, 58, 86], [6, 34, 62, 90],
  [6, 28, 50, 72, 94], [6, 26, 50, 74, 98], [6, 30, 54, 78, 102], [6, 28, 54, 80, 106],
  [6, 32, 58, 84, 110], [6, 30, 58, 86, 114], [6, 34, 62, 90, 118],
  [6, 26, 50, 74, 98, 122], [6, 30, 54, 78, 102, 126], [6, 26, 52, 78, 104, 130],
  [6, 30, 56, 82, 108, 134], [6, 34, 60, 86, 112, 138], [6, 30, 58, 86, 114, 142],
  [6, 34, 62, 90, 118, 146],
  [6, 30, 54, 78, 102, 126, 150], [6, 24, 50, 76, 102, 128, 154],
  [6, 28, 54, 80, 106, 132, 158], [6, 32, 58, 84, 110, 136, 162],
  [6, 26, 54, 82, 110, 138, 166], [6, 30, 58, 86, 114, 142, 170],
];

/** qrcode-generator ships a latin1 byte encoder by default; swap in UTF-8 so
 *  emoji / CJK payloads survive the round trip. */
qrcode.stringToBytes = (s: string) => Array.from(new TextEncoder().encode(s));

function classify(size: number, version: number): ModuleRole[][] {
  const role: ModuleRole[][] = Array.from({ length: size }, () =>
    new Array<ModuleRole>(size).fill('data'),
  );
  const mark = (r: number, c: number, v: ModuleRole) => {
    if (r >= 0 && c >= 0 && r < size && c < size) role[r][c] = v;
  };

  // Finder patterns + their separators and the adjacent format-info strips.
  for (const [r0, c0] of [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ]) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        mark(r0 + r, c0 + c, inside ? 'finder' : 'separator');
      }
    }
  }
  // Format information rings.
  for (let i = 0; i <= 8; i++) {
    if (role[8][i] === 'data') mark(8, i, 'format');
    if (role[i][8] === 'data') mark(i, 8, 'format');
    if (role[8][size - 1 - i] === 'data') mark(8, size - 1 - i, 'format');
    if (role[size - 1 - i][8] === 'data') mark(size - 1 - i, 8, 'format');
  }
  // Timing patterns.
  for (let i = 0; i < size; i++) {
    if (role[6][i] === 'data') mark(6, i, 'timing');
    if (role[i][6] === 'data') mark(i, 6, 'timing');
  }
  // Alignment patterns (skipping the three that collide with the finders).
  const centres = ALIGNMENT[version] ?? [];
  for (const r of centres) {
    for (const c of centres) {
      const collides =
        (r === 6 && c === 6) ||
        (r === 6 && c === centres[centres.length - 1]) ||
        (r === centres[centres.length - 1] && c === 6);
      if (collides) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) mark(r + dr, c + dc, 'alignment');
      }
    }
  }
  return role;
}

/**
 * Encode `text` into a QR matrix. Error correction defaults to 'H' (30 %),
 * which is what keeps a sculpted, animated code readable.
 */
export function buildMatrix(text: string, ecc: Ecc = 'H'): QrMatrix {
  const payload = text.length ? text : ' ';
  const qr = qrcode(0, ecc);
  qr.addData(payload);
  qr.make();

  const size = qr.getModuleCount();
  const version = (size - 17) / 4;
  const dark: boolean[][] = [];
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      const on = qr.isDark(r, c);
      if (on) darkCount++;
      row.push(on);
    }
    dark.push(row);
  }
  return { text: payload, size, version, ecc, dark, role: classify(size, version), darkCount };
}

/** Draw the plain 2D code — the ground truth every 3D render is checked against. */
export function drawFlat(
  matrix: QrMatrix,
  canvas: HTMLCanvasElement,
  opts: { pixels?: number; quiet?: number; dark?: string; light?: string } = {},
): HTMLCanvasElement {
  const quiet = opts.quiet ?? 4;
  const total = matrix.size + quiet * 2;
  const pixels = opts.pixels ?? 1024;
  const scale = Math.max(1, Math.floor(pixels / total));
  const px = total * scale;
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = opts.light ?? '#ffffff';
  ctx.fillRect(0, 0, px, px);
  ctx.fillStyle = opts.dark ?? '#000000';
  for (let r = 0; r < matrix.size; r++) {
    for (let c = 0; c < matrix.size; c++) {
      if (matrix.dark[r][c]) {
        ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
      }
    }
  }
  return canvas;
}
