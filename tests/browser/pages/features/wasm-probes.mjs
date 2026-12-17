// Tiny hand-written wasm modules, one per feature the engine build needs. A browser
// supports a feature when WebAssembly.validate accepts the module that uses it.

const HEADER = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
const TYPE_VOID_FUNC = [0x01, 0x04, 0x01, 0x60, 0x00, 0x00]; // type section: () -> ()
const ONE_FUNC = [0x03, 0x02, 0x01, 0x00]; // function section: one function of type 0

const module = (...sections) => new Uint8Array([...HEADER, ...sections.flat()]);
const codeSection = (...body) => [0x0a, body.length + 3, 0x01, body.length + 1, 0x00, ...body];

// A function body is `locals (none)`, the instructions, `end`: pass the instructions.
const withBody = (...instructions) => codeSection(...instructions, 0x0b);

const WASM_PROBES = {
  // (memory i64 1)
  memory64: module([0x05, 0x03, 0x01, 0x04, 0x01]),
  // (memory 1 1 shared) and an atomic add on it: what pthreads need
  sharedMemoryAtomics: module(
    TYPE_VOID_FUNC,
    ONE_FUNC,
    [0x05, 0x04, 0x01, 0x03, 0x01, 0x01],
    [...withBody(0x41, 0x00, 0x41, 0x01, 0xfe, 0x1e, 0x02, 0x00, 0x1a)],
  ),
  // (tag) and try ... catch_all: the legacy exception-handling proposal
  legacyExceptions: module(
    TYPE_VOID_FUNC,
    ONE_FUNC,
    [0x0d, 0x03, 0x01, 0x00, 0x00],
    [...withBody(0x06, 0x40, 0x19, 0x0b)],
  ),
  // try_table: the final exception-handling proposal (exnref)
  exnrefExceptions: module(TYPE_VOID_FUNC, ONE_FUNC, [...withBody(0x1f, 0x40, 0x00, 0x0b)]),
  // memory.copy: bulk memory
  bulkMemory: module(
    TYPE_VOID_FUNC,
    ONE_FUNC,
    [0x05, 0x03, 0x01, 0x00, 0x01],
    [...withBody(0x41, 0x00, 0x41, 0x00, 0x41, 0x00, 0xfc, 0x0a, 0x00, 0x00)],
  ),
  // i32.extend8_s: sign extension
  signExtension: module(TYPE_VOID_FUNC, ONE_FUNC, [...withBody(0x41, 0x00, 0xc0, 0x1a)]),
  // i32.trunc_sat_f32_s: non-trapping float to int
  saturatingConversion: module(TYPE_VOID_FUNC, ONE_FUNC, [
    ...withBody(0x43, 0x00, 0x00, 0x00, 0x00, 0xfc, 0x00, 0x1a),
  ]),
  // v128.const: fixed-width SIMD
  simd: module(TYPE_VOID_FUNC, ONE_FUNC, [...withBody(0xfd, 0x0c, ...new Array(16).fill(0), 0x1a)]),
  // return_call: tail calls
  tailCalls: module(TYPE_VOID_FUNC, ONE_FUNC, [...withBody(0x12, 0x00)]),
};

export function probeWasm(probes = WASM_PROBES) {
  return Object.fromEntries(
    Object.entries(probes).map(([name, bytes]) => [name, validates(bytes)]),
  );
}

function validates(bytes) {
  try {
    return WebAssembly.validate(bytes);
  } catch (error) {
    return `error: ${error.message}`;
  }
}

// Compiles a whole wasm file (the engine's) without instantiating it: what the
// browser says about the features the real build uses, with its error text.
export async function compileFile(url) {
  const started = performance.now();
  try {
    const response = await fetch(url);
    const bytes = await response.arrayBuffer();
    await WebAssembly.compile(bytes);
    return { ok: true, bytes: bytes.byteLength, ms: Math.round(performance.now() - started) };
  } catch (error) {
    return { ok: false, error: `${error.name}: ${error.message}` };
  }
}
