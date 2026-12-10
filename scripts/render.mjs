// Renders today's post: out/post.jpg (1080x1350), out/reel.mp4 (1080x1920, Darija voice over + music), out/meta.json.
// Usage: node scripts/render.mjs [--date YYYY-MM-DD] [--out out] [--skip-video]
// Needs ELEVENLABS_API_KEY in the environment for the voice; without it the reel has music only.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { makePlan } from './plan.mjs';
import { makeVoice, voiceFromRepo } from './voice.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(ROOT, 'out')));
const SKIP_VIDEO = process.argv.includes('--skip-video');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'content.json'), 'utf8'));

const dateStr = arg('--date', new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Casablanca' }));
const plan = makePlan(dateStr, cfg);
console.log('plan', JSON.stringify({
  date: plan.date,
  image: { product: plan.image.product, layout: plan.image.layout, theme: plan.image.theme.name, bg: plan.image.bg, font: plan.image.font.name },
  reel: { product: plan.reel.product, theme: plan.reel.theme.name, bg: plan.reel.bg, font: plan.reel.font.name, transition: plan.reel.transition }
}));

function findBrowser() {
  const c = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium-browser', '/usr/bin/chromium',
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
  const p = c.find(x => x && fs.existsSync(x));
  if (!p) throw new Error('No Chrome/Edge found; set CHROME_PATH');
  return p;
}
fs.mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true,
  args: ['--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files'] });
const page = await browser.newPage();
const tpl = f => pathToFileURL(path.join(ROOT, 'templates', f)).href;

// ---- image
await page.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 1 });
await page.goto(tpl('poster.html'), { waitUntil: 'load' });
await page.evaluate(s => window.setup(s), plan.image);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path.join(OUT, 'post.jpg'), type: 'jpeg', quality: 92 });
console.log('image ok');

// ---- video
if (!SKIP_VIDEO) {
  const FPS = 30, frames = path.join(OUT, 'frames'), vdir = path.join(OUT, 'voice');
  // voice: files committed in voice/<date>/ first (made in the ElevenLabs site), then the API, else none
  const voice = voiceFromRepo(path.join(ROOT, 'voice', plan.date), vdir, plan.reel.voice.length)
    || await makeVoice(plan.reel.voice, vdir, cfg.voice);
  const LEAD = .2, GAP = .45;
  let durations = null;
  if (voice) {
    durations = voice.map((v, i) => +(LEAD + v.dur + (i === voice.length - 1 ? 1.4 : GAP)).toFixed(3));
    durations[0] = Math.max(durations[0], 2.2); // leave room for the hook animation
  }
  plan.reel.hasVoice = !!voice;

  fs.rmSync(frames, { recursive: true, force: true }); fs.mkdirSync(frames);
  await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
  await page.goto(tpl('ad.html'), { waitUntil: 'load' });
  const DUR = await page.evaluate(s => window.setup(s), { ...plan.reel, durations });
  await page.evaluate(() => document.fonts.ready);
  const starts = [], d = durations || [3, 3, 3, 6, 4, 3, 4.5];
  d.reduce((a, x) => (starts.push(a), a + x), 0);
  const n = Math.round(FPS * DUR);
  for (let i = 0; i < n; i++) {
    await page.evaluate(t => window.render(t), i / FPS);
    await page.screenshot({ path: path.join(frames, `f_${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 90 });
  }
  console.log('frames', n, 'dur', DUR.toFixed(2));

  const music = path.join(OUT, 'music.wav');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'synth.mjs'), music, '--dur', DUR.toFixed(3),
    '--seed', String(plan.reel.musicSeed), '--cuts', starts.slice(1).map(x => x.toFixed(3)).join(',')], { stdio: 'inherit' });

  const args = ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(frames, 'f_%05d.jpg'), '-i', music];
  let filter, map;
  if (voice) {
    voice.forEach(v => args.push('-i', v.file));
    const parts = voice.map((v, i) => `[${i + 2}:a]aresample=44100,aformat=channel_layouts=stereo,adelay=${Math.round((starts[i] + LEAD) * 1000)}:all=1[v${i}]`);
    filter = parts.join(';') + ';' + voice.map((_, i) => `[v${i}]`).join('') + `amix=inputs=${voice.length}:normalize=0,volume=1.6,asplit=2[vo][sc];` +
      `[1:a]volume=0.55[m];[m][sc]sidechaincompress=threshold=0.02:ratio=10:attack=15:release=350[md];` +
      `[md][vo]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[a]`;
    map = ['-filter_complex', filter, '-map', '0:v', '-map', '[a]'];
  } else {
    map = ['-filter:a', 'loudnorm=I=-14:TP=-1.5:LRA=11'];
  }
  execFileSync('ffmpeg', [...args, ...map, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-t', DUR.toFixed(3), '-movflags', '+faststart', path.join(OUT, 'reel.mp4')], { stdio: 'inherit' });
  fs.rmSync(frames, { recursive: true, force: true });
  console.log('video ok', voice ? '(voice over)' : '(music only)');
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify(plan, null, 2));
