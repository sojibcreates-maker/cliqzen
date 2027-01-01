import { describe, expect, it } from 'vitest';
import { compareVersions, evaluateRelease, isNewer, parseVersion, pickInstaller, type GithubRelease } from '../update';

const release = (over: Partial<GithubRelease> = {}): GithubRelease => ({
  tag_name: 'v1.5.0',
  name: 'Cliqzen 1.5.0',
  body: 'In-built updater.',
  html_url: 'https://github.com/sojibcreates-maker/cliqzen/releases/tag/v1.5.0',
  published_at: '2027-01-01T08:00:00Z',
  assets: [
    {
      name: 'Cliqzen-Setup-1.5.0.exe',
      browser_download_url: 'https://github.com/sojibcreates-maker/cliqzen/releases/download/v1.5.0/Cliqzen-Setup-1.5.0.exe',
      size: 182_000_000,
      digest: 'sha256:' + 'a'.repeat(64),
    },
    {
      name: 'Cliqzen-1.5.0-win-x64.zip',
      browser_download_url: 'https://github.com/sojibcreates-maker/cliqzen/releases/download/v1.5.0/Cliqzen-1.5.0-win-x64.zip',
      size: 237_000_000,
    },
  ],
  ...over,
});

describe('v1.5 updater version compare', () => {
  it('parses v-prefixed and plain versions', () => {
    expect(parseVersion('v1.4.0')?.parts).toEqual([1, 4, 0]);
    expect(parseVersion('1.5')?.parts).toEqual([1, 5, 0]);
    expect(parseVersion('latest')).toBeNull();
  });
  it('orders versions numerically, not lexically', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBe(1);
    expect(compareVersions('1.4.0', '1.4.0')).toBe(0);
    expect(isNewer('1.5.0', '1.4.0')).toBe(true);
    expect(isNewer('1.4.0', '1.5.0')).toBe(false);
  });
  it('a final release beats its prerelease', () => {
    expect(compareVersions('1.5.0', '1.5.0-beta.1')).toBe(1);
    expect(compareVersions('1.5.0-beta.1', '1.5.0')).toBe(-1);
  });
});

describe('v1.5 updater release evaluation', () => {
  it('flags an update and picks the Setup asset with its digest', () => {
    const info = evaluateRelease('1.4.0', release());
    expect(info.updateAvailable).toBe(true);
    expect(info.latest).toBe('1.5.0');
    expect(info.installer?.name).toBe('Cliqzen-Setup-1.5.0.exe');
    expect(info.installer?.sha256).toBe('a'.repeat(64));
  });
  it('no update when already latest or ahead', () => {
    expect(evaluateRelease('1.5.0', release()).updateAvailable).toBe(false);
    expect(evaluateRelease('1.6.0', release()).updateAvailable).toBe(false);
  });
  it('rejects drafts and version-less tags', () => {
    expect(() => evaluateRelease('1.4.0', release({ draft: true }))).toThrow();
    expect(() => evaluateRelease('1.4.0', release({ tag_name: 'nightly' }))).toThrow();
  });
  it('refuses installer assets from anywhere but this repo on github.com', () => {
    const evil = release({
      assets: [{
        name: 'Cliqzen-Setup-1.5.0.exe',
        browser_download_url: 'https://example.com/sojibcreates-maker/cliqzen/releases/download/v1.5.0/Cliqzen-Setup-1.5.0.exe',
        size: 1,
      }],
    });
    expect(pickInstaller(evil, '1.5.0')).toBeNull();
    const otherRepo = release({
      assets: [{
        name: 'Cliqzen-Setup-1.5.0.exe',
        browser_download_url: 'https://github.com/someone-else/cliqzen/releases/download/v1.5.0/Cliqzen-Setup-1.5.0.exe',
        size: 1,
      }],
    });
    expect(pickInstaller(otherRepo, '1.5.0')).toBeNull();
  });
  it('missing installer asset is reported, not invented', () => {
    const info = evaluateRelease('1.4.0', release({ assets: [] }));
    expect(info.updateAvailable).toBe(true);
    expect(info.installer).toBeNull();
  });
});
