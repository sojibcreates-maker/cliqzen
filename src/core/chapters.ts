import type { Chapter } from './types';

const ts = (ms: number) => {
  const t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${String(m).padStart(2, '0')}`) + `:${String(s).padStart(2, '0')}`;
};

/** YouTube-style chapter list. YouTube needs the first at 00:00 and >= 3 chapters of >= 10 s. */
export function chaptersText(chapters: Array<{ at: number; title: string }>) {
  const list = [...chapters].sort((a, b) => a.at - b.at);
  if (!list.length) return '';
  if (list[0].at > 0) list.unshift({ at: 0, title: 'Intro' });
  return list.map((c) => `${ts(c.at)} ${c.title}`).join('\n');
}

export function chaptersValidForYouTube(chapters: Array<{ at: number }>, totalMs: number) {
  const list = [...chapters].sort((a, b) => a.at - b.at);
  if (list.length < 3 || list[0].at !== 0) return false;
  for (let i = 0; i < list.length; i++) {
    const end = i + 1 < list.length ? list[i + 1].at : totalMs;
    if (end - list[i].at < 10000) return false;
  }
  return true;
}

export function descriptionTemplate(title: string, chapters: Chapter[] | Array<{ at: number; title: string }>, summary = '') {
  return [title, '', summary || 'In this video:', '', chaptersText(chapters), '', 'Made with Cliqzen'].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
export { ts as chapterTimestamp };
