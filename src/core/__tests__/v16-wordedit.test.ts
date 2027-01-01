// v1.6 feature 3: per-word caption editing (editCaptionWord + transcriptWords wi).
import { describe, it, expect } from 'vitest';
import { transcriptWords, editCaptionWord, joinCaptionWords } from '../transcript';
import type { Caption } from '../types';

const caps: Caption[] = [
  { id: 'c1', start: 0, end: 2000, text: 'Hello wrld, this is Cliqzen.', words: [
    { start: 0, end: 400, text: 'Hello' }, { start: 500, end: 800, text: 'wrld,' },
    { start: 900, end: 1100, text: 'this' }, { start: 1200, end: 1400, text: 'is' },
    { start: 1500, end: 2000, text: 'Cliqzen.' }] },
  { id: 'c2', start: 3000, end: 4500, text: 'আমি বাংলায় কথা বলি।', words: [
    { start: 3000, end: 3400, text: 'আমি' }, { start: 3500, end: 3900, text: 'বাংলায়' },
    { start: 4000, end: 4200, text: 'কথা' }, { start: 4250, end: 4500, text: 'বলি।' }] },
];

describe('per-word caption editing', () => {
  it('transcriptWords carries caption id + in-caption word index', () => {
    const w = transcriptWords(caps);
    expect(w.map((x) => [x.capId, x.wi])).toEqual([
      ['c1', 0], ['c1', 1], ['c1', 2], ['c1', 3], ['c1', 4],
      ['c2', 0], ['c2', 1], ['c2', 2], ['c2', 3],
    ]);
  });

  it('edits one word, keeps all timing, rebuilds caption.text', () => {
    const next = editCaptionWord(caps, 'c1', 1, 'world');
    expect(next).not.toBe(caps);
    expect(next[0].words![1]).toEqual({ start: 500, end: 800, text: 'world,' }); // comma carried over
    expect(next[0].text).toBe('Hello world, this is Cliqzen.');
    expect(next[0].start).toBe(0); expect(next[0].end).toBe(2000);
    expect(next[0].words!.map((w) => [w.start, w.end])).toEqual(caps[0].words!.map((w) => [w.start, w.end]));
    expect(next[1]).toBe(caps[1]); // untouched caption keeps identity
    expect(caps[0].words![1].text).toBe('wrld,'); // input not mutated
  });

  it('sentence punctuation survives a typo fix unless replaced', () => {
    expect(editCaptionWord(caps, 'c1', 4, 'Cliqzen')[0].text).toBe('Hello wrld, this is Cliqzen.');
    expect(editCaptionWord(caps, 'c1', 4, 'Cliqzen!')[0].words![4].text).toBe('Cliqzen!');
    expect(editCaptionWord(caps, 'c2', 3, 'বলছি')[1].text).toBe('আমি বাংলায় কথা বলছি।'); // দাঁড়ি kept
  });

  it('edits a Bangla word (and trims / collapses whitespace)', () => {
    const next = editCaptionWord(caps, 'c2', 1, '  ইংরেজিতে  ');
    expect(next[1].words![1]).toEqual({ start: 3500, end: 3900, text: 'ইংরেজিতে' });
    expect(next[1].text).toBe('আমি ইংরেজিতে কথা বলি।');
    expect(editCaptionWord(caps, 'c1', 3, 'is   really')[0].text).toBe('Hello wrld, this is really Cliqzen.');
  });

  it('empty text deletes the word but keeps the caption', () => {
    const next = editCaptionWord(caps, 'c1', 2, '   ');
    expect(next[0].words!.map((w) => w.text)).toEqual(['Hello', 'wrld,', 'is', 'Cliqzen.']);
    expect(next[0].text).toBe('Hello wrld, is Cliqzen.');
    expect(next).toHaveLength(2);
    const only: Caption[] = [{ id: 'x', start: 0, end: 500, text: 'Hi', words: [{ start: 0, end: 500, text: 'Hi' }] }];
    const emptied = editCaptionWord(only, 'x', 0, '');
    expect(emptied[0].words).toEqual([]); expect(emptied[0].text).toBe('');
    expect(transcriptWords(emptied)).toEqual([]);
  });

  it('unknown id / bad index / unchanged text are no-ops (same array)', () => {
    expect(editCaptionWord(caps, 'nope', 0, 'x')).toBe(caps);
    expect(editCaptionWord(caps, 'c1', 99, 'x')).toBe(caps);
    expect(editCaptionWord(caps, 'c1', -1, 'x')).toBe(caps);
    expect(editCaptionWord(caps, 'c1', 0, ' Hello ')).toBe(caps);
    expect(editCaptionWord([], 'c1', 0, 'x')).toEqual([]);
  });

  it('captions without word timing materialise synthesized words, timing as shown', () => {
    const bare: Caption[] = [{ id: 'b1', start: 1000, end: 3000, text: 'আমি বাংলায় বলি' }];
    const shown = transcriptWords(bare);
    const next = editCaptionWord(bare, 'b1', shown[1].wi, 'ইংরেজিতে');
    expect(next[0].words).toHaveLength(3);
    expect(next[0].words![1]).toEqual({ start: shown[1].start, end: shown[1].end, text: 'ইংরেজিতে' });
    expect(next[0].text).toBe('আমি ইংরেজিতে বলি');
    expect(next[0].start).toBe(1000); expect(next[0].end).toBe(3000);
  });

  it('joinCaptionWords matches the groupWords join rule', () => {
    expect(joinCaptionWords([{ start: 0, end: 1, text: 'wait' }, { start: 1, end: 2, text: ',' }, { start: 2, end: 3, text: 'what?' }]))
      .toBe('wait, what?');
  });
});
