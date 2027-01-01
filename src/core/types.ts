// Cliqzen shared data model. All times are milliseconds. Positions are normalized 0..1
// relative to the captured surface (the recorded video frame) unless noted otherwise.

export interface CursorSample { t: number; x: number; y: number }
export type MouseButton = 'left' | 'right' | 'middle';
export interface ClickEvent { t: number; x: number; y: number; button: MouseButton }

export interface Telemetry {
  version: 1;
  /** Bounds of the captured surface in DIP screen coordinates (for reference). */
  bounds: { x: number; y: number; width: number; height: number; scaleFactor: number } | null;
  samples: CursorSample[];
  clicks: ClickEvent[];
  /** Manual zoom marks (Ctrl+Alt+Z), times in ms. */
  markers: number[];
  /** v1.6: mistake / retake marks (Ctrl+Shift+M), times in ms — cut in the editor. */
  mistakes?: number[];
  /** Keydown times (ms) — only timing, never which key (privacy). Used for typing zoom. */
  keys?: number[];
  /** True when the OS cursor was successfully hidden from the capture. */
  cursorHidden: boolean;
  /** Whether cursor coordinates are meaningful for this capture (window captures: only when the window rect was tracked). */
  cursorMapped: boolean;
  durationMs: number;
  /** v1.3: key names for the keystroke overlay (opt-in setting, off by default). */
  keyEvents?: KeyEvent[];
  /** v1.3: window captures — the captured window's rect over time (physical px), used for cursor mapping. */
  windowRects?: Array<{ t: number; x: number; y: number; w: number; h: number }>;
}
export interface KeyEvent { t: number; key: string; ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean }

export interface Segment {
  id: string; srcStart: number; srcEnd: number; speed: number;
  /** v1.6: imported clip id (EditState.clips); undefined = the main recording. src times are in that clip. */
  clip?: string;
  /** Freeze-frame: shows the frame at srcStart for holdMs (srcEnd === srcStart). */
  freeze?: boolean; holdMs?: number;
}

export interface ZoomRegion {
  id: string;
  /** Source time when zoom-in starts. */
  start: number;
  /** Source time when zoom-out starts. */
  end: number;
  depth: number;
  focus: { x: number; y: number };
  followCursor: boolean;
  auto?: boolean;
}

export type AnnotationKind = 'text' | 'arrow' | 'blur';
export interface Annotation {
  id: string;
  kind: AnnotationKind;
  start: number;
  end: number;
  /** Box in normalized video coords (text box / blur rect); arrow uses x,y -> x2,y2. */
  x: number; y: number; w: number; h: number;
  x2?: number; y2?: number;
  text?: string;
  color: string;
  fontSize?: number; // relative to 1080p output
  blurMode?: 'blur' | 'pixelate';
  strength?: number; // 0..1
  /** v1.3: blur box that moves over time (auto redaction tracking), source ms. */
  track?: Array<{ t: number; x: number; y: number; w: number; h: number }>;
}

export type Aspect = '16:9' | '9:16' | '1:1' | '4:3' | '4:5';
export interface LookSettings {
  background: { type: 'gradient' | 'solid' | 'image' | 'preset' | 'custom' | 'video'; gradientId: string; color: string; imagePath?: string;
    /** v1.4 */ presetId?: string; stops?: string[]; angle?: number; radial?: boolean; blur?: number };
  padding: number; // fraction of the shorter output side, 0..0.25
  radius: number;  // px at 1080p
  shadow: number;  // 0..1
  aspect: Aspect;
}

/** v1.0 ids ('arrow' | 'arrowLight' | 'pointer' | 'dot' | 'ring') plus the v1.4 gallery ids (core/cursors.ts) and 'custom'. */
export type CursorStyle = string;
export interface CursorSettings {
  show: boolean;
  style: CursorStyle;
  size: number;       // multiplier, 0.5..3
  smoothing: number;  // 0..1
  clickEffect: 'ripple' | 'ring' | 'none';
  clickColor: string;
  clickSize: number;  // multiplier
  motionBlur: number; // 0..1
  /** v1.4 */ color?: string; trail?: number; idleHide?: boolean; idleMs?: number; clickStyle?: string; burst?: string; customPath?: string;
}

export interface WebcamSettings {
  show: boolean;
  shape: 'circle' | 'rounded';
  x: number; y: number;   // center, normalized to the output canvas
  size: number;           // diameter as a fraction of output height
  shrinkOnZoom: boolean;
  mirror: boolean;
}

export interface AudioSettings {
  micVolume: number; systemVolume: number;
  micMuted?: boolean; systemMuted?: boolean;
  /** Source ranges where the original mic+system audio is muted (e.g. replaced by a voiceover). */
  replaceRanges?: Array<{ start: number; end: number }>;
}

/** Second video/image track. Times are in main output ms (after cuts/speed). */
export interface OverlayClip {
  id: string; kind: 'video' | 'image'; path: string;
  start: number; end: number;
  /** Offset into the overlay video (ms). */
  offset?: number;
  mode: 'pip' | 'full';
  x: number; y: number; w: number; // pip box: center x,y and width, normalized to output
  opacity: number; radius?: number;
}

export interface CaptionWord { start: number; end: number; text: string }
export interface Caption { id: string; start: number; end: number; text: string; words?: CaptionWord[] }
export interface CaptionStyle {
  show: boolean; fontSize: number; color: string; bg: string; bgOpacity: number;
  position: 'bottom' | 'top' | 'middle'; font: string; highlight: string; wordHighlight: boolean;
  /** v1.3 kinetic typography */ kinetic?: KineticStyle;
}

export interface Chapter { id: string; at: number; title: string }

export interface TitleCard { enabled: boolean; title: string; subtitle: string; durationMs: number }
export interface BrandSettings {
  logoPath?: string; logoPos: 'tl' | 'tr' | 'bl' | 'br'; logoSize: number; logoOpacity: number;
  primary: string; secondary: string; font: string;
  intro: TitleCard; outro: TitleCard;
}

export interface MusicSettings { path?: string; volume: number; ducking: boolean; duckAmount: number; loop: boolean }
export interface VoiceClip { id: string; path: string; at: number; durationMs: number; volume: number; text?: string; /** v1.3 dub track language, e.g. 'bn' */ dub?: string; /** v1.3 playback rate (dub lines squeezed into their slot) */ rate?: number }

export interface CamFx {
  mode: 'none' | 'blur' | 'remove' | 'chroma'; color: string; blur: number;
  /** v1.3 chroma key */ keyColor?: string; tolerance?: number; softness?: number; spill?: number; chromaBg?: 'transparent' | 'color' | 'blur';
}

// ---------------- v1.3 ----------------
export type CamLayout = 'pip' | 'side' | 'full' | 'hidden';
/** Camera layout block on the camera track (source ms). Outside any block the webcam settings (bubble) apply. */
export interface CamLayoutBlock { id: string; start: number; end: number; layout: CamLayout; side?: 'left' | 'right' }
export interface SpotlightRegion { id: string; start: number; end: number; radius: number; dim: number; softness: number }
/** Cursor edits for a source range: hide, override the style, smooth / straighten the path. */
export interface CursorRange { id: string; start: number; end: number; hide?: boolean; style?: CursorStyle; smooth?: number; straighten?: number }
export type TemplateKind = 'lower' | 'callout' | 'title' | 'outro' | 'social' | 'progress';
export interface TemplateItem {
  id: string; kind: TemplateKind; templateId: string; start: number; end: number;
  x: number; y: number; text: string; sub?: string; color: string; accent: string; textColor?: string;
}
export type TransitionKind = 'fade' | 'dipWhite' | 'slideLeft' | 'slideRight' | 'slideUp' | 'zoomIn' | 'zoomOut' | 'blur' | 'wipe' | 'spin'
  | 'whipLeft' | 'whipRight' | 'zoomThrough' | 'glitch' | 'ink' | 'iris' | 'slideDown' | 'pushLeft' | 'spinZoom' | 'wipeDown' | 'wipeDiag' | 'pixelate' | 'flash' | 'rgbSplit' | 'blinds';
/** Transition into the segment `segId` (at its start on the output timeline). */
export interface Transition { id: string; segId: string; kind: TransitionKind; ms: number }
export type DeviceFrame = 'none' | 'laptop' | 'browser' | 'phone' | 'phoneNotch' | 'tablet';
export interface EffectSettings {
  tilt: { enabled: boolean; strength: number };
  device: DeviceFrame; deviceColor: 'dark' | 'light'; browserUrl?: string;
  keys: { show: boolean; style: 'light' | 'dark' | 'accent'; position: 'bottom' | 'top' | 'bottomLeft' | 'bottomRight'; size: number; onlyShortcuts: boolean };
  camAvoidCursor: boolean;
}
export type KineticStyle = 'none' | 'pop' | 'bounce' | 'karaoke' | 'tiktok';
export interface RedactionRegion { id: string; kind: string; text: string; start: number; end: number; x: number; y: number; w: number; h: number; accepted: boolean; track?: Array<{ t: number; x: number; y: number; w: number; h: number }> }

export interface EditState {
  segments: Segment[];
  zooms: ZoomRegion[];
  annotations: Annotation[];
  look: LookSettings;
  cursor: CursorSettings;
  webcam: WebcamSettings;
  audio: AudioSettings;
  overlays?: OverlayClip[];
  captions?: Caption[];
  captionStyle?: CaptionStyle;
  chapters?: Chapter[];
  brand?: BrandSettings;
  music?: MusicSettings;
  voiceovers?: VoiceClip[];
  camFx?: CamFx;
  // v1.3
  camLayouts?: CamLayoutBlock[];
  spotlights?: SpotlightRegion[];
  cursorRanges?: CursorRange[];
  templates?: TemplateItem[];
  transitions?: Transition[];
  effects?: EffectSettings;
  redactions?: RedactionRegion[];
  // v1.6 multi-clip import (append-only sequence after the main clip)
  clips?: ImportedClip[];
  // v1.4
  vertical?: VerticalSettings;
  fx?: FxItem[];
  markers?: Marker[];
  /** v1.6: mistake / retake marks (source ms), seeded from telemetry; cleared once cut. */
  mistakes?: number[];
  tracks?: Partial<Record<TrackId, TrackState>>;
  styleId?: string;
}

// ---------------- v1.4 ----------------
export type VerticalMode = 'follow' | 'blur' | 'wallpaper' | 'split';
export interface VerticalSettings { enabled: boolean; aspect: '9:16' | '1:1' | '4:5'; mode: VerticalMode; zoom: number; split: number; safeZones: boolean; platform: 'tiktok' | 'reels' | 'shorts'; prevAspect?: Aspect; prevPadding?: number }
/** A timed visual effect (source ms). */
export interface FxItem { id: string; effectId: string; start: number; end: number; intensity: number; color?: string }
export interface Marker { id: string; t: number; label: string; color: string }
export type TrackId = 'clip' | 'zoom' | 'note' | 'fx' | 'tpl' | 'cam' | 'media' | 'cap' | 'aud';
export interface TrackState { locked?: boolean; hidden?: boolean; muted?: boolean }

/** v1.6: an external video appended to the timeline as its own segment(s). */
export interface ImportedClip {
  id: string; path: string; name: string;
  durationMs: number; width: number; height: number;
  /** Playback volume of the clip's own audio, 0..2 (default 1). */
  volume?: number;
}
export interface ProjectMedia {
  screen: string;
  webcam?: string;
  mic?: string;
  system?: string;
  cursor?: string;
}

export interface ProjectFile {
  app: 'cliqzen';
  version: 1;
  name: string;
  createdAt: string;
  media: ProjectMedia;
  videoSize: { width: number; height: number };
  durationMs: number;
  edit: EditState;
}
