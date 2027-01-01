// Cliqzen's own background gradients (original palette inspired by the app icon).
export interface Gradient { id: string; name: string; angle: number; stops: string[] }

export const GRADIENTS: Gradient[] = [
  { id: 'indigo-dusk', name: 'Indigo Dusk', angle: 135, stops: ['#2b2d7a', '#5b4bd6', '#9b6cf0'] },
  { id: 'sunrise-pop', name: 'Sunrise Pop', angle: 120, stops: ['#ff8a3d', '#ffc94a', '#fff1a8'] },
  { id: 'mango-indigo', name: 'Mango Indigo', angle: 135, stops: ['#3d3ab8', '#8a54d8', '#ff9a4d'] },
  { id: 'lemon-mint', name: 'Lemon Mint', angle: 160, stops: ['#d9f99d', '#86efac', '#2dd4bf'] },
  { id: 'berry-fizz', name: 'Berry Fizz', angle: 135, stops: ['#f43f5e', '#c026d3', '#6d28d9'] },
  { id: 'ocean-glass', name: 'Ocean Glass', angle: 150, stops: ['#0ea5e9', '#3b82f6', '#4338ca'] },
  { id: 'peach-cloud', name: 'Peach Cloud', angle: 115, stops: ['#fbcfe8', '#fed7aa', '#fde68a'] },
  { id: 'midnight-ink', name: 'Midnight Ink', angle: 160, stops: ['#0b1020', '#1e1b4b', '#312e81'] },
  { id: 'forest-glow', name: 'Forest Glow', angle: 140, stops: ['#064e3b', '#047857', '#a3e635'] },
  { id: 'candy-sky', name: 'Candy Sky', angle: 125, stops: ['#a5b4fc', '#c4b5fd', '#f9a8d4'] },
  { id: 'ember-night', name: 'Ember Night', angle: 145, stops: ['#1c1917', '#7c2d12', '#f97316'] },
  { id: 'aurora-zen', name: 'Aurora Zen', angle: 130, stops: ['#22d3ee', '#818cf8', '#f472b6', '#facc15'] },
];

export const gradientById = (id: string) => GRADIENTS.find((g) => g.id === id) ?? GRADIENTS[0];

/** CSS string (for swatches / UI). */
export const gradientCss = (g: Gradient) => `linear-gradient(${g.angle}deg, ${g.stops.join(', ')})`;

/** Endpoints of a CSS-style angled gradient line across a w x h box. */
export function gradientLine(angleDeg: number, w: number, h: number) {
  const a = ((angleDeg - 90) * Math.PI) / 180;
  const dx = Math.cos(a), dy = Math.sin(a);
  const len = Math.abs(w * dx) + Math.abs(h * dy);
  const cx = w / 2, cy = h / 2;
  return { x0: cx - (dx * len) / 2, y0: cy - (dy * len) / 2, x1: cx + (dx * len) / 2, y1: cy + (dy * len) / 2 };
}
