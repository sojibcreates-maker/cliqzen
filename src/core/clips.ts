// v1.6 multi-clip import (pure): append an external video as segment(s) after the main clip.
import type { EditState, ImportedClip, Segment } from './types';
import { newId } from './zoom';

/** Append an imported clip (whole file, speed 1) at the end of the timeline. */
export function appendClip(edit: EditState, clip: Omit<ImportedClip, 'id'> & { id?: string }): EditState {
  const c: ImportedClip = { ...clip, id: clip.id ?? newId('clip'), durationMs: Math.max(0, Math.round(clip.durationMs)) };
  if (c.durationMs < 50) return edit;
  const seg: Segment = { id: newId('seg'), srcStart: 0, srcEnd: c.durationMs, speed: 1, clip: c.id };
  return { ...edit, clips: [...(edit.clips ?? []), c], segments: [...edit.segments, seg] };
}

/** Remove an imported clip and every segment that plays it. Main segments are untouched. */
export function removeClip(edit: EditState, clipId: string): EditState {
  const segments = edit.segments.filter((s) => s.clip !== clipId);
  if (!segments.some((s) => !s.freeze)) return edit; // never leave an empty timeline
  return { ...edit, clips: (edit.clips ?? []).filter((c) => c.id !== clipId), segments };
}

export const clipById = (edit: EditState, id?: string) => (id ? (edit.clips ?? []).find((c) => c.id === id) : undefined);

/** Edit state as rendered for an imported-clip frame: main-recording overlays (zoom, cursor,
 *  captions, annotations, webcam…) are source-time based and must not leak onto other footage. */
export function editForClipFrame(edit: EditState, clipId?: string): EditState {
  if (!clipId) return edit;
  return {
    ...edit, zooms: [], annotations: [], captions: [], spotlights: [], cursorRanges: [],
    camLayouts: [], fx: [], redactions: [],
    cursor: { ...edit.cursor, show: false },
    webcam: { ...edit.webcam, show: false },
  };
}
