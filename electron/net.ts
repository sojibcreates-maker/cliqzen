import { net } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/** Download a URL to a file with progress callbacks (follows redirects). */
export async function download(url: string, dest: string, onProgress?: (done: number, total: number) => void) {
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  const res = await net.fetch(url, { redirect: 'follow' } as any);
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) ${url}`);
  const total = Number(res.headers.get('content-length') || 0);
  const tmp = dest + '.part';
  const out = fs.createWriteStream(tmp);
  const reader = res.body.getReader();
  let done = 0, last = 0;
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    done += value.byteLength;
    if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
    if (onProgress && Date.now() - last > 200) { last = Date.now(); onProgress(done, total); }
  }
  await new Promise<void>((r, j) => out.end((e: any) => (e ? j(e) : r())));
  await fs.promises.rename(tmp, dest);
  onProgress?.(done, total || done);
  return dest;
}
