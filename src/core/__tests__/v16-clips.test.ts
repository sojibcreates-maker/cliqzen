import { describe, it, expect } from 'vitest';
import { appendClip, removeClip, editForClipFrame } from '../clips';
import { defaultEdit } from '../defaults';
import { outputDuration, outToSrc, srcToOut, removeSrcRanges } from '../timeline';
import { resolveProgram, programDuration } from '../program';

const base = () => defaultEdit(10000, null);
const ext = { path: 'D:/v/intro.mp4', name: 'intro.mp4', durationMs: 4000, width: 1280, height: 720 };

describe('multi-clip import', () => {
  it('appends a segment after the main clip and extends duration', () => {
    const e = appendClip(base(), ext);
    expect(e.clips).toHaveLength(1);
    expect(e.segments).toHaveLength(2);
    expect(e.segments[1].clip).toBe(e.clips![0].id);
    expect(outputDuration(e.segments)).toBe(14000);
    expect(programDuration(e)).toBe(14000);
  });
  it('resolves program positions into the imported clip', () => {
    const e = appendClip(base(), ext);
    const p = resolveProgram(e, 11000);
    expect(p.part).toBe('main');
    if (p.part === 'main') { expect(p.clip).toBe(e.clips![0].id); expect(p.src).toBe(1000); }
    const q = resolveProgram(e, 5000);
    if (q.part === 'main') { expect(q.clip).toBeUndefined(); expect(q.src).toBe(5000); }
  });
  it('srcToOut is clip-aware (same src time, different output)', () => {
    const e = appendClip(base(), ext);
    expect(srcToOut(e.segments, 1000)).toBe(1000);
    expect(srcToOut(e.segments, 1000, e.clips![0].id)).toBe(11000);
    expect(outToSrc(e.segments, 11000).clip).toBe(e.clips![0].id);
  });
  it('main-source range removal does not cut imported segments', () => {
    const e = appendClip(base(), ext);
    const segs = removeSrcRanges(e.segments, [{ start: 0, end: 4000 }]);
    expect(segs.some((s) => s.clip)).toBe(true);
    expect(outputDuration(segs)).toBe(6000 + 4000);
  });
  it('removeClip drops its segments only', () => {
    const e = removeClip(appendClip(base(), ext), appendClip(base(), ext).clips![0].id);
    // ids differ between the two appends above, so remove by the real id:
    const e2 = appendClip(base(), ext);
    const e3 = removeClip(e2, e2.clips![0].id);
    expect(e3.clips).toHaveLength(0);
    expect(outputDuration(e3.segments)).toBe(10000);
    void e;
  });
  it('rejects a zero-length clip and strips main overlays for clip frames', () => {
    expect(appendClip(base(), { ...ext, durationMs: 0 }).clips ?? []).toHaveLength(0);
    const e = appendClip(base(), ext);
    const f = editForClipFrame({ ...e, zooms: [{ id: 'z', start: 0, end: 1000, depth: 2, focus: { x: .5, y: .5 }, followCursor: false }] }, e.clips![0].id);
    expect(f.zooms).toHaveLength(0);
    expect(f.cursor.show).toBe(false);
    expect(editForClipFrame(e, undefined)).toBe(e);
  });
});
