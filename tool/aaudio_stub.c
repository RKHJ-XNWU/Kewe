// Linux 下用于验证 Dart FFI 接线的 AAudio 桩（不参与 Android 产物）。
#include <stdint.h>
#include <stdlib.h>

typedef struct { int32_t dir, format, channels, rate, perf, sharing, usage, content, cap; } Builder;
typedef struct { int32_t rate; int64_t written; } Stream;

int32_t AAudio_createStreamBuilder(void **out) {
  Builder *b = (Builder *)calloc(1, sizeof(Builder));
  if (!b) return -887;
  *out = b;
  return 0;
}
void AAudioStreamBuilder_setDirection(void *b, int32_t v) { ((Builder *)b)->dir = v; }
void AAudioStreamBuilder_setFormat(void *b, int32_t v) { ((Builder *)b)->format = v; }
void AAudioStreamBuilder_setChannelCount(void *b, int32_t v) { ((Builder *)b)->channels = v; }
void AAudioStreamBuilder_setSampleRate(void *b, int32_t v) { ((Builder *)b)->rate = v; }
void AAudioStreamBuilder_setPerformanceMode(void *b, int32_t v) { ((Builder *)b)->perf = v; }
void AAudioStreamBuilder_setSharingMode(void *b, int32_t v) { ((Builder *)b)->sharing = v; }
void AAudioStreamBuilder_setUsage(void *b, int32_t v) { ((Builder *)b)->usage = v; }
void AAudioStreamBuilder_setContentType(void *b, int32_t v) { ((Builder *)b)->content = v; }
void AAudioStreamBuilder_setBufferCapacityInFrames(void *b, int32_t v) { ((Builder *)b)->cap = v; }

int32_t AAudioStreamBuilder_openStream(void *b, void **out) {
  Builder *bb = (Builder *)b;
  Stream *s = (Stream *)calloc(1, sizeof(Stream));
  if (!s) return -887;
  s->rate = bb->rate > 0 ? bb->rate : 48000;
  *out = s;
  return 0;
}
void AAudioStreamBuilder_delete(void *b) { free(b); }
int32_t AAudioStream_requestStart(void *s) { return s ? 0 : -892; }
int32_t AAudioStream_requestStop(void *s) { return s ? 0 : -892; }
int32_t AAudioStream_close(void *s) { free(s); return 0; }
int32_t AAudioStream_getSampleRate(void *s) { return s ? ((Stream *)s)->rate : 0; }
int32_t AAudioStream_write(void *s, const void *buf, int32_t frames, int64_t timeout) {
  if (!s) return -892;
  if (!buf && frames > 0) return -886;
  ((Stream *)s)->written += frames;
  return frames;
}
