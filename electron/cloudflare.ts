// Share links on the user's own Cloudflare account. Setup (once): create an R2 bucket + KV namespace, deploy the
// generated Worker with an admin secret, enable its workers.dev URL. Share: multipart upload through the Worker.
import { net } from 'electron';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { getSettings, setSettings } from './settings';
import { getSecret, setSecret } from './secrets';
import { workerScript, SHARE_SCRIPT_NAME, SHARE_BUCKET, SHARE_KV_TITLE, PART_BYTES, shareId } from '../src/core/share';

const API = 'https://api.cloudflare.com/client/v4';

async function cf(method: string, url: string, body?: unknown, extra: Record<string, string> = {}): Promise<any> {
  const token = getSecret('cloudflareToken');
  if (!token) throw new Error('Add your Cloudflare API token in Settings → Share links first.');
  const isForm = body instanceof FormData;
  const res = await net.fetch(API + url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}), ...extra },
    body: body == null ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || j.success === false) {
    const msg = (j.errors ?? []).map((e: any) => `${e.code}: ${e.message}`).join('; ') || `HTTP ${res.status}`;
    const err: any = new Error(`Cloudflare ${method} ${url.replace(/accounts\/[^/]+/, 'accounts/…')} failed — ${msg}`);
    err.status = res.status; err.codes = (j.errors ?? []).map((e: any) => e.code);
    throw err;
  }
  return j.result;
}

export function shareStatus() {
  const c = getSettings().cloudflare;
  return { accountId: c.accountId, baseUrl: c.baseUrl, tokenSet: !!getSecret('cloudflareToken'), deployed: !!c.baseUrl && !!getSecret('cloudflareAdmin'), shares: c.shares ?? [] };
}

/** Create bucket + KV, deploy the Worker, enable workers.dev, verify it answers. Idempotent (safe to re-run). */
export async function setupShare(progress: (label: string, pct: number) => void) {
  const accountId = getSettings().cloudflare.accountId.trim();
  if (!/^[0-9a-f]{32}$/i.test(accountId)) throw new Error('Enter your 32-character Cloudflare account ID (dashboard → Workers & Pages → right sidebar).');
  const A = `/accounts/${accountId}`;
  progress('Checking token', 0.05);
  try { await cf('GET', `${A}/tokens/verify`); } catch { await cf('GET', `/user/tokens/verify`); }
  progress('Creating R2 bucket', 0.2);
  try { await cf('POST', `${A}/r2/buckets`, { name: SHARE_BUCKET }); }
  catch (e: any) { if (!(e.status === 409 || e.codes?.includes(10004) || /already exists/i.test(e.message))) throw new Error(e.message + ' — is R2 enabled on the account (dashboard → R2, one-time sign-up)?'); }
  progress('Creating KV namespace', 0.35);
  const list: any[] = await cf('GET', `${A}/storage/kv/namespaces?per_page=100`);
  let ns = list.find((n) => n.title === SHARE_KV_TITLE);
  if (!ns) ns = await cf('POST', `${A}/storage/kv/namespaces`, { title: SHARE_KV_TITLE });
  progress('Deploying the share Worker', 0.5);
  let admin = getSecret('cloudflareAdmin');
  if (!admin) { admin = crypto.randomBytes(24).toString('base64url'); setSecret('cloudflareAdmin', admin); }
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({
    main_module: 'worker.js', compatibility_date: '2025-01-01',
    bindings: [
      { type: 'r2_bucket', name: 'BUCKET', bucket_name: SHARE_BUCKET },
      { type: 'kv_namespace', name: 'KV', namespace_id: ns.id },
      { type: 'secret_text', name: 'ADMIN', text: admin },
    ],
  })], { type: 'application/json' }), 'metadata.json');
  form.append('worker.js', new Blob([workerScript()], { type: 'application/javascript+module' }), 'worker.js');
  await cf('PUT', `${A}/workers/scripts/${SHARE_SCRIPT_NAME}`, form);
  progress('Enabling workers.dev URL', 0.7);
  await cf('POST', `${A}/workers/scripts/${SHARE_SCRIPT_NAME}/subdomain`, { enabled: true, previews_enabled: false });
  let sub: string | undefined;
  try { sub = (await cf('GET', `${A}/workers/subdomain`))?.subdomain; } catch { /* */ }
  if (!sub) throw new Error('Your account has no workers.dev subdomain yet: open dashboard → Workers & Pages once to pick one, then run setup again.');
  const baseUrl = `https://${SHARE_SCRIPT_NAME}.${sub}.workers.dev`;
  setSettings({ cloudflare: { ...getSettings().cloudflare, baseUrl, deployedAt: new Date().toISOString() } });
  progress('Waiting for the Worker to answer', 0.85);
  for (let i = 0; i < 12; i++) {
    try { const r = await net.fetch(baseUrl + '/api/ping', { headers: { Authorization: `Bearer ${admin}` } }); if (r.ok) { progress('Ready', 1); return shareStatus(); } } catch { /* propagating */ }
    await new Promise((r) => setTimeout(r, 2500));
  }
  throw new Error(`Deployed, but ${baseUrl} did not answer yet. Try "Test" again in a minute.`);
}

export async function pingShare() {
  const { baseUrl } = getSettings().cloudflare; const admin = getSecret('cloudflareAdmin');
  if (!baseUrl || !admin) return { ok: false, error: 'not set up' };
  try { const r = await net.fetch(baseUrl + '/api/ping', { headers: { Authorization: `Bearer ${admin}` } }); return { ok: r.ok, status: r.status }; }
  catch (e: any) { return { ok: false, error: String(e?.message || e) }; }
}

/** Upload a video and return its share URL. Password (optional) is salted + hashed before it leaves the app. */
export async function shareVideo(file: string, title: string, password: string | undefined, progress: (pct: number) => void) {
  const { baseUrl } = getSettings().cloudflare; const admin = getSecret('cloudflareAdmin');
  if (!baseUrl || !admin) throw new Error('Set up share links in Settings first.');
  const size = (await fs.promises.stat(file)).size;
  const id = shareId(() => crypto.randomInt(0, 1 << 30) / (1 << 30));
  const salt = password ? crypto.randomBytes(12).toString('hex') : null;
  const passwordHash = password ? crypto.createHash('sha256').update(salt + password).digest('hex') : null;
  const auth = { Authorization: `Bearer ${admin}` };
  const type = /\.webm$/i.test(file) ? 'video/webm' : /\.gif$/i.test(file) ? 'image/gif' : 'video/mp4';
  const cr = await net.fetch(`${baseUrl}/api/create`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ id, title, size, type, passwordHash, salt }) });
  if (!cr.ok) throw new Error(`Share create failed (${cr.status}): ${(await cr.text()).slice(0, 200)}`);
  const { uploadId } = await cr.json() as any;
  const fh = await fs.promises.open(file, 'r');
  const parts: Array<{ partNumber: number; etag: string }> = [];
  try {
    for (let n = 1, off = 0; off < size; n++, off += PART_BYTES) {
      const len = Math.min(PART_BYTES, size - off);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, off);
      let ok = false, lastErr = '';
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        const r = await net.fetch(`${baseUrl}/api/part?id=${id}&uploadId=${encodeURIComponent(uploadId)}&n=${n}`, { method: 'PUT', headers: auth, body: buf });
        if (r.ok) { parts.push(await r.json() as any); ok = true; } else lastErr = `${r.status} ${(await r.text()).slice(0, 120)}`;
      }
      if (!ok) throw new Error('Upload failed: ' + lastErr);
      progress(Math.min(0.99, (off + len) / size));
    }
  } finally { await fh.close(); }
  const done = await net.fetch(`${baseUrl}/api/complete`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ id, uploadId, parts }) });
  if (!done.ok) throw new Error(`Share complete failed (${done.status})`);
  const url = `${baseUrl}/v/${id}`;
  const c = getSettings().cloudflare;
  setSettings({ cloudflare: { ...c, shares: [{ id, title, url, file: path.basename(file), protected: !!password, createdAt: new Date().toISOString() }, ...(c.shares ?? [])].slice(0, 50) } });
  progress(1);
  return { id, url };
}

export async function shareStats(id: string) {
  const { baseUrl } = getSettings().cloudflare; const admin = getSecret('cloudflareAdmin');
  const r = await net.fetch(`${baseUrl}/api/stats?id=${id}`, { headers: { Authorization: `Bearer ${admin}` } });
  return r.ok ? (await r.json() as any) : { views: null };
}
