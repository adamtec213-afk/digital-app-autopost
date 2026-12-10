// ElevenLabs text-to-speech: one mp3 per line, returns [{file, dur}] or null when no key / failure.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const probe = f => parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

async function tts(text, v, model, key) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${v.voiceId}?output_format=mp3_44100_128`;
  const body = { text, model_id: model, voice_settings: v.settings };
  if (model === 'eleven_v3') body.voice_settings = { stability: v.settings.stability }; // v3 takes 0, 0.5 or 1 only
  const r = await fetch(url, { method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' }, body: JSON.stringify(body) });
  if (!r.ok) { const e = new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 300)}`); e.status = r.status; throw e; }
  return Buffer.from(await r.arrayBuffer());
}

// Voice made by hand in the ElevenLabs site and committed to voice/<date>/:
// v0.mp3 … v6.mp3, one per line of scripts/voice_text.mjs, in order.
export function voiceFromRepo(src, dir, count) {
  const parts = [...Array(count).keys()].map(i => path.join(src, `v${i}.mp3`));
  if (!parts.every(f => fs.existsSync(f))) {
    if (fs.existsSync(src)) console.log(`::warning::${src}: khass ${count} fichiers v0..v${count - 1}.mp3`);
    return null;
  }
  const out = parts.map(file => ({ file, dur: probe(file) }));
  console.log('voice from repo', out.map(o => o.dur.toFixed(2)).join(' '));
  return out;
}

export async function makeVoice(lines, dir, v) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) { console.log('::warning::ELEVENLABS_API_KEY ma kaynach: video bla voice'); return null; }
  fs.mkdirSync(dir, { recursive: true });
  for (const model of v.models) {
    try {
      const out = [];
      for (let i = 0; i < lines.length; i++) {
        const file = path.join(dir, `v${i}.mp3`);
        fs.writeFileSync(file, await tts(lines[i], v, model, key));
        out.push({ file, dur: probe(file) });
      }
      console.log('voice ok', model, out.map(o => o.dur.toFixed(2)).join(' '));
      return out;
    } catch (e) {
      console.log(`::warning::voice ${model}: ${e.message}`);
      if (e.status === 401) break; // bad key: other models won't help
    }
  }
  return null;
}
