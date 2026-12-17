// The map's water record as the water look's terms (water-look.ts).

import type { MapTerms, Vec3 } from "../terrain/water-look.ts";
import { Water, WaterFlags } from "./layout.ts";

/** The map's own water terms; null when the record holds none (not Present). */
export function parseWater(record: Uint8Array): MapTerms | null {
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  if ((view.getUint32(Water.flags, true) & WaterFlags.Present) === 0) return null;
  const f32 = (offset: number) => view.getFloat32(offset, true);
  const vec3 = (offset: number): Vec3 => [f32(offset), f32(offset + 4), f32(offset + 8)];
  return {
    absorb: vec3(Water.absorb),
    base: vec3(Water.baseColour),
    min: vec3(Water.minColour),
    surfaceAlpha: f32(Water.surfaceAlpha),
    ambientFactor: f32(Water.ambientFactor),
    specularColour: vec3(Water.specularColour),
    specularFactor: f32(Water.specularFactor),
    specularPower: f32(Water.specularPower),
    fresnelMin: f32(Water.fresnelMin),
    fresnelMax: f32(Water.fresnelMax),
    fresnelPower: f32(Water.fresnelPower),
  };
}
