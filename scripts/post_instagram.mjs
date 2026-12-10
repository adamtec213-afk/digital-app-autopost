// Publishes out/post.jpg (via its public IMAGE_URL) and out/reel.mp4 (resumable upload) to Instagram.
// Env: IG_TOKEN (secret, Page token), IMAGE_URL (public https URL of post.jpg). Flags: --only image|reel, --dry-run
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'out');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'content.json'), 'utf8'));
const meta = JSON.parse(fs.readFileSync(path.join(OUT, 'meta.json'), 'utf8'));
let TOKEN = process.env.IG_TOKEN;
const DRY = process.argv.includes('--dry-run');
const ONLY = (() => { const i = process.argv.indexOf('--only'); return i > 0 ? process.argv[i + 1] : null; })();
const G = `https://graph.facebook.com/${cfg.graphVersion}`;
const IG = cfg.igUserId;
const sleep = ms => new Promise(r => setTimeout(r, ms));

if (!TOKEN && !DRY) { console.error('IG_TOKEN missing'); process.exit(1); }

async function api(method, url, params = {}) {
  const body = new URLSearchParams({ ...params, access_token: TOKEN });
  const r = method === 'GET' ? await fetch(`${url}?${body}`) : await fetch(url, { method, body });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`${method} ${url.replace(G, '')}: ${JSON.stringify(j.error || j)}`);
  return j;
}
async function waitReady(id, label) {
  for (let i = 0; i < 60; i++) {
    const { status_code, status } = await api('GET', `${G}/${id}`, { fields: 'status_code,status' });
    if (status_code === 'FINISHED') return;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error(`${label} container ${status_code}: ${status}`);
    await sleep(10000);
  }
  throw new Error(`${label} container not ready after 10 min`);
}
async function publish(creationId) {
  const { id } = await api('POST', `${G}/${IG}/media_publish`, { creation_id: creationId });
  const { permalink } = await api('GET', `${G}/${id}`, { fields: 'permalink' });
  return permalink;
}

// Instagram needs a public image_url: upload the JPEG to the Facebook Page as a hidden, temporary
// (unpublished) photo and use its CDN URL. Needs a Page token with pages_manage_posts.
async function hostOnPage(file) {
  const fd = new FormData();
  fd.append('source', new Blob([fs.readFileSync(file)], { type: 'image/jpeg' }), 'post.jpg');
  fd.append('published', 'false');
  fd.append('temporary', 'true');
  fd.append('access_token', TOKEN);
  const r = await fetch(`${G}/${cfg.pageId}/photos`, { method: 'POST', body: fd });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error('page photo upload: ' + JSON.stringify(j.error || j));
  const { images } = await api('GET', `${G}/${j.id}`, { fields: 'images' });
  return images.sort((a, b) => b.width - a.width)[0].source;
}

async function postImage() {
  if (DRY) return console.log('[dry] image', path.join(OUT, 'post.jpg'));
  const url = process.env.IMAGE_URL || await hostOnPage(path.join(OUT, 'post.jpg'));
  const { id } = await api('POST', `${G}/${IG}/media`, { image_url: url, caption: meta.image.caption });
  await waitReady(id, 'image');
  console.log('image published:', await publish(id));
}

async function postReel() {
  const file = path.join(OUT, 'reel.mp4');
  const size = fs.statSync(file).size;
  if (DRY) return console.log('[dry] reel', size, 'bytes');
  const { id, uri } = await api('POST', `${G}/${IG}/media`, { media_type: 'REELS', upload_type: 'resumable', share_to_feed: 'true', caption: meta.reel.caption });
  const up = await fetch(uri || `https://rupload.facebook.com/ig-api-upload/${cfg.graphVersion}/${id}`, {
    method: 'POST', headers: { Authorization: `OAuth ${TOKEN}`, offset: '0', file_size: String(size) }, body: fs.readFileSync(file)
  });
  const uj = await up.json().catch(() => ({}));
  if (!up.ok || uj.success === false) throw new Error('reel upload failed: ' + JSON.stringify(uj));
  await waitReady(id, 'reel');
  console.log('reel published:', await publish(id));
}

// IG_TOKEN may be a (long-lived) User token or a Page token. If it is a User token,
// swap it for the Page token of cfg.pageId (needed for the hidden photo upload).
async function resolvePageToken() {
  const r = await fetch(`${G}/me/accounts?${new URLSearchParams({ fields: 'id,access_token', limit: '100', access_token: TOKEN })}`);
  const j = await r.json();
  if (j.error) {
    if (j.error.code === 190) throw new Error('IG_TOKEN expired or invalid: generate a new one (see README).');
    return; // already a Page token (me/accounts is not available for Pages)
  }
  const page = (j.data || []).find(p => p.id === cfg.pageId);
  if (page) TOKEN = page.access_token;
}

if (!DRY) {
  try { await resolvePageToken(); } catch (e) { console.error(e.message); process.exit(1); }
}

// --check: verify the token can reach the Page and the Instagram account, publish nothing.
if (process.argv.includes('--check')) {
  try {
    const { username } = await api('GET', `${G}/${IG}`, { fields: 'username' });
    const { name } = await api('GET', `${G}/${cfg.pageId}`, { fields: 'name' });
    console.log(`token OK: page "${name}", instagram @${username}`);
    process.exit(0);
  } catch (e) { console.error('token check FAILED:', e.message); process.exit(1); }
}

let failed = 0;
for (const [name, fn] of [['image', postImage], ['reel', postReel]]) {
  if (ONLY && ONLY !== name) continue;
  try { await fn(); } catch (e) { failed++; console.error(`${name} FAILED:`, e.message); }
}
process.exit(failed ? 1 : 0);
