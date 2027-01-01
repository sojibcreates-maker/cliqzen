// Video -> step-by-step guide (pure): steps from clicks, chapters and captions; HTML / Markdown builders.
import type { Caption, Chapter, ClickEvent, Segment } from './types';
import { srcToOut } from './timeline';

export interface GuideStep { n: number; t: number; out: number; x?: number; y?: number; title: string; body: string; section?: string; image?: string }

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Steps: one per click that survived the edit (clicks within mergeMs merge), titled from the narration around
 * the click. Without clicks, chapters (or else caption sentences) become the steps.
 */
export function buildGuideSteps(o: { clicks: ClickEvent[]; captions?: Caption[]; chapters?: Chapter[]; segments: Segment[]; mergeMs?: number; maxSteps?: number }): GuideStep[] {
  const merge = o.mergeMs ?? 900;
  const caps = [...(o.captions ?? [])].sort((a, b) => a.start - b.start);
  const chs = [...(o.chapters ?? [])].sort((a, b) => a.at - b.at);
  const sayAt = (t: number) => {
    const c = caps.find((x) => t >= x.start - 300 && t <= x.end + 300) ?? caps.find((x) => x.start >= t && x.start - t < 2500) ?? [...caps].reverse().find((x) => x.end <= t && t - x.end < 2500);
    return c ? clean(c.text) : '';
  };
  const sectionAt = (t: number) => [...chs].reverse().find((c) => c.at <= t)?.title;
  const kept = o.clicks.filter((c) => c.button !== 'right' && srcToOut(o.segments, c.t) != null).sort((a, b) => a.t - b.t);
  const pts: ClickEvent[] = [];
  for (const c of kept) { const l = pts[pts.length - 1]; if (l && c.t - l.t < merge && Math.hypot(c.x - l.x, c.y - l.y) < 0.08) continue; pts.push(c); }
  let steps: GuideStep[];
  if (pts.length) {
    steps = pts.map((c, i) => {
      const said = sayAt(c.t);
      return { n: i + 1, t: c.t, out: srcToOut(o.segments, c.t)!, x: c.x, y: c.y, title: said ? cap1(said.length > 80 ? said.slice(0, 77) + '…' : said) : `Click the highlighted area`, body: said, section: sectionAt(c.t) };
    });
  } else if (chs.length) {
    steps = chs.filter((c) => srcToOut(o.segments, c.at) != null).map((c, i) => ({ n: i + 1, t: c.at + 400, out: srcToOut(o.segments, c.at)!, title: c.title, body: sayAt(c.at + 400), section: c.title }));
  } else {
    steps = caps.filter((c) => srcToOut(o.segments, c.start) != null).map((c, i) => ({ n: i + 1, t: (c.start + c.end) / 2, out: srcToOut(o.segments, c.start)!, title: cap1(clean(c.text)), body: '' }));
  }
  return steps.slice(0, o.maxSteps ?? 60).map((s, i) => ({ ...s, n: i + 1 }));
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Self-contained HTML guide (images as data URLs or relative paths). Print-friendly for PDF. */
export function guideHtml(title: string, steps: GuideStep[], opts: { lang?: string; intro?: string } = {}) {
  let lastSection = '';
  const items = steps.map((s) => {
    const sec = s.section && s.section !== lastSection ? `<h2 class="sec">${esc(s.section)}</h2>` : '';
    if (s.section) lastSection = s.section;
    return `${sec}<section class="step"><div class="num">${s.n}</div><div class="body"><h3>${esc(s.title)}</h3>${s.body && s.body !== s.title ? `<p>${esc(s.body)}</p>` : ''}${s.image ? `<img src="${s.image}" alt="Step ${s.n}">` : ''}</div></section>`;
  }).join('\n');
  return `<!doctype html><html lang="${opts.lang ?? 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
:root{--ink:#1c1a3d;--mut:#6b6580;--line:#ece4d6;--ind:#5b4bd6;--acc:#ff9a2e;--bg:#faf6ef}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 Inter,"Noto Sans Bengali","Segoe UI","Nirmala UI",system-ui,sans-serif}
main{max-width:880px;margin:0 auto;padding:40px 28px 60px}header{border-bottom:1px solid var(--line);margin-bottom:24px;padding-bottom:18px}
h1{font-size:30px;letter-spacing:-.02em;margin:0 0 6px}header p{color:var(--mut);margin:0}.sec{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:var(--ind);margin:30px 0 10px}
.step{display:flex;gap:16px;background:#fff;border:1px solid var(--line);border-radius:18px;padding:18px;margin:0 0 16px;break-inside:avoid;page-break-inside:avoid}
.num{flex:none;width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,#ffd24d,#ff9a2e);color:#3a2000;font-weight:800;display:grid;place-items:center}
.body{flex:1;min-width:0}h3{margin:4px 0 6px;font-size:17px}p{margin:0 0 10px;color:#3d3956}img{width:100%;border-radius:12px;border:1px solid var(--line);display:block}
footer{color:var(--mut);font-size:12px;margin-top:30px;text-align:center}@media print{body{background:#fff}main{padding:0}.step{border-color:#ddd}}
</style></head><body><main><header><h1>${esc(title)}</h1><p>${esc(opts.intro ?? `${steps.length} steps`)}</p></header>
${items}
<footer>Made with Cliqzen</footer></main></body></html>`;
}

/** Markdown guide; image(n) returns the relative image path for step n. */
export function guideMarkdown(title: string, steps: GuideStep[], image: (s: GuideStep) => string | null) {
  const out = [`# ${title}`, ''];
  let lastSection = '';
  for (const s of steps) {
    if (s.section && s.section !== lastSection) { out.push(`## ${s.section}`, ''); lastSection = s.section; }
    out.push(`### ${s.n}. ${s.title}`, '');
    if (s.body && s.body !== s.title) out.push(s.body, '');
    const img = image(s); if (img) out.push(`![Step ${s.n}](${img})`, '');
  }
  return out.join('\n');
}

/** Prompt for the optional AI rewrite of step titles/bodies (keeps the count and language). */
export function guideRewritePrompt(title: string, steps: GuideStep[]) {
  return {
    messages: [
      { role: 'system', content: 'You turn narration of a screen recording into a clear how-to guide. Reply with JSON {"title": string, "steps":[{"title": string, "body": string}]} with exactly the same number of steps, in order. Titles are short imperative instructions ("Open Settings"). Keep the language of the input (Bangla stays Bangla).' },
      { role: 'user', content: JSON.stringify({ title, steps: steps.map((s) => ({ title: s.title, narration: s.body, section: s.section })) }) },
    ],
    temperature: 0.3,
  };
}
export function applyRewrite(steps: GuideStep[], content: string): { title?: string; steps: GuideStep[] } {
  const m = content.match(/\{[\s\S]*\}/); if (!m) return { steps };
  try {
    const j = JSON.parse(m[0]);
    if (!Array.isArray(j.steps) || j.steps.length !== steps.length) return { steps };
    return { title: j.title, steps: steps.map((s, i) => ({ ...s, title: String(j.steps[i].title || s.title), body: String(j.steps[i].body ?? s.body) })) };
  } catch { return { steps }; }
}
