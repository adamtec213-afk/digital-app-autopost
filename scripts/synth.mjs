// Synthesizes an upbeat background track synced to the ad's scene cuts.
// Usage: node synth.mjs out.wav [--dur 26.5] [--seed N] [--cuts 3,6,9,15,19,22]
// The seed changes tempo, key and chord progression so each day's track is different.
import fs from 'node:fs';
const out = process.argv[2];
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SEED = parseInt(arg('--seed', '0'), 10) || 0;
const DUR = parseFloat(arg('--dur', '26.5'));
const CUTS = arg('--cuts', '3,6,9,15,19,22').split(',').map(Number);
const SR = 44100, N = Math.floor(SR * DUR);
const L = new Float32Array(N), R = new Float32Array(N);
const BPM = [112, 118, 120, 124, 128][SEED % 5], BEAT = 60 / BPM, BAR = BEAT * 4;
const KEY = [0, 2, -2, 3, -3, 5, -4][SEED % 7];
const MUSIC_START = CUTS[0]; // drop at the first cut
let seed = 1 + SEED; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1;
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
function add(t0, len, fn, gl = 1, gr = 1) {
  const s0 = Math.floor(t0 * SR), n = Math.floor(len * SR);
  for (let i = 0; i < n; i++) { const k = s0 + i; if (k < 0 || k >= N) continue; const v = fn(i / SR, i); L[k] += v * gl; R[k] += v * gr; }
}
// ---- instruments
function kick(t) { add(t, .45, (x) => { const f = 45 + 110 * Math.exp(-x * 28); return Math.sin(2 * Math.PI * f * x - 0) * Math.exp(-x * 7) * .95 + (x < .004 ? rnd() * .3 : 0); }); }
function clap(t, g = .32) {
  let lp = 0;
  add(t, .25, (x) => { const n = rnd(); const hp = n - lp; lp = lp + .25 * (n - lp); const env = (Math.exp(-x * 22) + (x < .02 ? .6 : 0) * Math.exp(-((x * 1000) % 7) * .4)); return hp * env * g; }, .9, 1.1);
}
function hat(t, open = false, g = .11) {
  let prev = 0, prev2 = 0;
  add(t, open ? .22 : .05, (x) => { const n = rnd(); const hp = n - 1.8 * prev + .85 * prev2; prev2 = prev; prev = n; return hp * Math.exp(-x * (open ? 14 : 70)) * g * .5; }, 1.15, .85);
}
function bass(t, midi, len, g = .34) {
  const f = mtof(midi);
  add(t, len, (x) => { const a = Math.min(1, x / .008) * Math.exp(-x * 1.6) * (x > len - .03 ? (len - x) / .03 : 1); const s = Math.sin(2 * Math.PI * f * x); return Math.tanh(s * 2.2) * .7 * a * g + Math.sin(Math.PI * f * x) * .25 * a * g; });
}
function pad(t, notes, len, g = .045) {
  const fs_ = notes.map(mtof); let lp = 0;
  add(t, len, (x) => {
    let s = 0; for (const f of fs_) for (const d of [-.12, .12]) { const ph = (f * (1 + d / 100 * 5) * x) % 1; s += ph * 2 - 1; }
    lp += .06 * (s - lp);
    const a = Math.min(1, x / .25) * Math.min(1, (len - x) / .3);
    return lp * a * g;
  }, .9, 1.1);
}
function pluck(t, midi, g = .09) {
  const f = mtof(midi);
  add(t, .3, (x) => { const ph = (f * x) % 1; return ((ph < .5 ? 1 : -1) * .5 + Math.sin(2 * Math.PI * f * x)) * Math.exp(-x * 13) * g; }, 1.2, .8);
}
function impact(t, g = .6) {
  let lp = 0;
  add(t, 1.4, (x) => { const n = rnd(); lp += .08 * (n - lp); return (Math.sin(2 * Math.PI * (38 + 40 * Math.exp(-x * 9)) * x) * Math.exp(-x * 3.2) * .9 + lp * Math.exp(-x * 4) * 1.6) * g; });
}
function riser(t, len, g = .22) {
  let lp = 0;
  add(t, len, (x) => { const p = x / len; const n = rnd(); lp += (.01 + .5 * p * p) * (n - lp); return lp * p * p * g * 2.2; }, .8, 1.2);
}
// ---- arrangement
const PROGS = [
  [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], // Am F C G
  [[57, 60, 64], [55, 59, 62], [53, 57, 60], [52, 56, 59]], // Am G F E
  [[57, 60, 64], [52, 55, 59], [53, 57, 60], [55, 59, 62]], // Am Em F G
  [[53, 57, 60], [55, 59, 62], [57, 60, 64], [57, 60, 64]]  // F G Am Am
];
const chords = PROGS[Math.floor(SEED / 5) % PROGS.length].map(c => c.map(n => n + KEY));
const roots = chords.map(c => c[0] - 12);
// Intro: filtered pad + ticking hats + riser into the first cut
pad(0, [...chords[0], chords[0][0] + 12], MUSIC_START, .035);
for (let t = 0; t < MUSIC_START - .05; t += BEAT / 2) hat(t, false, .06);
riser(Math.max(0, MUSIC_START - 1.4), Math.min(1.4, MUSIC_START));
// Main 3 - 26.5
for (let t = MUSIC_START, bar = 0; t < DUR - .01; t += BAR, bar++) {
  const ci = bar % 4;
  pad(t, chords[ci], BAR, .04);
  for (let b = 0; b < 4; b++) {
    const bt = t + b * BEAT;
    if (bt >= DUR - 1.2) continue;
    kick(bt);
    if (b === 1 || b === 3) clap(bt);
    hat(bt + BEAT / 2, b === 3, .12);
    hat(bt + BEAT / 4, false, .05); hat(bt + 3 * BEAT / 4, false, .05);
    // bass: root on 8ths with octave pop
    bass(bt, roots[ci], BEAT * .45);
    bass(bt + BEAT / 2, b === 2 ? roots[ci] + 12 : roots[ci], BEAT * .4, .28);
  }
  // little pluck motif every other bar
  if (bar % 2 === 1) { const m = chords[ci].map(n => n + 12); [0, .75, 1.5, 2.25, 3].forEach((o, i) => pluck(t + o * BEAT, m[i % 3] + (i === 4 ? 12 : 0))); }
}
// accents synced to video cuts
impact(CUTS[0], .55); if (CUTS[2]) impact(CUTS[2], .4); if (CUTS[5]) impact(CUTS[5], .5);
if (CUTS[2]) riser(CUTS[2] - 1.4, 1.4, .16); if (CUTS[5]) riser(CUTS[5] - 1.4, 1.4, .18);
// ending sting
impact(DUR - 1.2, .35);
// ---- master: gentle fade in/out, soft clip, normalize
let peak = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const fade = Math.min(1, t / .15) * Math.min(1, (DUR - t) / 1.2);
  L[i] = Math.tanh(L[i] * 1.1) * fade; R[i] = Math.tanh(R[i] * 1.1) * fade;
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const gain = .89 / peak;
const buf = Buffer.alloc(44 + N * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(L[i] * gain * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(R[i] * gain * 32767), 46 + i * 4); }
fs.writeFileSync(out, buf);
console.log('wrote', out, 'peak', peak.toFixed(3));
