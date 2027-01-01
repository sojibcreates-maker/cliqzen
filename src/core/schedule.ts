/** Window-title watcher match (case-insensitive substring; empty pattern never matches). */
export function matchWindow<T extends { name: string }>(windows: T[], pattern: string): T | null {
  const p = pattern.trim().toLowerCase();
  if (!p) return null;
  return windows.find((w) => w.name.toLowerCase().includes(p)) ?? null;
}

/** Milliseconds until a local "YYYY-MM-DDTHH:mm" start time (negative if past). */
export function msUntil(localDateTime: string, now = Date.now()) {
  const t = new Date(localDateTime).getTime();
  return Number.isFinite(t) ? t - now : NaN;
}
