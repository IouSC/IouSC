import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import type { Viewer } from '../scene/viewer';
import type { Progress } from './video';

export interface GifOptions {
  size: number;
  fps: number;
  seconds: number;
  loops?: number;
}

/**
 * Animated GIF of the flythrough. GIFs are the most universally shareable
 * format — they drop straight into Messages, Slack and email.
 */
export async function renderGif(
  viewer: Viewer,
  opts: GifOptions,
  onProgress: Progress = () => {},
): Promise<Blob> {
  const size = Math.round(opts.size);
  const frames = Math.max(2, Math.round(opts.fps * opts.seconds));
  const loops = opts.loops ?? 1;
  const delay = Math.round(1000 / opts.fps);
  const gif = GIFEncoder();
  const scratch = document.createElement('canvas');
  scratch.width = size;
  scratch.height = size;
  const ctx = scratch.getContext('2d', { willReadFrequently: true })!;
  const wasPaused = viewer.paused;
  viewer.paused = true;

  try {
    for (let i = 0; i < frames; i++) {
      const t = i / frames;
      const frame = await viewer.renderFrame({
        width: size,
        height: size,
        u: (t * loops) % 1,
        time: t * opts.seconds,
      });
      ctx.drawImage(frame, 0, 0, size, size);
      const { data } = ctx.getImageData(0, 0, size, size);
      const palette = quantize(data, 256, { format: 'rgb565' });
      const index = applyPalette(data, palette, 'rgb565');
      gif.writeFrame(index, size, size, { palette, delay, repeat: 0 });
      onProgress((i + 1) / frames, `Building GIF — frame ${i + 1} of ${frames}`);
      // Let the UI breathe between frames.
      if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
    }
    gif.finish();
    return new Blob([gif.bytes() as unknown as BlobPart], { type: 'image/gif' });
  } finally {
    viewer.paused = wasPaused;
  }
}
