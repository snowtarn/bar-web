import assert from "node:assert/strict";
import { test } from "node:test";
import { makeWaveTexture, WAVE_SLOPE, waveTexture } from "./wave-texture.ts";

const SIZE = 64;

function texel(data: Uint8Array, size: number, x: number, y: number): number[] {
  const at = (((y + size) % size) * size + ((x + size) % size)) * 4;
  return [0, 1, 2].map((k) => ((data[at + k] as number) / 255) * 2 - 1);
}

test("the texture has every mip level down to one texel", () => {
  const texture = makeWaveTexture(SIZE);
  assert.deepEqual(
    texture.levels.map((l) => l.width),
    [64, 32, 16, 8, 4, 2, 1],
  );
});

test("each texel is a unit normal pointing up", () => {
  const [first] = makeWaveTexture(SIZE).levels;
  for (let i = 0; i < SIZE * SIZE; i += 37) {
    const [x, z, up] = texel(first?.data as Uint8Array, SIZE, i % SIZE, Math.floor(i / SIZE));
    assert.ok(Math.abs(Math.hypot(x as number, z as number, up as number) - 1) < 0.02);
    assert.ok((up as number) > 0.9);
  }
});

test("the slopes' root mean square is WAVE_SLOPE", () => {
  const [first] = makeWaveTexture(SIZE).levels;
  let squares = 0;
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const [sx, sz] = texel(first?.data as Uint8Array, SIZE, x, y) as [number, number];
      squares += sx * sx + sz * sz;
    }
  assert.ok(Math.abs(Math.sqrt(squares / (SIZE * SIZE)) - WAVE_SLOPE) < 0.02);
});

test("the texture repeats without a seam: the step across the edge is like any other step", () => {
  const [first] = makeWaveTexture(SIZE).levels;
  const data = first?.data as Uint8Array;
  const step = (x: number, y: number) => {
    const [a, b] = [texel(data, SIZE, x, y), texel(data, SIZE, x + 1, y)];
    return Math.abs((a[0] as number) - (b[0] as number));
  };
  const rows = Array.from({ length: SIZE }, (_, y) => y);
  const mean = (x: number) => rows.reduce((sum, y) => sum + step(x, y), 0) / SIZE;
  assert.ok(mean(SIZE - 1) < 2 * mean(SIZE / 2));
});

test("the renderer's texture is made once", () => {
  assert.equal(waveTexture(), waveTexture());
});
