// The columns of light on commanders' wrecks, which can be resurrected, as BAR's Highlight Commander
// Wrecks widget has them (luaui/Widgets/gfx_highlight_commander_wrecks.lua): in the colour of the
// commander's team, brightest at the ground. In BAR all players see all wrecks, and so these. They
// are written again only when the features, their definitions or the teams change. The shaders are
// wreck-beam.wgsl, wreck-beam.vert and wreck-beam.frag.
import { type Growable, grown, MIN_SLOTS } from "../frame/growth.ts";
import type { FeatureCopy } from "../reader/feature-copies.ts";
import { FEATURE_RECORD_WORDS, FeatureWord } from "../reader/layout.ts";
import type { FeatureDefInfo, UnitDefInfo } from "../reader/records.ts";

/** Floats per column: the wreck's place, 0; its colour, 0. */
export const WRECK_BEAM_FLOATS = 8;

/** The features there are. */
export interface LiveIds {
  readonly ids: Uint32Array;
  readonly count: number;
}

export class WreckBeams implements Growable {
  data = new Float32Array(MIN_SLOTS * WRECK_BEAM_FLOATS);
  count = 0;
  /** The features, their definitions or the teams' colours changed. */
  dirty = true;
  // By feature definition: a commander's wreck.
  private ofCommander: boolean[] = [];

  reserve(slots: number): void {
    this.data = grown(this.data, slots, WRECK_BEAM_FLOATS);
  }

  setDefs(features: readonly FeatureDefInfo[], units: readonly UnitDefInfo[]): void {
    const wrecks = new Set(units.filter((def) => def.commander).map((def) => `${def.name}_dead`));
    this.ofCommander = features.map((def) => wrecks.has(def.name));
    this.dirty = true;
  }

  /** Writes the columns of the `live` features again, if something changed. */
  update(
    features: FeatureCopy,
    live: LiveIds,
    colourOf: (team: number) => ArrayLike<number>,
  ): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.count = 0;
    for (let i = 0; i < live.count; i++) {
      const id = live.ids[i] as number;
      if (this.ofCommander[features.def(id)]) this.put(features, id, colourOf(features.team(id)));
    }
  }

  private put(features: FeatureCopy, id: number, colour: ArrayLike<number>): void {
    this.reserve(this.count + 1);
    const at = id * FEATURE_RECORD_WORDS + FeatureWord.position;
    const to = this.count++ * WRECK_BEAM_FLOATS;
    for (let k = 0; k < 3; k++) {
      this.data[to + k] = features.floats[at + k] as number;
      this.data[to + 4 + k] = colour[k] as number;
    }
  }
}
