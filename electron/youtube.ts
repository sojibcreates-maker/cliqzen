// YouTube upload with Google's OAuth "installed app" loopback flow (PKCE). The user supplies her own
// OAuth client (Desktop app) from Google Cloud Console; nothing is hardcoded.
import { net, shell } from 'electron';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { getSettings } from './settings';
import { getSecret, setSecret } from './secrets';

const SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function youtubeStatus() {
  return { clientId: !!getSettings().youtube.clientId, connected: !!getSecret('youtubeRefresh') };
}

export async function youtubeConnect(): Promise<boolean> {
  const clientId = getSettings().youtube.clientId;
  if (!clientId) throw new Error('Add your Google OAuth client ID in Settings first.');
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  const { code, redirect } = await new Promise<{ code: string; redirect: string }>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (u.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
      const ok = u.searchParams.get('state') === state && u.searchParams.get('code');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<html><body style="font-family:sans-serif;background:#14152b;color:#fff;display:grid;place-items:center;height:100vh"><h2>${ok ? 'Cliqzen is connected to YouTube. You can close this tab.' : 'Sign-in failed.'}</h2></body></html>`);
      server.close();
      if (ok) resolve({ code: u.searchParams.get('code')!, redirect: (server as any)._redirect });
      else reject(new Error(u.searchParams.get('error') || 'OAuth failed'));
    });
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as any).port;
      const redirectUri = `http://127.0.0.1:${port}/callback`;
      (server as any)._redirect = redirectUri;
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPE, code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent' }).toString();
      shell.openExternal(url.toString());
    });
    setTimeout(() => { server.close(); reject(new Error('Timed out waiting for Google sign-in')); }, 5 * 60 * 1000);
  });
  const params: Record<string, string> = { code, client_id: clientId, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier };
  const secret = getSecret('googleClientSecret');
  if (secret) params.client_secret = secret;
  const res = await net.fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
  const json: any = await res.json();
  if (!res.ok || !json.refresh_token) throw new Error(json.error_description || json.error || 'Token exchange failed');
  setSecret('youtubeRefresh', json.refresh_token);
  return true;
}

async function accessToken() {
  const refresh = getSecret('youtubeRefresh');
  if (!refresh) throw new Error('Connect YouTube in Settings first.');
  const params: Record<string, string> = { client_id: getSettings().youtube.clientId, refresh_token: refresh, grant_type: 'refresh_token' };
  const secret = getSecret('googleClientSecret');
  if (secret) params.client_secret = secret;
  const res = await net.fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
  const json: any = await res.json();
  if (!res.ok) throw new Error(json.error_description || json.error || 'Could not refresh Google token');
  return json.access_token as string;
}

export interface UploadMeta { title: string; description: string; tags: string[]; privacy: 'private' | 'unlisted' | 'public'; madeForKids: boolean }

/** Resumable upload with progress. Returns the video id. */
export async function youtubeUpload(filePath: string, meta: UploadMeta, onProgress: (pct: number) => void): Promise<string> {
  const token = await accessToken();
  const size = (await fs.promises.stat(filePath)).size;
  const mime = filePath.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4';
  const init = await net.fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': mime },
    body: JSON.stringify({
      snippet: { title: meta.title.slice(0, 100), description: meta.description.slice(0, 5000), tags: meta.tags.slice(0, 30), categoryId: '28' },
      status: { privacyStatus: meta.privacy, selfDeclaredMadeForKids: meta.madeForKids },
    }),
  });
  if (!init.ok) throw new Error(`YouTube upload init failed (${init.status}): ${(await init.text()).slice(0, 300)}`);
  const location = init.headers.get('location');
  if (!location) throw new Error('YouTube did not return an upload URL');
  const CHUNK = 8 * 1024 * 1024;
  const fd = await fs.promises.open(filePath, 'r');
  try {
    let offset = 0;
    for (;;) {
      const len = Math.min(CHUNK, size - offset);
      const buf = Buffer.alloc(len);
      await fd.read(buf, 0, len, offset);
      const res = await net.fetch(location, { method: 'PUT', headers: { 'Content-Length': String(len), 'Content-Range': `bytes ${offset}-${offset + len - 1}/${size}` }, body: buf });
      if (res.status === 308) { const r = res.headers.get('range'); offset = r ? Number(r.split('-')[1]) + 1 : offset + len; onProgress(offset / size); continue; }
      if (res.ok) { const j: any = await res.json(); onProgress(1); return j.id; }
      throw new Error(`YouTube upload failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    }
  } finally { await fd.close(); }
}
