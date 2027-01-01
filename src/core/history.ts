/** Snapshot-based undo/redo. States are treated as immutable values. */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  constructor(public present: T, private limit = 150) {}

  /** Push a new state. `coalesceKey` merges rapid edits of the same kind (e.g. slider drags). */
  private lastKey: string | null = null;
  private lastTime = 0;
  push(next: T, coalesceKey?: string, now = Date.now()) {
    if (next === this.present) return;
    const coalesce = coalesceKey && coalesceKey === this.lastKey && now - this.lastTime < 800;
    if (!coalesce) {
      this.past.push(this.present);
      if (this.past.length > this.limit) this.past.shift();
    }
    this.present = next;
    this.future = [];
    this.lastKey = coalesceKey ?? null;
    this.lastTime = now;
  }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  undo(): T {
    if (!this.past.length) return this.present;
    this.future.push(this.present);
    this.present = this.past.pop()!;
    this.lastKey = null;
    return this.present;
  }
  redo(): T {
    if (!this.future.length) return this.present;
    this.past.push(this.present);
    this.present = this.future.pop()!;
    this.lastKey = null;
    return this.present;
  }
  reset(state: T) { this.past = []; this.future = []; this.present = state; this.lastKey = null; }
}
