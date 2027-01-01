/**
 * In-built update check (v1.5): pure logic for reading the latest GitHub
 * Release of sojibcreates-maker/cliqzen and deciding whether it is newer
 * than the running version. Network + download + install live in
 * electron/update.ts; everything here is unit-tested.
 */

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
  /** GitHub provides "sha256:<hex>" for recently uploaded assets. */
  digest?: string | null;
}

export interface GithubRelease {
  tag_name: string;
  name?: string;
  body?: string;
  html_url: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: ReleaseAsset[];
}

export interface UpdateInfo {
  /** Running version, e.g. "1.4.0". */
  current: string;
  /** Latest release version without the leading v, e.g. "1.5.0". */
  latest: string;
  updateAvailable: boolean;
  releaseUrl: string;
  releaseName: string;
  notes: string;
  publishedAt: string | null;
  /** Windows installer asset of the latest release, if present. */
  installer: { name: string; url: string; size: number; sha256: string | null } | null;
}

/** Parse "v1.4.0" / "1.4" / "1.4.0-beta.1" into comparable parts. Null if not a version. */
export function parseVersion(raw: string): { parts: number[]; pre: string } | null {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(String(raw || '').trim());
  if (!m) return null;
  return { parts: [Number(m[1]), Number(m[2]), Number(m[3] || 0)], pre: m[4] || '' };
}

/** -1 / 0 / 1. A release without a prerelease suffix beats the same version with one. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa.parts[i] !== pb.parts[i]) return pa.parts[i] < pb.parts[i] ? -1 : 1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

export const isNewer = (latest: string, current: string) => compareVersions(latest, current) > 0;

/** The installer asset for a version: exactly Cliqzen-Setup-<version>.exe on github.com. */
export function pickInstaller(release: GithubRelease, version: string): UpdateInfo['installer'] {
  const want = `Cliqzen-Setup-${version}.exe`;
  const asset = (release.assets || []).find((a) => a.name === want);
  if (!asset) return null;
  let url: URL;
  try { url = new URL(asset.browser_download_url); } catch { return null; }
  if (url.protocol !== 'https:' || url.hostname !== 'github.com') return null;
  if (!url.pathname.startsWith('/sojibcreates-maker/cliqzen/releases/download/')) return null;
  const digest = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest || '');
  return { name: asset.name, url: asset.browser_download_url, size: asset.size || 0, sha256: digest ? digest[1].toLowerCase() : null };
}

/** Turn a GitHub "latest release" payload into what the UI shows. Throws on a malformed payload. */
export function evaluateRelease(current: string, release: GithubRelease): UpdateInfo {
  const parsed = parseVersion(release?.tag_name || '');
  if (!parsed) throw new Error('Latest release has no version tag.');
  if (release.draft) throw new Error('Latest release is a draft.');
  const latest = parsed.parts.join('.') + (parsed.pre ? `-${parsed.pre}` : '');
  return {
    current,
    latest,
    updateAvailable: isNewer(latest, current),
    releaseUrl: release.html_url || 'https://github.com/sojibcreates-maker/cliqzen/releases',
    releaseName: release.name || `Cliqzen ${latest}`,
    notes: (release.body || '').slice(0, 4000),
    publishedAt: release.published_at || null,
    installer: pickInstaller(release, latest),
  };
}
