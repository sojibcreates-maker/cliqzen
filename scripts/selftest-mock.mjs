// Local stand-in for an OpenAI-compatible chat API and Cartesia TTS, used only by the headless self-test so the
// AI co-editor, AI dubbing and guide rewrite run end-to-end without real keys. node scripts/selftest-mock.mjs
import http from 'node:http';
const PORT = +(process.env.MOCK_PORT || 8765);
function wav(ms = 1200, f = 330) {
  const sr = 22050, n = Math.round((sr * ms) / 1000), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * f * i) / sr) * 9000 * Math.min(1, i / 400, (n - i) / 400)), 44 + i * 2);
  return b;
}
const log = [];
http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    log.push(`${req.method} ${req.url}`);
    if (req.url.endsWith('/chat/completions')) {
      const j = JSON.parse(body || '{}');
      const sys = j.messages?.[0]?.content ?? '', user = j.messages?.[1]?.content ?? '';
      let content;
      if (/translate video subtitles/i.test(sys)) {
        const lines = JSON.parse(user);
        content = JSON.stringify(lines.map((l, i) => ['আমার প্রিয় দেশবাসী', 'জিজ্ঞেস করো না দেশ কী দিতে পারে', 'তোমার জন্য, বরং তুমি কী দিতে পারো', 'তোমার দেশের জন্য'][i % 4] + ` (${i + 1})`));
      } else if (/editing assistant/i.test(sys)) {
        content = 'Here you go: ' + JSON.stringify({ summary: 'Cut the opening words and add a chapter', ops: [{ op: 'cutWords', from: 0, to: 1, reason: 'slow start' }, { op: 'tighten', maxPauseMs: 500 }, { op: 'chapter', at: 7000, title: 'অরেঞ্জ বোতাম' }] });
      } else if (/how-to guide/i.test(sys)) {
        const n = JSON.parse(user).steps.length;
        content = JSON.stringify({ title: 'How to use the Northwind dashboard', steps: Array.from({ length: n }, (_, i) => ({ title: ['Open the revenue panel', 'Click the purple button', 'Press the orange action', 'Confirm the change'][i % 4], body: 'Mock AI rewrite of the narration.' })) });
      } else content = JSON.stringify({ title: 'Mock', description: 'Mock description', tags: ['cliqzen'] });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    } else if (req.url.startsWith('/tts/bytes')) {
      const j = JSON.parse(body || '{}');
      res.writeHead(200, { 'Content-Type': 'audio/wav' }); res.end(wav(Math.min(3500, 500 + (j.transcript?.length ?? 10) * 45)));
    } else if (req.url.startsWith('/voices')) {
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify([{ id: 'mock-bn', name: 'Mock Bangla', language: 'bn' }, { id: 'mock-en', name: 'Mock English', language: 'en' }]));
    } else if (req.url === '/log') { res.writeHead(200); res.end(JSON.stringify(log)); }
    else { res.writeHead(404); res.end('not found'); }
  });
}).listen(PORT, '127.0.0.1', () => console.log('mock AI/TTS on', PORT));
