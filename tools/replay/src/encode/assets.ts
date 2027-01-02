// The game files a recording-only viewer needs: the models and textures of the
// unit definitions that have units at some point of the recording and of the
// feature definitions with live features, read from the recording's own
// definition tables.
import { modelPaths, texturePaths } from "../../../../renderer/ts/scene/src/models/model-loader.ts";
import type { StreamFrame } from "../../../../renderer/ts/stream/src/format/frame.ts";
import type { DefNames } from "../../../../renderer/ts/stream/src/tracks/details-track.ts";
import { cString, tableAt } from "./block-tables.ts";
import { countShots } from "./projectile-use.ts";
import { countSounds } from "./sound-use.ts";

const DEF_MODEL = 64;
const DEF_MODEL_BYTES = 96;
const DEF_TEXTURES = 160;
const DEF_TEXTURE_BYTES = 48;
const FEATURE_LIVE = 1 << 24;
const FEATURE_TREE = 4;
const FEATURE_NOT_DRAWN = 8;

export interface Definition {
  model: string;
  textures: string[];
  flags: number;
}

/** What is read of a frame here. */
export type UsedFrame = Pick<StreamFrame, "events" | "units" | "unitCount" | "features">;

/** What is read of a recording, a raw one (recording.ts) or an encoded one (decoded.ts). `start` is
 * there from the first frame on. */
export interface UsedRecording {
  readonly start: {
    replay: { block: Uint8Array; tableBytes: (table: number) => Uint8Array };
    features: Map<number, Uint32Array>; // as after the first frame
  } | null;
  readonly defNames: DefNames[];
}

export interface AssetUse {
  unitDefs: number[];
  featureDefs: number[];
  files: Map<string, string>; // file in the game (lower case) -> which kind (model, texture)
  soundPlays: Map<number, number>; // Sound events by sound id
  shots: Map<number, number>; // WeaponFired events by weapon id
}

// Definition `id` of a table (its bytes as in the block).
export function definition(table: Uint8Array, id: number): Definition | null {
  const view = new DataView(table.buffer, table.byteOffset);
  const defs = tableAt(view, 0);
  if (id >= defs.count) return null;
  const at = defs.recordAt(id);
  const field = (offset: number, n: number) =>
    cString(table.subarray(at + offset, at + offset + n));
  return {
    model: field(DEF_MODEL, DEF_MODEL_BYTES),
    textures: [0, 1]
      .map((t) => field(DEF_TEXTURES + t * DEF_TEXTURE_BYTES, DEF_TEXTURE_BYTES))
      .filter(Boolean),
    flags: view.getUint32(at + 4, true),
  };
}

// What a recording's frames use, gathered as they are read.
export class UseCollector {
  private readonly units = new Set<number>();
  private readonly features = new Set<number>();
  private readonly soundPlays = new Map<number, number>();
  private readonly shots = new Map<number, number>();

  add(f: UsedFrame): void {
    countSounds(f.events, this.soundPlays);
    countShots(f.events, this.shots);
    for (let r = 0; r < f.unitCount; r++) this.units.add((f.units[r * 8 + 1] as number) & 0xffff);
    for (const w of f.features)
      if (((w.words[2] as number) & FEATURE_LIVE) !== 0)
        this.features.add((w.words[2] as number) & 0xffff);
  }

  // The use of every frame added, with the recording read to its end.
  result(recording: UsedRecording): AssetUse {
    const start = recording.start;
    if (!start) throw new Error("no frames");
    const features = new Set(this.features);
    for (const words of start.features.values())
      if (((words[2] as number) & FEATURE_LIVE) !== 0) features.add((words[2] as number) & 0xffff);
    const replay = start.replay;
    const files = new Map<string, string>();
    // (flags: a feature definition's TREE and NOT_DRAWN; a unit definition's bits 2 and 3 mean other things)
    const add = (def: Definition | null, feature: boolean) => {
      if (!def || def.model === "") return;
      if (feature && (def.flags & (FEATURE_TREE | FEATURE_NOT_DRAWN)) !== 0) return;
      files.set((modelPaths(def.model)[0] as string).toLowerCase(), "model");
      for (const t of def.textures)
        files.set((texturePaths(t)[0] as string).toLowerCase(), "texture");
    };
    for (const id of this.units) add(definition(replay.tableBytes(0), id), false);
    for (const id of features) add(definition(replay.tableBytes(3), id), true);
    return {
      unitDefs: [...this.units].sort((a, b) => a - b),
      featureDefs: [...features].sort((a, b) => a - b),
      files,
      soundPlays: this.soundPlays,
      shots: this.shots,
    };
  }
}
