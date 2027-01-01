import type { EditState, Telemetry } from './types';
import { initialSegments } from './timeline';
import { autoZoom, typingZooms, mergeRegions, ZOOM_PRESETS, type ZoomPreset } from './zoom';
import { sampleAt } from './cursor';
import { normalizeMistakes } from './mistakes';

export function autoZoomsFor(durationMs: number, tel: Telemetry | null | undefined, preset: ZoomPreset = 'normal', typing = true) {
  if (!tel || !tel.cursorMapped) return [];
  const p = ZOOM_PRESETS[preset];
  const markerClicks = tel.markers.map((t) => { const s = sampleAt(tel.samples, t) ?? { x: 0.5, y: 0.5 }; return { t, x: s.x, y: s.y, button: 'left' as const }; });
  const clickZ = autoZoom([...tel.clicks, ...markerClicks], { durationMs, minDepth: p.minDepth, maxDepth: p.maxDepth });
  const typeZ = typing && tel.keys?.length ? typingZooms(tel.keys, tel.clicks, (t) => sampleAt(tel.samples, t), { depth: p.depth * 0.9, durationMs }) : [];
  // typing zooms only fill the gaps between click zooms (never stretch a click zoom)
  const out = [...clickZ];
  for (const z of typeZ) {
    let { start, end } = z;
    for (const c of clickZ) {
      if (c.end + 300 > start && c.start < start) start = c.end + 300;
      if (c.start - 300 < end && c.start >= z.start) end = Math.min(end, c.start - 300);
    }
    if (end - start >= 800) out.push({ ...z, start, end });
  }
  return mergeRegions(out.sort((a, b) => a.start - b.start), 0);
}

export function defaultEdit(durationMs: number, tel?: Telemetry | null): EditState {
  return {
    segments: initialSegments(durationMs),
    zooms: autoZoomsFor(durationMs, tel),
    annotations: [],
    look: {
      background: { type: 'gradient', gradientId: 'mango-indigo', color: '#1e1b4b' },
      padding: 0.07, radius: 18, shadow: 0.6, aspect: '16:9',
    },
    cursor: {
      // only draw our cursor if the OS cursor was hidden from the capture
      show: !!tel && tel.cursorMapped && tel.cursorHidden,
      style: 'arrow', size: 1.6, smoothing: 0.55,
      clickEffect: 'ripple', clickColor: '#ffb020', clickSize: 1, motionBlur: 0.25,
    },
    webcam: { show: true, shape: 'circle', x: 0.88, y: 0.82, size: 0.24, shrinkOnZoom: true, mirror: true },
    audio: { micVolume: 1, systemVolume: 0.8, micMuted: false, systemMuted: false, replaceRanges: [] },
    overlays: [],
    captions: [],
    captionStyle: defaultCaptionStyle(),
    chapters: [],
    brand: defaultBrand(),
    music: { volume: 0.35, ducking: true, duckAmount: 0.7, loop: true },
    voiceovers: [],
    camFx: defaultCamFx(),
    camLayouts: [], spotlights: [], cursorRanges: [], templates: [], transitions: [], redactions: [],
    mistakes: normalizeMistakes(tel?.mistakes),
    effects: defaultEffects(),
  };
}

export function defaultCamFx(): import('./types').CamFx {
  return { mode: 'none', color: '#1e1b4b', blur: 12, keyColor: '#00b140', tolerance: 0.32, softness: 0.12, spill: 0.5, chromaBg: 'transparent' };
}
export function defaultEffects(): import('./types').EffectSettings {
  return {
    tilt: { enabled: false, strength: 0.5 }, device: 'none', deviceColor: 'dark', browserUrl: 'cliqzen.app',
    keys: { show: false, style: 'dark', position: 'bottom', size: 1, onlyShortcuts: false },
    camAvoidCursor: true,
  };
}

export function defaultCaptionStyle(): import('./types').CaptionStyle {
  return { show: true, fontSize: 46, color: '#ffffff', bg: '#14142b', bgOpacity: 0.72, position: 'bottom', font: 'Segoe UI', highlight: '#ffc94a', wordHighlight: true, kinetic: 'none' };
}
export function defaultBrand(): import('./types').BrandSettings {
  return {
    logoPos: 'tr', logoSize: 0.08, logoOpacity: 0.9, primary: '#5b4bd6', secondary: '#ffc94a', font: 'Segoe UI',
    intro: { enabled: false, title: 'My demo', subtitle: 'Made with Cliqzen', durationMs: 2500 },
    outro: { enabled: false, title: 'Thanks for watching!', subtitle: 'Subscribe for more', durationMs: 2500 },
  };
}
/** Fill fields added in v1.1 / v1.3 into an older project's edit state. */
export function upgradeEdit(e: EditState, tel?: Telemetry | null): EditState {
  return {
    ...e,
    audio: { micMuted: false, systemMuted: false, replaceRanges: [], ...e.audio },
    overlays: e.overlays ?? [], captions: e.captions ?? [], captionStyle: { ...defaultCaptionStyle(), ...(e.captionStyle ?? {}) },
    chapters: e.chapters ?? [], brand: { ...defaultBrand(), ...(e.brand ?? {}) },
    music: { volume: 0.35, ducking: true, duckAmount: 0.7, loop: true, ...(e.music ?? {}) },
    voiceovers: e.voiceovers ?? [], camFx: { ...defaultCamFx(), ...(e.camFx ?? {}) },
    camLayouts: e.camLayouts ?? [], spotlights: e.spotlights ?? [], cursorRanges: e.cursorRanges ?? [], templates: e.templates ?? [],
    transitions: e.transitions ?? [], redactions: e.redactions ?? [],
    // v1.6: seed from telemetry only when absent — an empty list means already cut/dismissed
    mistakes: normalizeMistakes(e.mistakes === undefined ? tel?.mistakes : e.mistakes), clips: e.clips ?? [],
    effects: { ...defaultEffects(), ...(e.effects ?? {}), tilt: { ...defaultEffects().tilt, ...(e.effects?.tilt ?? {}) }, keys: { ...defaultEffects().keys, ...(e.effects?.keys ?? {}) } },
  };
}
