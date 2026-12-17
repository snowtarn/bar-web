// Self-check for a V8 bug: in Node 24.19 (V8 13.6) the
// baseline wasm compiler (Liftoff) returns 0 from v128.load32_splat on a
// 64-bit memory at addresses above 4 GiB. The engine's float4 * float
// compiles to exactly that, so such a runtime silently desyncs.
//
// checkSplat() builds a tiny memory64 module, stores 0.75 at 4 GiB + 372 and
// reads it back with v128.load32_splat offset=372, as the engine does. It
// works in Node and in browsers. Run as a script (node splat-check.mjs), it
// exits 0 when the runtime is fine and 1 when it has the bug.

const F32_0_75 = [0x00, 0x00, 0x40, 0x3f];
const OFFSET_372 = [0xf4, 0x02]; // LEB128
const MIN_PAGES = [0x81, 0x80, 0x04]; // LEB128 65537: 4 GiB + 64 KiB

function section(id, bytes) {
  return [id, bytes.length, ...bytes];
}

// (func (param i64) (result f32)
//   (f32.store offset=372 (local.get 0) (f32.const 0.75))
//   (f32x4.extract_lane 0 (v128.load32_splat offset=372 (local.get 0))))
function moduleBytes() {
  const body = [
    0x00, // no locals
    0x20, 0x00, 0x43, ...F32_0_75, 0x38, 0x02, ...OFFSET_372,
    0x20, 0x00, 0xfd, 0x09, 0x02, ...OFFSET_372, 0xfd, 0x1f, 0x00,
    0x0b,
  ];
  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...section(1, [0x01, 0x60, 0x01, 0x7e, 0x01, 0x7d]),
    ...section(3, [0x01, 0x00]),
    ...section(5, [0x01, 0x04, ...MIN_PAGES]),
    ...section(7, [0x01, 0x01, 0x66, 0x00, 0x00]),
    ...section(10, [0x01, body.length, ...body]),
  ]);
}

export async function checkSplat() {
  const { instance } = await WebAssembly.instantiate(moduleBytes());
  const value = instance.exports.f(0x1_0000_0000n);
  return { ok: value === 0.75, value };
}

const isMain = typeof process === "object" && process.argv?.[1] &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const { ok, value } = await checkSplat();
  if (!ok) {
    console.error(`this runtime reads ${value} instead of 0.75 with v128.load32_splat above 4 GiB (V8 Liftoff bug); use Node 26 or newer`);
  }
  process.exit(ok ? 0 : 1);
}
