import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { Viewer } from '../scene/viewer';

export interface VideoOptions {
  width: number;
  height: number;
  fps: number;
  seconds: number;
  /** How many times the flythrough repeats inside the clip. */
  loops?: number;
}

export interface VideoResult {
  blob: Blob;
  extension: 'mp4' | 'webm';
  /** Which path produced the file, surfaced in the UI. */
  encoder: 'webcodecs' | 'mediarecorder';
}

export type Progress = (fraction: number, label: string) => void;

const even = (n: number) => (n % 2 === 0 ? n : n - 1);

const hasWebCodecs = () =>
  typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

/**
 * Render the flythrough to a file.
 *
 * MP4/H.264 via WebCodecs is preferred because that is the format iPhones can
 * save straight into Photos; browsers without WebCodecs fall back to
 * MediaRecorder (MP4 on Safari, WebM elsewhere).
 */
export async function renderVideo(
  viewer: Viewer,
  opts: VideoOptions,
  onProgress: Progress = () => {},
): Promise<VideoResult> {
  const width = even(opts.width);
  const height = even(opts.height);
  const frames = Math.max(2, Math.round(opts.fps * opts.seconds));
  const loops = opts.loops ?? 1;
  const wasPaused = viewer.paused;
  viewer.paused = true;
  try {
    if (hasWebCodecs()) {
      const encoded = await encodeWithWebCodecs(viewer, { width, height, frames, loops, fps: opts.fps, seconds: opts.seconds }, onProgress);
      if (encoded) return encoded;
    }
    return await encodeWithMediaRecorder(viewer, { width, height, frames, loops, fps: opts.fps, seconds: opts.seconds }, onProgress);
  } finally {
    viewer.paused = wasPaused;
  }
}

interface Job {
  width: number;
  height: number;
  frames: number;
  loops: number;
  fps: number;
  seconds: number;
}

function frameState(job: Job, i: number) {
  const t = i / job.frames;
  return { u: (t * job.loops) % 1, time: t * job.seconds };
}

async function encodeWithWebCodecs(viewer: Viewer, job: Job, onProgress: Progress): Promise<VideoResult | null> {
  const config: VideoEncoderConfig = {
    codec: 'avc1.4d0032',
    width: job.width,
    height: job.height,
    bitrate: Math.round(job.width * job.height * job.fps * 0.14),
    framerate: job.fps,
    avc: { format: 'avc' },
  };
  let supported = false;
  try {
    supported = (await VideoEncoder.isConfigSupported(config)).supported === true;
  } catch {
    supported = false;
  }
  if (!supported) return null;

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: job.width, height: job.height, frameRate: job.fps },
    fastStart: 'in-memory',
  });
  let failure: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      failure = err;
    },
  });
  encoder.configure(config);

  const frameDuration = 1e6 / job.fps;
  for (let i = 0; i < job.frames && !failure; i++) {
    const { u, time } = frameState(job, i);
    const canvas = await viewer.renderFrame({ width: job.width, height: job.height, u, time });
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * frameDuration), duration: Math.round(frameDuration) });
    encoder.encode(frame, { keyFrame: i % Math.round(job.fps) === 0 });
    frame.close();
    if (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 0));
    onProgress((i + 1) / job.frames, `Encoding MP4 — frame ${i + 1} of ${job.frames}`);
  }
  if (failure) {
    try {
      encoder.close();
    } catch {
      /* already closed */
    }
    return null;
  }
  await encoder.flush();
  encoder.close();
  muxer.finalize();
  const buffer = (muxer.target as ArrayBufferTarget).buffer;
  return { blob: new Blob([buffer], { type: 'video/mp4' }), extension: 'mp4', encoder: 'webcodecs' };
}

const RECORDER_TYPES = [
  'video/mp4;codecs=avc1.4d0032',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

async function encodeWithMediaRecorder(viewer: Viewer, job: Job, onProgress: Progress): Promise<VideoResult> {
  const mimeType = RECORDER_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  if (!mimeType) throw new Error('This browser cannot record video. Try the GIF export instead.');

  const stage = document.createElement('canvas');
  stage.width = job.width;
  stage.height = job.height;
  const ctx = stage.getContext('2d')!;
  const stream = stage.captureStream(0);
  const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: Math.round(job.width * job.height * job.fps * 0.16) });
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start();

  const interval = 1000 / job.fps;
  for (let i = 0; i < job.frames; i++) {
    const { u, time } = frameState(job, i);
    const frame = await viewer.renderFrame({ width: job.width, height: job.height, u, time });
    ctx.drawImage(frame, 0, 0);
    track.requestFrame?.();
    onProgress((i + 1) / job.frames, `Recording — frame ${i + 1} of ${job.frames}`);
    await new Promise((r) => setTimeout(r, interval));
  }
  recorder.stop();
  await done;
  track.stop();
  const blob = new Blob(chunks, { type: mimeType });
  return {
    blob,
    extension: mimeType.startsWith('video/mp4') ? 'mp4' : 'webm',
    encoder: 'mediarecorder',
  };
}
