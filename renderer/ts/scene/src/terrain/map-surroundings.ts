// What lies around the map, as the engine and BAR draw it for each map:
//
// - The map beyond its edges (map-edge.ts, BAR's Map Edge Extension widget) unless
//   the map's water is void: the widget removes itself on a void-water or a
//   void-ground map and on a lava map (map_edge_extension2.lua, widget:Initialize).
//   The interface tells void water only; void ground and lava are not known here.
// - The water plane beyond the map (BumpWater's "endless ocean": CBumpWater ctor,
//   BumpWaterEndlessOcean, on by default) only on a map that sets a water plane
//   colour (mapinfo.lua water.planeColor: CMapInfo::ReadWater, hasWaterPlane) and
//   has water that is drawn (CReadMap::HasVisibleWater: not void, lowest point
//   below 0). It is a disc around the map's middle (GenWaterPlaneBuffer) of
//   OCEAN_RADIUS times the map's shorter side. Elsewhere the water stops at the
//   map's edge.
// - The sky below the horizon: the map's water plane colour, if it sets one
//   (ModernSkyFS.glsl and CubeMapFS.glsl, planeColor.w = hasWaterPlane), mixed in
//   as the view looks down (fully at a direction y of PLANE_FULL, none above
//   PLANE_NONE).
//
// The interface has the plane colour but not whether the map set it: the engine
// gives a map that sets none ENGINE_PLANE_COLOUR, so that colour means none.

import type { MapInfoRecord } from "../reader/records.ts";

/** The engine's water plane colour for a map that sets none (CMapInfo::ReadWater). */
export const ENGINE_PLANE_COLOUR: readonly [number, number, number] = [0, 0.4, 0];

/** The endless ocean's radius in shorter map sides: (3.5)² / 4 (GenWaterPlaneBuffer). */
export const OCEAN_RADIUS = (3.5 * 3.5) / 4;

/** The view direction's height at which the sky is the plane colour alone, and above which it has none. */
export const PLANE_FULL = -0.5;
export const PLANE_NONE = -0.2;

export interface Surroundings {
  /** The mirrored map beyond the edges (BAR's Map Edge Extension). */
  extension: boolean;
  /** The water plane continues beyond the edges (the endless ocean). */
  endlessOcean: boolean;
  /** The map's own water plane colour, or null if it sets none. */
  plane: readonly [number, number, number] | null;
  /** Below height 0 is void: the ground there is not drawn. */
  voidWater: boolean;
}

/** The map's water plane colour as the interface gives it, or null where it is the engine's default. */
export function planeColour(
  colour: readonly [number, number, number],
): readonly [number, number, number] | null {
  const f32 = (v: number) => Math.fround(v);
  const isDefault = colour.every((c, i) => f32(c) === f32(ENGINE_PLANE_COLOUR[i] as number));
  return isDefault ? null : colour;
}

/** What the engine and BAR draw around this map. */
export function surroundings(map: MapInfoRecord): Surroundings {
  const plane = planeColour(map.waterPlaneColour);
  return {
    extension: !map.voidWater,
    endlessOcean: plane !== null && map.hasWater,
    plane,
    voidWater: map.voidWater,
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** How much of the sky is the plane colour for a view direction of height y (normalised). */
export function planeShare(y: number): number {
  return 1 - smoothstep(PLANE_FULL, PLANE_NONE, y);
}
