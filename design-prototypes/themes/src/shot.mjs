// Capture a theme prototype in both modes with headless Edge/Chrome (Windows-friendly):
//   node src/shot.mjs <slug> [outdir]
// Writes <slug>-light.png and <slug>-dark.png (phones row + desktop, 1760px wide).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const slug = process.argv[2];
if (!slug) throw new Error('usage: shot.mjs <slug> [outdir]');
const out = resolve(process.argv[3] || join(here, '../../../.impeccable/review/themes'));
mkdirSync(out, { recursive: true });
const bins = [
  process.env.CHROME_BIN,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const bin = bins.find((b) => existsSync(b));
if (!bin) throw new Error('no Chrome/Edge found; set CHROME_BIN');
const url = pathToFileURL(join(here, '..', `${slug}.html`)).href;
for (const m of ['light', 'dark']) {
  const file = join(out, `${slug}-${m}.png`);
  execFileSync(bin, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--virtual-time-budget=6000', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'finio-shot-'))}`,
    '--window-size=1760,2140', `--screenshot=${file}`, `${url}#${m}-still`], { stdio: 'ignore' });
  console.log(file);
}
