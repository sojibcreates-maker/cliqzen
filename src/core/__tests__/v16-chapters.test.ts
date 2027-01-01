import { describe, expect, it } from 'vitest';
import type { Caption } from '../types';
import {
  buildDescription, generateLocalChapters, parseAiChapterResponse, suggestSummary, suggestTitle,
} from '../chapters';

let seq = 0;
const cap = (startSec: number, text: string, durSec = 4): Caption =>
  ({ id: 'cap' + seq++, start: startSec * 1000, end: (startSec + durSec) * 1000, text });

describe('v1.6 local chapters', () => {
  it('splits at long pauses, starts at 0 and strips fillers/openers from titles', () => {
    const chapters = generateLocalChapters([
      cap(2, 'Um, welcome to the dashboard tour.'),
      cap(7, 'Here we open the settings page.'),
      cap(30, 'Now we configure the export options carefully.'),
      cap(35, 'Pick a resolution and quality.'),
      cap(70, 'Finally we publish the finished video online.'),
    ], 90000);
    expect(chapters.map((c) => c.at)).toEqual([0, 30000, 70000]);
    expect(chapters[1].title).toBe('We configure the export options carefully');
    expect(chapters[2].title).toBe('Finally we publish the finished video');
  });

  it('merges sections under 10 s, including a short tail', () => {
    const chapters = generateLocalChapters([
      cap(0, 'Opening the project for the first time.'),
      cap(8, 'A quick aside after a pause.'), // pause, but section is only 8 s
      cap(40, 'The main workflow starts here now.'),
      cap(80, 'One last short remark.'), // 5 s tail of an 85 s video
    ], 85000);
    expect(chapters.map((c) => c.at)).toEqual([0, 40000]);
  });

  it('splits every ~45 s at sentence boundaries when there are no pauses', () => {
    const caps = Array.from({ length: 36 }, (_, i) => cap(i * 5, `Step ${i} explains this part clearly.`, 5));
    const chapters = generateLocalChapters(caps, 180000);
    expect(chapters.map((c) => c.at)).toEqual([0, 45000, 90000, 135000]);
  });

  it('falls back to a hard split by 90 s without sentence punctuation', () => {
    const caps = Array.from({ length: 36 }, (_, i) => cap(i * 5, `talking about part ${i} without stopping`, 5));
    const chapters = generateLocalChapters(caps, 180000);
    expect(chapters.map((c) => c.at)).toEqual([0, 90000]);
  });

  it('splits at a long pause between words inside one caption', () => {
    const words = [
      ...['Opening', 'the', 'project', 'settings', 'panel'].map((text, i) => ({ start: i * 1000, end: i * 1000 + 900, text })),
      ...['Exporting', 'the', 'finished', 'video', 'now'].map((text, i) => ({ start: 20000 + i * 1000, end: 20900 + i * 1000, text })),
    ];
    const chapters = generateLocalChapters(
      [{ id: 'w', start: 0, end: 25000, text: words.map((w) => w.text).join(' '), words }], 60000);
    expect(chapters.map((c) => c.at)).toEqual([0, 20000]);
    expect(chapters[1].title).toContain('Exporting');
  });

  it('makes Bangla-safe titles within the length cap', () => {
    const chapters = generateLocalChapters([
      cap(0, 'আচ্ছা, আজকে আমরা কীবোর্ডের সেটিংসগুলো একে একে দেখবো।'),
      cap(35, 'এরপর আমরা অফলাইন ভয়েস টাইপিং চালু করে পরীক্ষা করবো।'),
      cap(75, 'শেষে আমরা পুরো ভিডিওটি এক্সপোর্ট করে প্রকাশ করবো।'),
    ], 110000);
    expect(chapters.map((c) => c.at)).toEqual([0, 35000, 75000]);
    expect(chapters[0].title.startsWith('আজকে')).toBe(true);
    expect(chapters[1].title).toContain('ভয়েস');
    for (const c of chapters) {
      expect(Array.from(c.title).length).toBeLessThanOrEqual(48);
      expect(c.title).not.toMatch(/[\u09CD\u200C\u200D]$/u); // no dangling virama/ZWJ
    }
  });

  it('caps the chapter count on long videos', () => {
    const caps = Array.from({ length: 720 }, (_, i) => cap(i * 5, `Part ${i} of the long walkthrough.`, 5));
    const chapters = generateLocalChapters(caps, 3600000);
    expect(chapters).toHaveLength(20);
    expect(chapters[0].at).toBe(0);
    for (let i = 1; i < chapters.length; i++) expect(chapters[i].at - chapters[i - 1].at).toBeGreaterThanOrEqual(10000);
  });

  it('returns no chapters for empty captions', () => {
    expect(generateLocalChapters([], 60000)).toEqual([]);
    expect(generateLocalChapters(undefined, 60000)).toEqual([]);
    expect(generateLocalChapters([cap(0, '   ')], 60000)).toEqual([]);
  });
});

describe('v1.6 title and summary suggestions', () => {
  it('skips greetings and fillers, caps at 70 chars', () => {
    const title = suggestTitle([
      cap(0, 'Hello everyone.'),
      cap(3, 'Um, today we build a complete screen recording workflow with chapters and captions for YouTube.'),
    ], 'My project');
    expect(title.startsWith('Today we build')).toBe(true);
    expect(Array.from(title).length).toBeLessThanOrEqual(70);
  });

  it('keeps Bangla titles Bangla', () => {
    const title = suggestTitle([
      cap(0, 'আসসালামু আলাইকুম।'),
      cap(3, 'আজকে আমরা মাত্রাকি কীবোর্ডের নতুন ফিচার দেখবো।'),
    ], 'প্রজেক্ট');
    expect(title).toContain('মাত্রাকি');
  });

  it('falls back to the project name without captions', () => {
    expect(suggestTitle([], 'Dashboard tour')).toBe('Dashboard tour');
    expect(suggestTitle(undefined, '')).toBe('Untitled video');
    expect(suggestSummary([])).toBe('');
  });

  it('summarises with the first meaningful sentences', () => {
    const summary = suggestSummary([
      cap(0, 'Hello everyone.'),
      cap(3, 'Today we set up the export presets.'),
      cap(9, 'Then we publish the video with chapters.'),
      cap(15, 'A third sentence stays out.'),
    ]);
    expect(summary).toBe('Today we set up the export presets. Then we publish the video with chapters.');
  });
});

describe('v1.6 description builder', () => {
  it('builds a YouTube-ready description with program-time chapters and hashtags', () => {
    const desc = buildDescription({
      title: 'Dashboard tour',
      summary: 'A quick tour of the dashboard.',
      chapters: [{ at: 0, title: 'Intro' }, { at: 65000, title: 'Settings' }],
      tags: ['#screen recording', 'cliqzen', 'Cliqzen'],
    });
    expect(desc).toContain('A quick tour of the dashboard.');
    expect(desc).toContain('00:00 Intro\n01:05 Settings');
    expect(desc).toContain('#screenrecording #cliqzen');
    expect(desc.endsWith('Made with Cliqzen')).toBe(true);
  });

  it('uses the title when there is no summary', () => {
    expect(buildDescription({ title: 'Only a title' })).toBe('Only a title\n\nMade with Cliqzen');
  });
});

describe('v1.6 AI reply parsing', () => {
  it('tolerates code fences and surrounding prose', () => {
    const parsed = parseAiChapterResponse(
      'Here you go {see below}:\n```json\n{"title":"Dashboard tour","summary":"A tour.","chapters":[{"at":0,"title":"Intro"},{"at":45,"title":"Settings"}],"tags":["#demo","screen recording"]}\n```\nHope that helps!',
      120000);
    expect(parsed?.title).toBe('Dashboard tour');
    expect(parsed?.chapters).toEqual([{ at: 0, title: 'Intro' }, { at: 45000, title: 'Settings' }]);
    expect(parsed?.tags).toEqual(['demo', 'screenrecording']);
  });

  it('clamps, sorts and merges chapter times, forcing a 00:00 start', () => {
    const parsed = parseAiChapterResponse(JSON.stringify({
      title: 'T', summary: 'S',
      chapters: [
        { at: 200, title: 'Beyond the end' },
        { at: 5, title: 'Intro' },
        { at: 8, title: 'Too soon' },
        { at: 60, title: 'Main part' },
      ],
      tags: [],
    }), 180000);
    // 5 s moves to 0, 8 s merges into it, 200 s clamps to the end and drops as a short tail.
    expect(parsed?.chapters).toEqual([{ at: 0, title: 'Intro' }, { at: 60000, title: 'Main part' }]);
  });

  it('inserts an intro when the first AI chapter starts late', () => {
    const parsed = parseAiChapterResponse(
      '{"title":"T","chapters":[{"at":60,"title":"Main"},{"at":100,"title":"Next"}]}', 150000);
    expect(parsed?.chapters.map((c) => c.at)).toEqual([0, 60000, 100000]);
    expect(parsed?.chapters[0].title).toBe('Intro');
  });

  it('accepts mm:ss strings and millisecond numbers', () => {
    const parsed = parseAiChapterResponse(JSON.stringify({
      title: 'T',
      chapters: [{ at: '00:00', title: 'Intro' }, { at: 45000, title: 'Middle' }, { at: '1:30', title: 'End part' }],
    }), 180000);
    expect(parsed?.chapters.map((c) => c.at)).toEqual([0, 45000, 90000]);
  });

  it('caps title/chapter lengths and accepts description as summary', () => {
    const parsed = parseAiChapterResponse(JSON.stringify({
      title: 'word '.repeat(30),
      description: 'The summary text.',
      chapters: [{ at: 0, title: 'chapter '.repeat(20) }],
      tags: 'one, two',
    }), 60000);
    expect(Array.from(parsed!.title).length).toBeLessThanOrEqual(70);
    expect(Array.from(parsed!.chapters[0].title).length).toBeLessThanOrEqual(48);
    expect(parsed?.summary).toBe('The summary text.');
    expect(parsed?.tags).toEqual(['one', 'two']);
  });

  it('clamps negative AI times to 0', () => {
    const parsed = parseAiChapterResponse('{"title":"T","chapters":[{"at":-5,"title":"Intro"},{"at":40,"title":"Main"}]}', 90000);
    expect(parsed?.chapters.map((c) => c.at)).toEqual([0, 40000]);
  });

  it('returns null without JSON and empty fields for unusable JSON (caller falls back)', () => {
    expect(parseAiChapterResponse('no json here', 60000)).toBeNull();
    expect(parseAiChapterResponse('{broken', 60000)).toBeNull();
    expect(parseAiChapterResponse('{"foo":1}', 60000)).toEqual({ title: '', summary: '', chapters: [], tags: [] });
  });
});
