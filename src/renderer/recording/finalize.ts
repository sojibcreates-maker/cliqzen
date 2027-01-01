import { Input, ALL_FORMATS, UrlSource, Output, WebMOutputFormat, Mp4OutputFormat, StreamTarget, Conversion } from 'mediabunny';
import { api, mediaUrl, joinPath } from '../api';
import { createWriteStream } from '../export/writer';

/**
 * MediaRecorder WebM files have no duration or seek index (cues). Remux them (no re-encode)
 * so the editor can seek instantly. Falls back silently to the raw file on any error.
 */
export async function remuxInPlace(folder: string, name: string): Promise<string | null> {
  const src = joinPath(folder, name);
  let tmp = joinPath(folder, name.replace(/\.(webm|mkv)$/, '.remux.webm'));
  try {
    const input = new Input({ source: new UrlSource(mediaUrl(src)), formats: ALL_FORMATS });
    const vt = await input.getPrimaryVideoTrack();
    // H.264 (hardware MediaRecorder path) can't live in WebM: remux it into MP4 instead
    const toMp4 = vt?.codec === 'avc';
    const finalName = toMp4 ? name.replace(/\.(webm|mkv)$/, '.mp4') : name;
    if (toMp4) tmp = joinPath(folder, name.replace(/\.(webm|mkv)$/, '.remux.mp4'));
    const { writable, close } = await createWriteStream(tmp);
    const output = new Output({ format: toMp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target: new StreamTarget(writable, { chunked: true }) });
    const conv = await Conversion.init({ input, output });
    if (!conv.isValid) throw new Error('conversion invalid: ' + JSON.stringify(conv.discardedTracks.map((d) => d.reason)));
    await conv.execute();
    await close();
    input.dispose?.();
    const st = await api.stat(tmp);
    if (!st || st.size < 1024) throw new Error('remux produced empty file');
    await api.remove(src);
    await api.rename(tmp, joinPath(folder, finalName));
    return finalName;
  } catch (e) {
    console.warn('remux failed for', name, e);
    try { await api.remove(tmp); } catch { /* ignore */ }
    return null;
  }
}

/** Remux every recorded file; returns the final file names (H.264 screen becomes .mp4). */
export async function finalizeFiles(folder: string, files: string[]) {
  const out: string[] = [];
  for (const f of files) out.push((await remuxInPlace(folder, f)) ?? f);
  return out;
}
