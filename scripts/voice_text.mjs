// Prints the day's voice over script (one line per scene) to paste in the ElevenLabs site.
// Usage: node scripts/voice_text.mjs [YYYY-MM-DD]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePlan } from './plan.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'content.json'), 'utf8'));
const date = process.argv[2] || new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Casablanca' });
const plan = makePlan(date, cfg);
console.log(`# ${date} · reel ${plan.reel.product} · voice ${cfg.voice.voiceName}`);
console.log(plan.reel.voice.join('\n\n'));
