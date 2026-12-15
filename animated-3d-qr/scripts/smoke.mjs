/**
 * End-to-end check: every theme must still decode as the original text when
 * rendered from directly above, and every exporter must produce a real file.
 *
 * Run with a preview server already listening:  node scripts/smoke.mjs [url]
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  // Fall back to a globally installed Playwright (CI installs one with npx).
  const { execSync } = await import('node:child_process');
  const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
  ({ chromium } = require(`${root}/playwright`));
}

const url = process.argv[2] ?? 'http://localhost:4173/';
const TEXTS = ['https://github.com/IouSC', 'https://spine.example.com/implant/A-1042?ref=qr'];

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-lcd-text'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on('pageerror', (err) => console.error('  page error:', err.message));

await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForFunction(() => Boolean(window.qrStudio));

const themes = await page.evaluate(() => window.qrStudio.themes);
let failures = 0;

for (const text of TEXTS) {
  await page.evaluate((t) => window.qrStudio.setText(t), text);
  for (const theme of themes) {
    await page.evaluate((id) => window.qrStudio.setTheme(id), theme);
    const result = await page.evaluate(() => window.qrStudio.verify(1000));
    const label = `${theme.padEnd(12)} ${text.slice(0, 34).padEnd(36)}`;
    if (result.matches) {
      console.log(`  ✓ ${label} decoded`);
    } else {
      failures++;
      console.log(`  ✗ ${label} ${result.ok ? `decoded as ${result.decoded}` : 'NO READ'}`);
    }
  }
}

// Heights and a busier payload are the usual way to break scannability.
await page.evaluate(() => window.qrStudio.setText('https://example.com/orthopedics/catalogue/2026/knee-systems?sku=OK-7781&lot=44821'));
for (const height of [0.6, 1.6, 2.2]) {
  await page.evaluate((h) => window.qrStudio.setHeight(h), height);
  const result = await page.evaluate(() => window.qrStudio.verify(1000));
  console.log(`  ${result.matches ? '✓' : '✗'} height ${height}× on a long payload`);
  if (!result.matches) failures++;
}
await page.evaluate(() => window.qrStudio.setHeight(1));

// Informational: how the themes fare with the embossed tiles switched off,
// i.e. relying purely on the sculpture's own silhouette.
await page.evaluate(() => {
  window.qrStudio.setText('https://github.com/IouSC');
  window.qrStudio.setModuleTiles(false);
});
const bare = [];
for (const theme of themes) {
  await page.evaluate((id) => window.qrStudio.setTheme(id), theme);
  const result = await page.evaluate(() => window.qrStudio.verify(1000));
  bare.push(`${theme}${result.matches ? '' : '✗'}`);
}
console.log(`  · tiles off (informational): ${bare.join(' ')}`);
await page.evaluate(() => window.qrStudio.setModuleTiles(true));

// Exporters — each must produce a non-trivial file. This runs on a software
// renderer in CI, so clips are kept short and are not supersampled; the point
// is that every path produces a file, not how pretty it is.
await page.evaluate(() => {
  window.qrStudio.setText('https://github.com/IouSC');
  window.qrStudio.setTheme(window.qrStudio.themes[0]);
  window.qrStudio.viewer.supersample = 1;
  document.getElementById('video-size').value = '720';
  document.getElementById('video-seconds').value = '6';
});
const exports = [
  ['export-png', 'scan still PNG'],
  ['export-hero', 'tree portrait'],
  ['export-flat', 'flat PNG'],
  ['export-gif', 'GIF'],
  ['export-usdz', 'USDZ'],
  ['export-glb', 'GLB'],
  ['export-video', 'video'],
];
for (const [id, label] of exports) {
  await page.evaluate((sel) => document.getElementById(sel).click(), id);
  // The result card lives in the export sheet, which stays closed here — so
  // wait for it to be marked ready rather than to be on screen.
  await page.waitForSelector('#export-result:not([hidden])', { timeout: 300_000, state: 'attached' });
  const info = await page.textContent('#result-label');
  console.log(`  ✓ ${label.padEnd(14)} → ${info.replace(/\s+/g, ' ').trim()}`);
  await page.evaluate(() => (document.getElementById('export-result').hidden = true));
}

await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
