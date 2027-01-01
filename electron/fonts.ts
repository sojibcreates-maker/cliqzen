// Google Fonts: search the public catalogue, download a family once (TTF/WOFF2) into userData/fonts, use offline after.
import { app, net } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const dir = () => path.join(app.getPath('userData'), 'fonts');
const catalogFile = () => path.join(dir(), 'catalog.json');
export interface FontInfo { family: string; category: string; subsets: string[]; popularity: number }
export interface InstalledFont { family: string; files: Array<{ weight: number; path: string }> }

/** Catalogue (cached for 7 days; works offline from the cache). */
export async function fontCatalog(): Promise<FontInfo[]> {
  fs.mkdirSync(dir(), { recursive: true });
  try {
    const st = fs.statSync(catalogFile());
    if (Date.now() - st.mtimeMs < 7 * 86400000) return JSON.parse(fs.readFileSync(catalogFile(), 'utf8'));
  } catch { /* no cache */ }
  try {
    const res = await net.fetch('https://fonts.google.com/metadata/fonts');
    let txt = await res.text();
    txt = txt.replace(/^\)\]\}'\s*/, '');
    const j = JSON.parse(txt);
    const list: FontInfo[] = (j.familyMetadataList ?? []).map((f: any) => ({ family: f.family, category: f.category, subsets: f.subsets ?? [], popularity: f.popularity ?? 9999 }));
    list.sort((a, b) => a.popularity - b.popularity);
    fs.writeFileSync(catalogFile(), JSON.stringify(list));
    return list;
  } catch (e) {
    if (fs.existsSync(catalogFile())) return JSON.parse(fs.readFileSync(catalogFile(), 'utf8'));
    throw new Error('Could not reach Google Fonts (offline?). Downloaded fonts still work.');
  }
}
export async function searchFonts(q: string, subset?: string): Promise<FontInfo[]> {
  const all = await fontCatalog();
  const s = q.trim().toLowerCase();
  return all.filter((f) => (!s || f.family.toLowerCase().includes(s)) && (!subset || f.subsets.includes(subset))).slice(0, 40);
}

/** Download regular + bold of a family. The css2 API answers with TTF URLs for a plain user agent. */
export async function downloadFont(family: string): Promise<InstalledFont> {
  fs.mkdirSync(dir(), { recursive: true });
  const fam = encodeURIComponent(family).replace(/%20/g, '+');
  const get = (q: string) => net.fetch(`https://fonts.googleapis.com/css2?family=${q}&display=swap`, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 6.1)' } });
  let res = await get(`${fam}:wght@400;700`);
  if (!res.ok) res = await get(fam); // single-weight families
  if (!res.ok) throw new Error(`Google Fonts has no family "${family}".`);
  const css = await res.text();
  const blocks = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => m[1]);
  const files: InstalledFont['files'] = [];
  const seen = new Set<string>();
  for (const b of blocks) {
    const w = +(/font-weight:\s*(\d+)/.exec(b)?.[1] ?? 400);
    const url = /url\(([^)]+)\)/.exec(b)?.[1]?.replace(/['"]/g, '');
    if (!url) continue;
    const ext = /\.(woff2|ttf|otf|woff)(\?|$)/.exec(url)?.[1] ?? 'ttf';
    const name = `${family.replace(/[^A-Za-z0-9]+/g, '_')}-${w}-${files.filter((f) => f.weight === w).length}.${ext}`;
    if (seen.has(url)) continue; seen.add(url);
    const buf = Buffer.from(await (await net.fetch(url)).arrayBuffer());
    const p = path.join(dir(), name);
    fs.writeFileSync(p, buf);
    files.push({ weight: w, path: p });
  }
  if (!files.length) throw new Error(`No font files found for "${family}".`);
  const meta = installedFonts().filter((f) => f.family !== family);
  meta.push({ family, files });
  fs.writeFileSync(path.join(dir(), 'installed.json'), JSON.stringify(meta, null, 1));
  return { family, files };
}
export function installedFonts(): InstalledFont[] {
  try { return (JSON.parse(fs.readFileSync(path.join(dir(), 'installed.json'), 'utf8')) as InstalledFont[]).filter((f) => f.files.every((x) => fs.existsSync(x.path))); } catch { return []; }
}
