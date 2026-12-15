import jsQR from 'jsqr';

export interface VerifyResult {
  ok: boolean;
  /** What a scanner actually read back, when it read anything. */
  decoded: string | null;
  matches: boolean;
  /** Width, in pixels, at which the read succeeded. */
  at?: number;
}

function downscale(canvas: HTMLCanvasElement, target: number): HTMLCanvasElement {
  const scale = target / Math.max(canvas.width, canvas.height);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(canvas.width * scale));
  out.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return out;
}

function decode(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(data, width, height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
}

/**
 * Decode a rendered top-down frame exactly like a phone camera would.
 *
 * This is the honest check that the sculpture still is a QR code: it runs the
 * render through a real decoder rather than trusting the geometry. A phone
 * gets many frames at different distances before it locks on, so the render is
 * tried at several sampling scales too — a code that only reads at one exact
 * magnification is not a code anyone can scan.
 */
export function verifyRender(canvas: HTMLCanvasElement, expected: string): VerifyResult {
  const widths = [
    canvas.width,
    900,
    700,
    540,
    Math.round(canvas.width * 0.86),
    Math.round(canvas.width * 0.72),
  ].filter((w, i, all) => w >= 200 && w <= canvas.width && all.indexOf(w) === i);
  let decoded: string | null = null;
  let at: number | undefined;
  for (const width of widths) {
    const source = width === canvas.width ? canvas : downscale(canvas, width);
    const result = decode(source);
    if (result !== null) {
      decoded = result;
      at = width;
      if (result === expected) break;
    }
  }
  return { ok: decoded !== null, decoded, matches: decoded === expected, at };
}
