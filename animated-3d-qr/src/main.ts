import './style.css';
import { buildMatrix, drawFlat, type Ecc, type QrMatrix } from './qr/matrix';
import { verifyRender } from './qr/verify';
import { buildCode, type BuiltCode } from './scene/build';
import { Viewer } from './scene/viewer';
import { THEMES, getTheme, themesByIndustry } from './themes';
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
}

const DEFAULTS: State = {
  text: 'https://github.com/IouSC',
  ecc: 'H',
  theme: 'spine',
  height: 1,
  speed: 1,
  seed: 7,
  solidFinders: true,
  moduleTiles: true,
};

function loadState(): State {
  const state = { ...DEFAULTS };
  const params = new URLSearchParams(location.hash.slice(1));
  const stored = params.size ? params : new URLSearchParams(localStorage.getItem('a3dqr') ?? '');
  const text = stored.get('text');
  if (text) state.text = text;
  const ecc = stored.get('ecc');
  if (ecc && 'LMQH'.includes(ecc)) state.ecc = ecc as Ecc;
  const theme = stored.get('theme');
  if (theme) state.theme = theme;
  const num = (key: string, min: number, max: number, fallback: number) => {
    const v = Number(stored.get(key));
    return Number.isFinite(v) && v >= min && v <= max ? v : fallback;
  };
  state.height = num('height', 0.4, 2.2, state.height);
  state.speed = num('speed', 0, 2.5, state.speed);
  state.seed = num('seed', 0, 1e9, state.seed);
  if (stored.get('solid') !== null) state.solidFinders = stored.get('solid') === '1';
  if (stored.get('tiles') !== null) state.moduleTiles = stored.get('tiles') === '1';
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
  });
  localStorage.setItem('a3dqr', params.toString());
  history.replaceState(null, '', `#${params.toString()}`);
}

const state = loadState();
const canvas = el<HTMLCanvasElement>('view');
const viewer = new Viewer(canvas);
let matrix: QrMatrix | null = null;
let busy = false;

// ------------------------------------------------------------------ inputs --
const textInput = el<HTMLTextAreaElement>('text');
const eccSelect = el<HTMLSelectElement>('ecc');
const heightInput = el<HTMLInputElement>('height');
const speedInput = el<HTMLInputElement>('speed');
const solidInput = el<HTMLInputElement>('solid-finders');
const tilesInput = el<HTMLInputElement>('module-tiles');
const themeList = el('themes');

textInput.value = state.text;
eccSelect.value = state.ecc;
heightInput.value = String(state.height);
speedInput.value = String(state.speed);
solidInput.checked = state.solidFinders;
tilesInput.checked = state.moduleTiles;

function renderThemePicker() {
  themeList.innerHTML = '';
  for (const { industry, themes } of themesByIndustry()) {
    const label = document.createElement('div');
    label.className = 'theme-industry';
    label.textContent = industry;
    themeList.append(label);
    for (const theme of themes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'theme';
      button.textContent = theme.name;
      if (theme.style === 'organism') {
        const badge = document.createElement('em');
        badge.className = 'theme-style';
        badge.textContent = 'one piece';
        badge.title = 'A single connected structure whose extremities land on the modules';
        button.append(badge);
      }
      button.dataset.theme = theme.id;
      button.setAttribute('aria-pressed', String(theme.id === state.theme));
      button.addEventListener('click', () => {
        state.theme = theme.id;
        renderThemePicker();
        rebuild();
      });
      themeList.append(button);
    }
  }
  el('theme-blurb').textContent = getTheme(state.theme).blurb;
}

// ------------------------------------------------------------------ build ---
function rebuild() {
  const theme = getTheme(state.theme);
  matrix = buildMatrix(state.text.trim(), state.ecc);
  const built: BuiltCode = buildCode(matrix, theme, {
    seed: state.seed,
    heightScale: state.height,
    solidFinders: state.solidFinders,
    moduleTiles: state.moduleTiles,
    quiet: 4,
  });
  viewer.setCode(built, theme);
  viewer.speed = state.speed;
  el('qr-stats').innerHTML =
    `Version <b>${matrix.version}</b> · <b>${matrix.size}×${matrix.size}</b> modules · ` +
    `<b>${matrix.darkCount}</b> dark · ECC <b>${matrix.ecc}</b>`;
  el('scene-stats').textContent = `${built.instances.toLocaleString()} animated pieces`;
  el('badge-theme').textContent = `${theme.name} · ${theme.industry}`;
  setVerifyMessage('Renders the top-down view and decodes it with a real QR reader.', '');
  persist(state);
}

let debounce = 0;
textInput.addEventListener('input', () => {
  state.text = textInput.value;
  clearTimeout(debounce);
  debounce = window.setTimeout(rebuild, 350);
});
eccSelect.addEventListener('change', () => {
  state.ecc = eccSelect.value as Ecc;
  rebuild();
});
heightInput.addEventListener('input', () => {
  state.height = Number(heightInput.value);
  el('height-value').textContent = `${state.height.toFixed(2)}×`;
  clearTimeout(debounce);
  debounce = window.setTimeout(rebuild, 120);
});
speedInput.addEventListener('input', () => {
  state.speed = Number(speedInput.value);
  viewer.speed = state.speed;
  el('speed-value').textContent = `${state.speed.toFixed(2)}×`;
  persist(state);
});
solidInput.addEventListener('change', () => {
  state.solidFinders = solidInput.checked;
  rebuild();
});
tilesInput.addEventListener('change', () => {
  state.moduleTiles = tilesInput.checked;
  rebuild();
  if (!state.moduleTiles) {
    setVerifyMessage(
      'Tiles off — the code now depends on the sculpture\'s own silhouette. Run <b>Verify it scans</b> before you publish it.',
      'bad',
    );
  }
});
el('shuffle').addEventListener('click', () => {
  state.seed = Math.floor(Math.random() * 1e9);
  rebuild();
});

// ------------------------------------------------------------------- view ---
const toggleView = el<HTMLButtonElement>('toggle-view');
toggleView.addEventListener('click', () => {
  const next = viewer.getMode() === 'top' ? 'studio' : 'top';
  viewer.setMode(next);
  toggleView.textContent = next === 'top' ? '3D view' : 'Top view';
  toggleView.setAttribute('aria-pressed', String(next === 'top'));
  el('badge-mode').textContent = next === 'top' ? 'Top view · scannable' : '3D view';
  el('stage-hint').textContent =
    next === 'top' ? 'This is what a scanner sees' : 'Drag to orbit · scroll to zoom';
});

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function setVerifyMessage(html: string, tone: 'good' | 'bad' | '') {
  const node = el('verify-result');
  node.innerHTML = html;
  node.className = `hint${tone ? ` ${tone}` : ''}`;
}

async function verifyNow(pixels = 900) {
  if (!matrix) return { ok: false, decoded: null, matches: false };
  const shot = await viewer.renderFrame({ width: pixels, height: pixels, top: true, motion: 0 });
  return verifyRender(shot, matrix.text);
}

el('verify').addEventListener('click', async () => {
  setVerifyMessage('Rendering the top-down view…', '');
  const result = await verifyNow();
  if (result.matches) {
    setVerifyMessage(
      `✅ Decoded from the top-down render — this sculpture scans${result.at ? ` (read at ${result.at}px)` : ''}.`,
      'good',
    );
  } else if (result.ok) {
    setVerifyMessage(
      `⚠️ Something decoded, but as <b>${escapeHtml((result.decoded ?? '').slice(0, 60))}</b>. Reshuffle the layout or lower the height.`,
      'bad',
    );
  } else {
    setVerifyMessage(
      '❌ No read. Turn on <b>embossed module tiles</b> and <b>solid corner markers</b>, keep error correction at <b>H</b>, or lower the height.',
      'bad',
    );
  }
});

// ----------------------------------------------------------------- export ---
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
async function deliver(blob: Blob, filename: string, immediate: boolean) {
  pending = { blob, filename };
  resultCard.hidden = false;
  resultLabel.innerHTML = `<b>${filename}</b> · ${prettySize(blob.size)}`;
  const shareable = canShareFiles([new File([blob], filename, { type: blob.type })]);
  shareButton.hidden = !shareable;
  if (immediate && !shareable) {
    downloadBlob(blob, filename);
    status.textContent = `Saved ${filename}.`;
    return;
  }
  status.innerHTML = shareable
    ? 'Ready — tap <b>Share…</b> to save it to Photos or send it on.'
    : 'Ready — tap <b>Download</b> to save it.';
}

shareButton.addEventListener('click', async () => {
  if (!pending) return;
  const how = await shareOrDownload(pending.blob, pending.filename, 'Animated 3D QR code');
  status.textContent = how === 'shared' ? 'Shared.' : `Saved ${pending.filename}.`;
});
downloadButton.addEventListener('click', () => {
  if (!pending) return;
  downloadBlob(pending.blob, pending.filename);
  status.textContent = `Saved ${pending.filename}.`;
});

function filename(extension: string) {
  return `${slugify(state.text)}-${state.theme}.${extension}`;
}

async function run(label: string, task: () => Promise<{ blob: Blob; extension: string }>, immediate = true) {
  if (busy) return;
  setBusy(true, label);
  resultCard.hidden = true;
  try {
    const { blob, extension } = await task();
    await deliver(blob, filename(extension), immediate);
  } catch (error) {
    console.error(error);
    status.textContent = `Export failed: ${(error as Error).message}`;
  } finally {
    setBusy(false);
  }
}

el('export-video').addEventListener('click', () =>
  run('Rendering video…', async () => {
    const size = Number(el<HTMLSelectElement>('video-size').value);
    const seconds = Number(el<HTMLSelectElement>('video-seconds').value);
    const result = await renderVideo(viewer, { width: size, height: size, fps: 30, seconds }, setProgress);
    return { blob: result.blob, extension: result.extension };
  }),
);

el('export-gif').addEventListener('click', () =>
  run('Building GIF…', async () => {
    const seconds = Math.min(6, Number(el<HTMLSelectElement>('video-seconds').value));
    const blob = await renderGif(viewer, { size: 480, fps: 15, seconds }, setProgress);
    return { blob, extension: 'gif' };
  }),
);

el('export-png').addEventListener('click', () =>
  run('Rendering still…', async () => {
    const shot = await viewer.renderFrame({ width: 2048, height: 2048, top: true, motion: 0 });
    return { blob: await canvasToBlob(shot, 'image/png'), extension: 'png' };
  }),
);

el('export-flat').addEventListener('click', () =>
  run('Drawing QR…', async () => {
    if (!matrix) throw new Error('Nothing to export yet');
    const flat = drawFlat(matrix, document.createElement('canvas'), { pixels: 2048 });
    return { blob: await canvasToBlob(flat, 'image/png'), extension: 'png' };
  }),
);

el('export-usdz').addEventListener('click', () =>
  run('Baking USDZ…', async () => {
    if (!viewer.built) throw new Error('Nothing to export yet');
    return { blob: await exportUsdz(viewer.built.group), extension: 'usdz' };
  }),
);

el('export-glb').addEventListener('click', () =>
  run('Baking GLB…', async () => {
    if (!viewer.built) throw new Error('Nothing to export yet');
    return { blob: await exportGlb(viewer.built.group), extension: 'glb' };
  }),
);

// ------------------------------------------------------------------ start ---
el('height-value').textContent = `${state.height.toFixed(2)}×`;
el('speed-value').textContent = `${state.speed.toFixed(2)}×`;
renderThemePicker();
rebuild();
viewer.resize();
viewer.setMode('studio');
viewer.start();

// Automation/debug hook: drives the same code paths the UI buttons do.
(window as unknown as { qrStudio: unknown }).qrStudio = {
  themes: THEMES.map((t) => t.id),
  state,
  get matrix() {
    return matrix;
  },
  verify: (pixels?: number) => verifyNow(pixels),
  setTheme(id: string) {
    state.theme = id;
    renderThemePicker();
    rebuild();
  },
  setText(text: string) {
    state.text = text;
    textInput.value = text;
    rebuild();
  },
  setHeight(value: number) {
    state.height = value;
    heightInput.value = String(value);
    rebuild();
  },
  setSolidFinders(on: boolean) {
    state.solidFinders = on;
    solidInput.checked = on;
    rebuild();
  },
  setModuleTiles(on: boolean) {
    state.moduleTiles = on;
    tilesInput.checked = on;
    rebuild();
  },
  viewer,
  /** Decode the plain 2D code — a control for the render-based check. */
  verifyFlat(pixels = 1000) {
    if (!matrix) return { ok: false, decoded: null, matches: false };
    const flat = drawFlat(matrix, document.createElement('canvas'), { pixels });
    return verifyRender(flat, matrix.text);
  },
};

new ResizeObserver(() => viewer.resize()).observe(canvas.parentElement ?? canvas);
window.addEventListener('beforeunload', () => viewer.dispose());
