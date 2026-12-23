// Half floats for float16 textures (Float16Array is newer than WebGPU in some browsers).

const MOST = 0x7bff; // 65,504

const float = new Float32Array(1);
const bits = new Uint32Array(float.buffer);

/** `value` as a half float's bits: the nearest below in size, at most the largest there is. */
export function halfFloat(value: number): number {
  float[0] = value;
  const word = bits[0] as number;
  const sign = (word >>> 16) & 0x8000;
  const size = ((word & 0x7fffffff) >>> 13) - (112 << 10); // the exponent from a bias of 127 to 15
  return sign | Math.min(Math.max(size, 0), MOST);
}
