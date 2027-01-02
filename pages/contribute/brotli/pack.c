// The brotli encoder as the page calls it (brotli.mjs): one file in one piece, with the
// parameters tools/replay/src/encode/compress.ts gives Node's, so that the bytes are the same.
// Built into brotli.wasm by scripts/build-brotli.sh.
#include <brotli/encode.h>

#define WINDOW_BITS 24

// The bytes written to `out`, which holds `room`, or 0 when it failed.
size_t pack(const uint8_t *in, size_t size, uint8_t *out, size_t room, int quality) {
  BrotliEncoderState *state = BrotliEncoderCreateInstance(0, 0, 0);
  if (!state) return 0;
  BrotliEncoderSetParameter(state, BROTLI_PARAM_QUALITY, quality);
  BrotliEncoderSetParameter(state, BROTLI_PARAM_LGWIN, WINDOW_BITS);
  BrotliEncoderSetParameter(state, BROTLI_PARAM_SIZE_HINT, size);
  size_t left = room;
  const int done = BrotliEncoderCompressStream(state, BROTLI_OPERATION_FINISH, &size, &in, &left, &out, 0) &&
                   BrotliEncoderIsFinished(state);
  BrotliEncoderDestroyInstance(state);
  return done ? room - left : 0;
}

size_t bound(size_t size) { return BrotliEncoderMaxCompressedSize(size); }
