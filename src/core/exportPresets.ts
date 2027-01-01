// Platform export presets and file-size targets (pure).
import type { Aspect } from './types';
import type { Resolution } from './layout';

export interface PlatformPreset { id: string; name: string; bn: string; aspect: Aspect; reframe: boolean; resolution: Resolution; fps: 30 | 60; maxBytes?: number; maxSec?: number; note: string; icon: string }
const MB = 1024 * 1024;
export const PLATFORM_PRESETS: PlatformPreset[] = [
  { id: 'youtube', name: 'YouTube', bn: 'ইউটিউব', aspect: '16:9', reframe: false, resolution: '1080p', fps: 60, note: '16:9 · 1080p · 60 fps', icon: 'youtube' },
  { id: 'shorts', name: 'YouTube Shorts', bn: 'ইউটিউব শর্টস', aspect: '9:16', reframe: true, resolution: '1080p', fps: 30, maxSec: 180, note: '9:16 · ≤ 3 min', icon: 'phone' },
  { id: 'tiktok', name: 'TikTok', bn: 'টিকটক', aspect: '9:16', reframe: true, resolution: '1080p', fps: 30, maxBytes: 287 * MB, note: '9:16 · ≤ 287 MB', icon: 'phone' },
  { id: 'reels', name: 'Instagram Reels', bn: 'ইনস্টাগ্রাম রিলস', aspect: '9:16', reframe: true, resolution: '1080p', fps: 30, maxSec: 180, maxBytes: 250 * MB, note: '9:16 · ≤ 3 min', icon: 'phone' },
  { id: 'facebook', name: 'Facebook feed', bn: 'ফেসবুক ফিড', aspect: '1:1', reframe: false, resolution: '1080p', fps: 30, note: '1:1 · 1080p', icon: 'grid' },
  { id: 'whatsapp', name: 'WhatsApp', bn: 'হোয়াটসঅ্যাপ', aspect: '16:9', reframe: false, resolution: '720p', fps: 30, maxBytes: 16 * MB, note: '720p · ≤ 16 MB', icon: 'speech' },
  { id: 'email', name: 'Email', bn: 'ইমেইল', aspect: '16:9', reframe: false, resolution: '720p', fps: 30, maxBytes: 24 * MB, note: '720p · < 25 MB', icon: 'download' },
];

export const AUDIO_BPS = 128_000;
/**
 * Video bitrate that lands the file under targetBytes for a program of durationMs ("two-pass-like": the
 * container overhead margin is applied up front, and the exporter re-encodes once if the result still overshoots).
 */
export function bitrateForTarget(targetBytes: number, durationMs: number, audioBps = AUDIO_BPS, overhead = 0.04): number {
  const sec = Math.max(0.5, durationMs / 1000);
  const total = (targetBytes * 8 * (1 - overhead)) / sec;
  return Math.max(120_000, Math.floor(total - audioBps));
}
/** Estimated file size (bytes) for a bitrate. */
export const estimateBytes = (videoBps: number, durationMs: number, audioBps = AUDIO_BPS, overhead = 0.03) => Math.round(((videoBps + audioBps) * (durationMs / 1000)) / 8 * (1 + overhead));
/** Typical H.264 bitrate per quality, used for the size estimate when no target is set. */
export function typicalBitrate(width: number, height: number, fps: number, quality: 'low' | 'medium' | 'high') {
  const px = width * height * fps;
  const bpp = { low: 0.045, medium: 0.075, high: 0.12 }[quality];
  return Math.round(px * bpp);
}
/** Second pass: correct the bitrate by how much the first attempt overshot. */
export const correctedBitrate = (prevBps: number, gotBytes: number, targetBytes: number) => Math.max(100_000, Math.floor(prevBps * Math.pow(targetBytes / gotBytes, 1.3) * 0.9));
