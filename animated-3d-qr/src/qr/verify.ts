import jsQR from 'jsqr';

function downscale(canvas: HTMLCanvasElement, target: number): HTMLCanvasElement {
  const scale = target / Math.max(canvas.width, canvas.height);
  const out = document.createElement('canvas');
  out.width = Math.round(canvas.width * scale);
  out.height = Math.round(canvas.height * scale);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return out;
}

export interface VerifyResult {
  ok: boolean;
  /** What a scanner actually read back, when it read anything. */
  decoded: string | null;
  matches: boolean;
}

/**
 * Decode a rendered top-down frame exactly like a phone camera would.
 *
 * This is the honest check that the sculpture still is a QR code: it runs the
 * render through a real decoder rather than trusting the geometry.
 */
export function verifyRender(canvas: HTMLCanvasElement, expected: string): VerifyResult {
  // Decoders — and phone cameras — work on modest resolutions. Very large
  // renders are sampled down first so the check reflects a real scan.
  const source = canvas.width > 1200 ? downscale(canvas, 1000) : canvas;
  const ctx = source.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { ok: false, decoded: null, matches: false };
  const { data, width, height } = ctx.getImageData(0, 0, source.width, source.height);
  const result = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  const decoded = result?.data ?? null;
  return { ok: decoded !== null, decoded, matches: decoded === expected };
}
