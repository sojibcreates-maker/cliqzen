/* Cliqzen's tiny command-line host for tinyasr (Apache-2.0, github.com/dkaraush/tinyasr), linked statically.
 * usage: tinyasr-cli <model.tzf> <silero_vad.onnx> <lang|auto> <in.wav 16k mono s16> [threads] [tinylid.bin] [candidates]
 * prints {"lang":"bn","words":[...]} on stdout; progress lines "P 0.42" on stderr. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include "include/tinyasr.h"
#include "include/tinylid.h"
static uint8_t *slurp(const char *p, size_t *n) { FILE *f = fopen(p, "rb"); if (!f) return NULL; fseek(f, 0, SEEK_END); long l = ftell(f); fseek(f, 0, SEEK_SET); uint8_t *b = malloc(l); if (fread(b, 1, l, f) != (size_t)l) { fclose(f); free(b); return NULL; } fclose(f); *n = l; return b; }
static float *wav(const char *p, size_t *n) {
  size_t len; uint8_t *b = slurp(p, &len); if (!b) return NULL; size_t off = 12;
  while (off + 8 <= len) { uint32_t sz = b[off+4] | b[off+5] << 8 | b[off+6] << 16 | (uint32_t)b[off+7] << 24;
    if (!memcmp(b + off, "data", 4)) { size_t m = (len - off - 8 < sz ? len - off - 8 : sz) / 2; float *o = malloc(m * sizeof(float)); for (size_t i = 0; i < m; i++) { int16_t v = (int16_t)(b[off+8+i*2] | b[off+9+i*2] << 8); o[i] = v / 32768.0f; } free(b); *n = m; return o; }
    off += 8 + sz + (sz & 1); }
  free(b); return NULL;
}
int main(int argc, char **argv) {
  if (argc < 5) { fprintf(stderr, "usage: tinyasr-cli model vad lang wav [threads] [lid] [candidates]\n"); return 2; }
  char err[512] = {0}; size_t n = 0; float *pcm = wav(argv[4], &n); if (!pcm) { fprintf(stderr, "cannot read wav\n"); return 3; }
  const char *lang = argv[3]; char det[32] = {0};
  if (!strcmp(lang, "auto") && argc >= 7) {
    size_t ln; uint8_t *lb = slurp(argv[6], &ln); size_t vn; uint8_t *vb = slurp(argv[2], &vn);
    TinylidModel *lid = lb ? tinylid_load(lb, ln) : NULL; if (lid && vb) tinylid_set_vad(lid, vb, vn);
    float p = 0; if (lid && tinylid_detect(lid, pcm, n < 16000 * 60 ? n : 16000 * 60, argc >= 8 ? argv[7] : "bn,en", det, sizeof det, &p) == 1) lang = det; else lang = "en";
    fprintf(stderr, "L %s %.3f\n", lang, p); if (lid) tinylid_free(lid);
  }
  tinyasr_models *m = tinyasr_load_file(argv[1], argv[2], err, sizeof err); if (!m) { fprintf(stderr, "%s\n", err); return 4; }
  if (argc >= 6) tinyasr_set_threads(m, (uint32_t)atoi(argv[5]));
  tinyasr_file *f = tinyasr_file_new(m, lang, 1, err, sizeof err); if (!f) { fprintf(stderr, "%s\n", err); return 5; }
  printf("{\"lang\":\"%s\",\"chunks\":[", lang); int first = 1; const char *r;
  for (size_t off = 0; off < n; off += 16000 * 5) { size_t c = n - off < 16000 * 5 ? n - off : 16000 * 5; tinyasr_file_push(f, pcm + off, c);
    while ((r = tinyasr_file_next(f))) { printf("%s%s", first ? "" : ",", r); first = 0; }
    fprintf(stderr, "P %.3f\n", (double)(off + c) / n); fflush(stderr); }
  tinyasr_file_finish(f); while ((r = tinyasr_file_next(f))) { printf("%s%s", first ? "" : ",", r); first = 0; }
  printf("]}\n"); tinyasr_file_free(f); tinyasr_free(m); free(pcm); return 0;
}
