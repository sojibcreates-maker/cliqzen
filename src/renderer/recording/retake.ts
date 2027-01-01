// Clip-based recording: stitch takes into one recording by copying encoded packets (no re-encode).
import { Input, ALL_FORMATS, UrlSource, Output, Mp4OutputFormat, WebMOutputFormat, StreamTarget, EncodedPacketSink, EncodedVideoPacketSource, EncodedAudioPacketSource } from 'mediabunny';
import type { Telemetry } from '../../core/types';
import { concatTelemetry, type TakeInfo } from '../../core/retake';
import { api, mediaUrl, joinPath } from '../api';
import { createWriteStream } from '../export/writer';

/** Duration (ms) of a take's screen file. */
export async function takeDuration(path: string): Promise<number> {
  const input = new Input({ source: new UrlSource(mediaUrl(path)), formats: ALL_FORMATS });
  try { return Math.round((await input.computeDuration()) * 1000); } finally { input.dispose?.(); }
}

/** Concatenate one stream type across takes. Returns the output file name (extension follows the codec). */
export async function concatStream(paths: string[], durationsMs: number[], outDir: string, baseName: string, kind: 'video' | 'audio'): Promise<string> {
  const inputs = paths.map((p) => new Input({ source: new UrlSource(mediaUrl(p)), formats: ALL_FORMATS }));
  try {
    const tracks = await Promise.all(inputs.map((i) => (kind === 'video' ? i.getPrimaryVideoTrack() : i.getPrimaryAudioTrack())));
    if (tracks.some((t) => !t)) throw new Error(`a take has no ${kind} track`);
    const codec = tracks[0]!.codec;
    if (!codec || tracks.some((t) => t!.codec !== codec)) throw new Error('takes were recorded with different codecs');
    const mp4 = codec === 'avc' || codec === 'aac';
    const name = `${baseName}.${mp4 ? 'mp4' : 'webm'}`;
    const { writable, close } = await createWriteStream(joinPath(outDir, name));
    try {
    const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target: new StreamTarget(writable, { chunked: true }) });
    const src: any = kind === 'video' ? new EncodedVideoPacketSource(codec as any) : new EncodedAudioPacketSource(codec as any);
    if (kind === 'video') output.addVideoTrack(src); else output.addAudioTrack(src);
    await output.start();
    let offset = 0, seq = 0, first = true;
    for (let i = 0; i < tracks.length; i++) {
      const tr: any = tracks[i];
      const t0 = await tr.getFirstTimestamp().catch(() => 0);
      const config = await tr.getDecoderConfig();
      const sink = new EncodedPacketSink(tr);
      let last = 0;
      for await (const pkt of sink.packets()) {
        const ts = offset + Math.max(0, pkt.timestamp - t0);
        last = Math.max(last, ts + (pkt.duration || 0));
        await src.add(pkt.clone({ timestamp: ts, sequenceNumber: seq++ }), first ? { decoderConfig: config } : undefined);
        first = false;
      }
      // next take starts where this one's screen ends (keeps audio / video / cursor aligned)
      offset += durationsMs[i] / 1000;
    }
    await output.finalize();
    return name;
    } finally { await close().catch(() => {}); }
  } finally { inputs.forEach((i) => i.dispose?.()); }
}

/**
 * Stitch all takes of a session into `sessionFolder`: screen + (webcam, mic, system when every take has them)
 * and the telemetry with shifted times. Returns the files for createProjectFromRecording.
 */
export async function stitchTakes(sessionFolder: string, takes: TakeInfo[], progress: (label: string, p: number) => void): Promise<{ files: string[]; telemetry: Telemetry | null }> {
  if (!takes.length) throw new Error('No takes recorded yet.');
  const durs = takes.map((t) => t.durationMs);
  const files: string[] = [];
  const kinds: Array<[string, 'video' | 'audio']> = [['screen', 'video'], ['webcam', 'video'], ['mic', 'audio'], ['system', 'audio']];
  let step = 0;
  for (const [base, kind] of kinds) {
    step++;
    const per = takes.map((t) => t.files.find((f) => f.startsWith(base + '.')));
    if (per.some((f) => !f)) continue;
    progress(`Joining ${base}`, step / (kinds.length + 1));
    const name = await concatStream(per.map((f, i) => joinPath(takes[i].folder, f!)), durs, sessionFolder, base, kind);
    files.push(name);
  }
  if (!files.some((f) => f.startsWith('screen.'))) throw new Error('Could not join the screen recordings.');
  const tels: Array<{ tel: Telemetry | null; durationMs: number }> = [];
  for (const t of takes) {
    let tel: Telemetry | null = null;
    try { tel = JSON.parse(await api.readText(joinPath(t.folder, 'cursor.json'))); } catch { /* no telemetry */ }
    tels.push({ tel, durationMs: t.durationMs });
  }
  const telemetry = concatTelemetry(tels);
  if (telemetry) await api.writeText(joinPath(sessionFolder, 'cursor.json'), JSON.stringify(telemetry));
  progress('Done', 1);
  return { files, telemetry };
}
