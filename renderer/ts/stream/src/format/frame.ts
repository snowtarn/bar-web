// A frame of a recording as its reader gives it and the block writer (block/block-writer.ts)
// publishes it: records of the render interface.

// The events of this many frames before a chunk are read with it, for a player that starts there:
// effects of events shortly before the first frame are still drawn (an explosion for up to 30
// frames). Not the Feature events.
export const LEAD_IN_FRAMES = 60;

export interface SlotWrite {
  slot: number;
  words: Uint32Array;
}

// A region rewritten whole (REGION_FIELDS index), its words as the engine wrote them.
export interface RegionWrite {
  region: number;
  words: Uint32Array;
}

export interface PieceUpdate {
  id: number;
  countDef: number;
  entryFrame: number;
  records: Uint32Array; // all of the unit's records
}

export interface StreamFrame {
  frame: number;
  units: Uint32Array;
  unitCount: number;
  pieces: PieceUpdate[];
  projectileHeader: [number, number, number]; // slotsInUse, liveCount, noRoom
  projectiles: SlotWrite[];
  events: Uint32Array;
  featureHeader: [number, number] | null; // liveCount, writes
  features: SlotWrite[];
  regions: RegionWrite[];
}
