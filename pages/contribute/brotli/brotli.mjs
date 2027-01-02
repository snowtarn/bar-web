// The brotli encoder in WebAssembly (pack.c, scripts/build-brotli.sh): the bytes Node's gives.

const NO_IMPORTS_USED = {
  env: { emscripten_notify_memory_growth() {} },
  wasi_snapshot_preview1: {
    proc_exit(code) {
      throw new Error(`the brotli encoder ended with ${code}`);
    },
  },
};

// Runs `use` with memory of the encoder's for each of `sizes`, freed after it.
function withMemory({ malloc, free }, sizes, use) {
  const places = sizes.map((size) => malloc(size));
  try {
    if (places.includes(0)) throw new Error("no memory for the brotli encoder");
    return use(...places);
  } finally {
    places.forEach(free);
  }
}

// `wasm`: the program's bytes or its fetch. Answers pack(bytes, quality).
export async function brotliEncoder(wasm) {
  const { instance } = await WebAssembly.instantiate(wasm, NO_IMPORTS_USED);
  const encoder = instance.exports;
  encoder._initialize();
  return (bytes, quality) => {
    const room = encoder.bound(bytes.length);
    return withMemory(encoder, [bytes.length || 1, room], (from, to) => {
      new Uint8Array(encoder.memory.buffer).set(bytes, from);
      const size = encoder.pack(from, bytes.length, to, room, quality);
      if (size === 0) throw new Error("the brotli encoder failed");
      return new Uint8Array(encoder.memory.buffer).slice(to, to + size);
    });
  };
}
