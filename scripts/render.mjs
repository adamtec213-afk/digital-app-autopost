// Renders today's post: out/post.jpg (1080x1350), out/reel.mp4 (1080x1920, music), out/meta.json (captions).
// Usage: node scripts/render.mjs [--date YYYY-MM-DD] [--out out] [--skip-video]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(ROOT, 'out')));
const SKIP_VIDEO = process.argv.includes('--skip-video');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'content.json'), 'utf8'));

// ---- pick today's variant (Morocco date)
const dateStr = arg('--date', new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Casablanca' }));
const day = Math.floor(Date.parse(dateStr + 'T00:00:00Z') / 86400000);
const P = cfg.products, half = Math.floor(day / 2);
const plan = {
  date: dateStr,
  image: { product: P[day % P.length], design: cfg.designs[half % cfg.designs.length] },
  reel: { product: P[(day + 1) % P.length], hook: half % cfg.hooksPerProduct }
};
const pick = (arr, i) => arr[i % arr.length];
plan.image.caption = pick(cfg.captions[plan.image.product].image, half) + '\n\n' + cfg.hashtags;
plan.reel.caption = pick(cfg.captions[plan.reel.product].reel, half) + '\n\n' + cfg.hashtags;
console.log('plan', JSON.stringify({ ...plan, image: { ...plan.image, caption: '…' }, reel: { ...plan.reel, caption: '…' } }));

// ---- browser
function findBrowser() {
  const c = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium-browser', '/usr/bin/chromium',
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
  const p = c.find(x => x && fs.existsSync(x));
  if (!p) throw new Error('No Chrome/Edge found; set CHROME_PATH');
  return p;
}
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: ['--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1'] });
const page = await browser.newPage();
const tpl = (f, q) => pathToFileURL(path.join(ROOT, 'templates', f)).href + '?' + new URLSearchParams(q);

// image
await page.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 1 });
await page.goto(tpl('poster.html', { p: plan.image.product, d: plan.image.design, s: '45' }), { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path.join(OUT, 'post.jpg'), type: 'jpeg', quality: 92 });
console.log('image ok');

// video
if (!SKIP_VIDEO) {
  const FPS = 30, DUR = 26.5, frames = path.join(OUT, 'frames');
  fs.rmSync(frames, { recursive: true, force: true }); fs.mkdirSync(frames);
  await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
  await page.goto(tpl('ad.html', { p: plan.reel.product, h: String(plan.reel.hook) }), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const n = Math.round(FPS * DUR);
  for (let i = 0; i < n; i++) {
    await page.evaluate(t => window.render(t), i / FPS);
    await page.screenshot({ path: path.join(frames, `f_${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 90 });
  }
  console.log('frames', n);
  const music = path.join(OUT, 'music.wav');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'synth.mjs'), music], { stdio: 'inherit' });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(frames, 'f_%05d.jpg'), '-i', music,
    '-filter:a', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-shortest', '-movflags', '+faststart', path.join(OUT, 'reel.mp4')], { stdio: 'inherit' });
  fs.rmSync(frames, { recursive: true, force: true });
  console.log('video ok');
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(plan, null, 2));
