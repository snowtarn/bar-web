// The textures each unit material samples, by key: the materials a texture set (the first time
// or again) must be bound anew for, since a material is made with the stand-in for any texture
// not set yet (models are drawn before their textures arrive).
import type { Surface } from "../../../scene/dist/index.js";

export interface MaterialKey {
  textures: (string | null)[];
  surface: Surface;
}

/** The indices of the materials that sample the texture `key`. */
export function materialsNaming(materials: readonly MaterialKey[], key: string): number[] {
  return materials.flatMap((material, i) => (material.textures.includes(key) ? [i] : []));
}
