import type { StreamTargetChunk } from 'mediabunny';
import { api } from '../api';

/** A WritableStream that writes positioned chunks to a file through the main process. */
export async function createWriteStream(path: string) {
  const id = await api.outOpen(path);
  let closed = false;
  const writable = new WritableStream<StreamTargetChunk>({
    async write(chunk) { await api.outWrite(id, chunk.position, chunk.data); },
  });
  const close = async () => { if (!closed) { closed = true; await api.outClose(id); } };
  return { writable, close };
}
