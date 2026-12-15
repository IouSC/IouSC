import './style.css';
import { buildMatrix, drawFlat, type Ecc, type QrMatrix } from './qr/matrix';
import { verifyRender, type VerifyResult } from './qr/verify';
import { buildCode } from './scene/build';
import { Viewer, type ViewName } from './scene/viewer';
import { ARBOR, CLASSIC, THEMES, getTheme } from './themes';
import { renderVideo } from './export/video';
import { renderGif } from './export/gif';
import { exportGlb, exportUsdz } from './export/model';
import { canShareFiles, canvasToBlob, downloadBlob, shareOrDownload, slugify } from './export/download';

const el = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
};

interface State {
  text: string;
  ecc: Ecc;
  theme: string;
  height: number;
  speed: number;
  seed: number;
  solidFinders: boolean;
  moduleTiles: boolean;
  autoRotate: boolean;
}

const DEFAULTS: State = {
  text: 'https://github.com/IouSC',
  ecc: 'H',
  theme: ARBOR[0].id,
  height: 1,
  speed: 1,
  seed: 7,
  solidFinders: true,
  moduleTiles: true,
  autoRotate: true,
};

// Someone who has asked their system for less motion gets a still tree.
if (matchMedia('(prefers-reduced-motion: reduce)').matches) DEFAULTS.autoRotate = false;

const STORE = 'arbor';

function loadState(): State {
  const state = { ...DEFAULTS };
  const fromHash = new URLSearchParams(location.hash.slice(1));
  let saved = '';
  try {
    saved = localStorage.getItem(STORE) ?? '';
  } catch {
    /* private mode: start from defaults */
  }
  const stored = fromHash.size ? fromHash : new URLSearchParams(saved);
  const text = stored.get('text');
  if (text) state.text = text;
  const ecc = stored.get('ecc');
  if (ecc && 'LMQH'.includes(ecc)) state.ecc = ecc as Ecc;
  const theme = stored.get('theme');
  if (theme && THEMES.some((t) => t.id === theme)) state.theme = theme;
  const num = (key: string, min: number, max: number, fallback: number) => {
    const raw = stored.get(key);
    const v = Number(raw);
    return raw !== null && Number.isFinite(v) && v >= min && v <= max ? v : fallback;
  };
  state.height = num('height', 0.4, 2.2, state.height);
  state.speed = num('speed', 0, 2.5, state.speed);
  state.seed = num('seed', 0, 1e9, state.seed);
  if (stored.get('solid') !== null) state.solidFinders = stored.get('solid') === '1';
  if (stored.get('tiles') !== null) state.moduleTiles = stored.get('tiles') === '1';
  if (stored.get('turn') !== null) state.autoRotate = stored.get('turn') === '1';
  return state;
}

function persist(state: State) {
  const params = new URLSearchParams({
    text: state.text,
    ecc: state.ecc,
    theme: state.theme,
    height: String(state.height),
    speed: String(state.speed),
    seed: String(state.seed),
    solid: state.solidFinders ? '1' : '0',
    tiles: state.moduleTiles ? '1' : '0',
    turn: state.autoRotate ? '1' : '0',
  });
  try {
    localStorage.setItem(STORE, params.toString());
  } catch {
    /* nothing to do */
  }
  history.replaceState(null, '', `#${params.toString()}`);
}

const hex = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const state = loadState();
const canvas = el<HTMLCanvasElement>('view');
const viewer = new Viewer(canvas);
let matrix: QrMatrix | null = null;
let busy = false;

// ------------------------------------------------------------------ inputs --
const textInput = el<HTMLInputElement>('text');
const eccSelect = el<HTMLSelectElement>('ecc');
const heightInput = el<HTMLInputElement>('height');
const speedInput = el<HTMLInputElement>('speed');
const solidInput = el<HTMLInputElement>('solid-finders');
const tilesInput = el<HTMLInputElement>('module-tiles');
const turnInput = el<HTMLInputElement>('auto-rotate');

textInput.value = state.text;
eccSelect.value = state.ecc;
speedInput.value = String(state.speed);
solidInput.checked = state.solidFinders;
tilesInput.checked = state.moduleTiles;
turnInput.checked = state.autoRotate;

/** A tiny canopy seen from above: what each season's code will look like. */
function swatch(dark: number, light: number, accent: number): string {
  const pattern = '1011001101110100101101011';
  let dots = '';
  for (let i = 0; i < 25; i++) {
    const on = pattern[i] === '1';
    const fill = on ? dark : i % 7 === 3 ? accent : light;
    dots += `<circle cx="${6 + (i % 5) * 8.5}" cy="${6 + Math.floor(i / 5) * 8.5}" r="4.9" fill="${hex(fill)}"/>`;
  }
  return `<svg viewBox="0 0 46 46" aria-hidden="true"><rect width="46" height="46" fill="${hex(light)}"/>${dots}</svg>`;
}

function renderPickers() {
  const seasons = el('seasons');
  seasons.innerHTML = '';
  for (const theme of ARBOR) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'season';
    button.innerHTML = `${swatch(...theme.swatch)}<span>${escapeHtml(theme.name)}</span>`;
    button.setAttribute('aria-pressed', String(theme.id === state.theme));
    button.addEventListener('click', () => chooseTheme(theme.id));
    seasons.append(button);
  }
  const classics = el('classics');
  classics.innerHTML = '';
  for (const theme of CLASSIC) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.textContent = theme.name;
    button.setAttribute('aria-pressed', String(theme.id === state.theme));
    button.addEventListener('click', () => chooseTheme(theme.id));
    classics.append(button);
  }
}

function chooseTheme(id: string) {
  if (id === state.theme) return;
  state.theme = id;
  renderPickers();
  rebuild(true);
}

// ------------------------------------------------------------------ build ---
function rebuild(intro: boolean) {
  const theme = getTheme(state.theme);
  const isTree = theme.style === 'organism';
  matrix = buildMatrix(state.text.trim(), state.ecc);
  const built = buildCode(matrix, theme, {
    seed: state.seed,
    heightScale: state.height,
    solidFinders: state.solidFinders,
    moduleTiles: state.moduleTiles,
    quiet: 4,
  });
  viewer.setCode(built, theme, { intro });
  viewer.speed = state.speed;
  viewer.autoRotate = state.autoRotate;

  const root = document.documentElement.style;
  const accent = isTree ? theme.swatch[0] : theme.palette.structure;
  root.setProperty('--accent', hex(accent));
  root.setProperty('--leaf', hex(isTree ? theme.swatch[0] : theme.palette.structure));
  root.setProperty('--bloom', hex(isTree ? theme.swatch[1] : theme.palette.ground));
  document.body.style.background = hex(theme.palette.background);
  el('veil').style.background = hex(theme.palette.background);

  el('blurb').textContent = theme.blurb;
  el('qr-stats').textContent =
    `Version ${matrix.version} · ${matrix.size}×${matrix.size} modules · ` +
    `${built.instances.toLocaleString()} pieces`;
  el('classic-options').hidden = isTree;
  heightInput.min = isTree ? '0.7' : '0.4';
  heightInput.max = isTree ? '1.5' : '2.2';
  state.height = Math.min(Number(heightInput.max), Math.max(Number(heightInput.min), state.height));
  heightInput.value = String(state.height);
  el('height-value').textContent = `${state.height.toFixed(2)}×`;
  persist(state);
  // Let the tree finish growing before borrowing the renderer to check it.
  scheduleCheck(intro ? 3700 : 500);
}

let debounce = 0;
textInput.addEventListener('input', () => {
  state.text = textInput.value;
  clearTimeout(debounce);
  debounce = window.setTimeout(() => rebuild(false), 400);
});
eccSelect.addEventListener('change', () => {
  state.ecc = eccSelect.value as Ecc;
  rebuild(false);
});
heightInput.addEventListener('input', () => {
  state.height = Number(heightInput.value);
  el('height-value').textContent = `${state.height.toFixed(2)}×`;
  clearTimeout(debounce);
  debounce = window.setTimeout(() => rebuild(false), 140);
});
speedInput.addEventListener('input', () => {
  state.speed = Number(speedInput.value);
  viewer.speed = state.speed;
  el('speed-value').textContent = `${state.speed.toFixed(2)}×`;
  persist(state);
});
solidInput.addEventListener('change', () => {
  state.solidFinders = solidInput.checked;
  rebuild(false);
});
tilesInput.addEventListener('change', () => {
  state.moduleTiles = tilesInput.checked;
  rebuild(false);
});
turnInput.addEventListener('change', () => {
  state.autoRotate = turnInput.checked;
  viewer.autoRotate = state.autoRotate;
  persist(state);
});
el('shuffle').addEventListener('click', () => {
  state.seed = Math.floor(Math.random() * 1e9);
  rebuild(true);
});

// ------------------------------------------------------------------ views ---
const viewButtons = [...document.querySelectorAll<HTMLButtonElement>('#views button')];
function showView(view: ViewName) {
  for (const button of viewButtons) button.setAttribute('aria-pressed', String(button.dataset.view === view));
}
for (const button of viewButtons) {
  button.addEventListener('click', () => viewer.flyTo(button.dataset.view as ViewName));
}
viewer.onViewChange = (view) => showView(view);
el('reveal').addEventListener('click', () => {
  viewer.playReveal();
  showView('hero');
});

// Keep the tree framed in whatever the interface leaves uncovered.
const panel = el('panel');
const compact = matchMedia('(max-width: 760px)');
function layout() {
  const box = panel.getBoundingClientRect();
  viewer.setInsets(
    compact.matches
      ? { left: 0, right: 0, top: 64, bottom: Math.max(90, innerHeight - box.top + 10) }
      : { left: box.right + 10, right: 0, top: 30, bottom: 84 },
  );
}
if (compact.matches) panel.classList.add('folded');
el('panel-grip').addEventListener('click', () => panel.classList.toggle('folded'));
panel.addEventListener('transitionend', layout);
compact.addEventListener('change', layout);

// ------------------------------------------------------------ scan checking --
const statusPill = el<HTMLButtonElement>('scan-status');
const statusLabel = el('scan-label');
let checkTimer = 0;
let checkRun = 0;

async function verifyNow(pixels = 900): Promise<VerifyResult> {
  if (!matrix) return { ok: false, decoded: null, matches: false };
  const shot = await viewer.renderFrame({ width: pixels, height: pixels, top: true, motion: 0 });
  return verifyRender(shot, matrix.text);
}

function scheduleCheck(delay: number) {
  clearTimeout(checkTimer);
  statusPill.dataset.state = 'checking';
  statusLabel.textContent = 'Checking…';
  checkTimer = window.setTimeout(runCheck, delay);
}

/** Decode the canopy from above with a real reader, and say so honestly. */
async function runCheck() {
  if (busy) {
    scheduleCheck(800);
    return;
  }
  const run = ++checkRun;
  const result = await verifyNow();
  if (run !== checkRun) return;
  if (result.matches) {
    statusPill.dataset.state = 'ok';
    statusLabel.textContent = 'Scans from above';
  } else {
    statusPill.dataset.state = 'bad';
    statusLabel.textContent = result.ok ? 'Reads as something else' : 'Does not scan yet';
  }
}
statusPill.addEventListener('click', () => scheduleCheck(0));

// ----------------------------------------------------------------- export ---
const sheet = el('sheet');
const backdrop = el('sheet-backdrop');
const progress = el('progress');
const progressBar = el('progress-bar');
const overlay = el('overlay');
const overlayText = el('overlay-text');
const status = el('export-status');
const resultCard = el('export-result');
const resultLabel = el('result-label');
const shareButton = el<HTMLButtonElement>('result-share');
const downloadButton = el<HTMLButtonElement>('result-download');
const exportButtons = [...document.querySelectorAll<HTMLButtonElement>('.exports button')];

function openSheet(open: boolean) {
  sheet.hidden = !open;
  backdrop.hidden = !open;
}
el('export-open').addEventListener('click', () => openSheet(true));
el('sheet-close').addEventListener('click', () => openSheet(false));
backdrop.addEventListener('click', () => !busy && openSheet(false));

let pending: { blob: Blob; filename: string } | null = null;

function setProgress(fraction: number, label: string) {
  progress.hidden = false;
  progressBar.style.width = `${Math.round(fraction * 100)}%`;
  overlayText.textContent = label;
}

function setBusy(on: boolean, label = 'Working…') {
  busy = on;
  overlay.hidden = !on;
  overlayText.textContent = label;
  for (const button of exportButtons) button.disabled = on;
  if (!on) {
    progress.hidden = true;
    progressBar.style.width = '0%';
  }
}

const prettySize = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;

/**
 * Hand the finished file over. The share sheet has to be opened from a fresh
 * tap (iOS drops the user gesture across a long render), so anything that took
 * a while is offered through the result card instead of shared automatically.
 */
async function deliver(blob: Blob, filename: string) {
  pending = { blob, filename };
  resultCard.hidden = false;
  resultLabel.innerHTML = `<b>${escapeHtml(filename)}</b> · ${prettySize(blob.size)}`;
  const shareable = canShareFiles([new File([blob], filename, { type: blob.type })]);
  shareButton.hidden = !shareable;
  if (!shareable) {
    downloadBlob(blob, filename);
    status.textContent = `Saved ${filename}.`;
    return;
  }
  status.innerHTML = 'Ready — tap <b>Share…</b> to save it to Photos or send it on.';
}

shareButton.addEventListener('click', async () => {
  if (!pending) return;
  const how = await shareOrDownload(pending.blob, pending.filename, 'A link, grown into a tree');
  status.textContent = how === 'shared' ? 'Shared.' : `Saved ${pending.filename}.`;
});
downloadButton.addEventListener('click', () => {
  if (!pending) return;
  downloadBlob(pending.blob, pending.filename);
  status.textContent = `Saved ${pending.filename}.`;
});

function filename(extension: string, suffix = '') {
  return `${slugify(state.text)}-${state.theme}${suffix}.${extension}`;
}

/** Pixel size for the chosen shape; `size` is the short side. */
function frameSize(): { width: number; height: number } {
  const aspect = Number(el<HTMLSelectElement>('video-shape').value);
  const size = Number(el<HTMLSelectElement>('video-size').value);
  return aspect >= 1
    ? { width: Math.round(size * aspect), height: size }
    : { width: size, height: Math.round(size / aspect) };
}

async function run(label: string, task: () => Promise<{ blob: Blob; name: string }>) {
  if (busy) return;
  setBusy(true, label);
  resultCard.hidden = true;
  try {
    const { blob, name } = await task();
    await deliver(blob, name);
  } catch (error) {
    console.error(error);
    status.textContent = `Export failed: ${(error as Error).message}`;
  } finally {
    setBusy(false);
  }
}

el('export-video').addEventListener('click', () =>
  run('Filming the reveal…', async () => {
    const seconds = Number(el<HTMLSelectElement>('video-seconds').value);
    const result = await renderVideo(viewer, { ...frameSize(), fps: 30, seconds }, setProgress);
    return { blob: result.blob, name: filename(result.extension) };
  }),
);

el('export-gif').addEventListener('click', () =>
  run('Building the GIF…', async () => {
    const seconds = Math.min(6, Number(el<HTMLSelectElement>('video-seconds').value));
    const blob = await renderGif(viewer, { size: 480, fps: 15, seconds }, setProgress);
    return { blob, name: filename('gif') };
  }),
);

el('export-hero').addEventListener('click', () =>
  run('Taking its portrait…', async () => {
    const { width, height } = frameSize();
    const scale = 2048 / Math.max(width, height);
    const shot = await viewer.renderFrame({
      width: Math.round(width * scale),
      height: Math.round(height * scale),
      view: 'hero',
    });
    return { blob: await canvasToBlob(shot, 'image/png'), name: filename('png', '-tree') };
  }),
);

el('export-png').addEventListener('click', () =>
  run('Looking straight down…', async () => {
    const shot = await viewer.renderFrame({ width: 2048, height: 2048, top: true, motion: 0 });
    return { blob: await canvasToBlob(shot, 'image/png'), name: filename('png', '-scan') };
  }),
);

el('export-flat').addEventListener('click', () =>
  run('Drawing the plain code…', async () => {
    if (!matrix) throw new Error('Nothing to export yet');
    const flat = drawFlat(matrix, document.createElement('canvas'), { pixels: 2048 });
    return { blob: await canvasToBlob(flat, 'image/png'), name: filename('png', '-plain') };
  }),
);

el('export-usdz').addEventListener('click', () =>
  run('Packing it for AR…', async () => {
    if (!viewer.built) throw new Error('Nothing to export yet');
    return { blob: await exportUsdz(viewer.built.group), name: filename('usdz') };
  }),
);

el('export-glb').addEventListener('click', () =>
  run('Packing the model…', async () => {
    if (!viewer.built) throw new Error('Nothing to export yet');
    return { blob: await exportGlb(viewer.built.group), name: filename('glb') };
  }),
);

// ------------------------------------------------------------------ start ---
el('speed-value').textContent = `${state.speed.toFixed(2)}×`;
renderPickers();
viewer.resize();
layout();
rebuild(true);
viewer.start();
requestAnimationFrame(() => el('veil').classList.add('clear'));

// Automation/debug hook: drives the same code paths the UI does.
(window as unknown as { qrStudio: unknown }).qrStudio = {
  themes: THEMES.map((t) => t.id),
  state,
  get matrix() {
    return matrix;
  },
  verify: (pixels?: number) => verifyNow(pixels),
  /** Decode any canvas against the current text — for diagnosing a render. */
  decode: (source: HTMLCanvasElement) => verifyRender(source, matrix ? matrix.text : ''),
  verifyFlat(pixels = 1000) {
    if (!matrix) return { ok: false, decoded: null, matches: false };
    const flat = drawFlat(matrix, document.createElement('canvas'), { pixels });
    return verifyRender(flat, matrix.text);
  },
  setTheme(id: string) {
    state.theme = id;
    renderPickers();
    rebuild(false);
  },
  setText(text: string) {
    state.text = text;
    textInput.value = text;
    rebuild(false);
  },
  setHeight(value: number) {
    state.height = value;
    rebuild(false);
  },
  setSolidFinders(on: boolean) {
    state.solidFinders = on;
    solidInput.checked = on;
    rebuild(false);
  },
  setModuleTiles(on: boolean) {
    state.moduleTiles = on;
    tilesInput.checked = on;
    rebuild(false);
  },
  viewer,
};

new ResizeObserver(() => {
  viewer.resize();
  layout();
}).observe(canvas.parentElement ?? canvas);
window.addEventListener('beforeunload', () => viewer.dispose());
