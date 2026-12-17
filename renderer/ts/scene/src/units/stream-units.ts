// Where the nano streams start (build-streams.ts StreamUnits): the units
// as the mirror has them, their pieces as the palette has them (both
// interpolated as they are drawn). Made once; nothing is allocated per call.

import { PALETTE_FLOATS, type PaletteStore } from "../models/palette-store.ts";
import type { StreamUnits } from "./build-streams.ts";
import type { DefShapes } from "./unit-batches.ts";
import type { UnitMirror } from "./unit-mirror.ts";
import type { UnitPoses } from "./unit-poses.ts";

export interface StreamSources {
  mirror: UnitMirror;
  poses: UnitPoses;
  shapes: DefShapes;
  palette: PaletteStore;
  /** Whether unit `id` (alive) is drawn as seen. */
  shown(id: number): boolean;
}

export function streamUnits(sources: StreamSources): StreamUnits {
  const { mirror, poses, shapes, palette } = sources;
  return {
    place: (id, alpha, out, at) => {
      if (!mirror.alive(id) || !sources.shown(id)) return false;
      mirror.interpolate(id, alpha, out, at);
      return true;
    },
    pieceAt: (id, piece, alpha, out, at) => {
      const def = mirror.def[id] as number;
      const base = poses.baseOf(id, def);
      if (base < 0 || piece >= poses.pieceCountOf(def)) return false;
      const d = palette.data;
      const p = (base + piece) * PALETTE_FLOATS;
      for (let k = 0; k < 3; k++) {
        const before = d[p + 4 + k] as number;
        out[at + k] = before + ((d[p + 12 + k] as number) - before) * alpha;
      }
      return true;
    },
    middle: (id) => shapes.centreY[mirror.def[id] as number] ?? 0,
  };
}
