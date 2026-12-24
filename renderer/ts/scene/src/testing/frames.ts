// Unit frames as the reader copies them, for tests (no block needed).
import { FrameCopy } from "../reader/interface-reader.ts";
import { UNIT_RECORD_WORDS, UnitWord } from "../reader/layout.ts";
import { headingQuaternion, packOrientation } from "../reader/orientation.ts";

export interface TestUnit {
  id: number;
  team?: number;
  def?: number;
  x: number;
  y?: number;
  z?: number;
  heading?: number;
  flags?: number;
  health?: number; // 0..65535
  built?: number;
}

/** A frame copy holding `units` (definition 7 unless given) at frame `frame`. */
export function frameOf(frame: number, units: TestUnit[]): FrameCopy {
  const copy = new FrameCopy(units.length);
  units.forEach((u, i) => {
    const w = i * UNIT_RECORD_WORDS;
    copy.words[w + UnitWord.id] = u.id;
    copy.words[w + UnitWord.defTeamFlags] =
      ((u.flags ?? 0) << 24) | ((u.team ?? 0) << 16) | (u.def ?? 7);
    copy.floats[w + UnitWord.x] = u.x;
    copy.floats[w + UnitWord.x + 1] = u.y ?? 0;
    copy.floats[w + UnitWord.x + 2] = u.z ?? 0;
    const [xy, zw] = packOrientation(headingQuaternion(u.heading ?? 0));
    copy.words[w + UnitWord.orientationXY] = xy;
    copy.words[w + UnitWord.orientationZW] = zw;
    copy.words[w + UnitWord.healthBuild] = (u.health ?? 65535) | ((u.built ?? 65535) << 16);
  });
  copy.frame = frame;
  copy.unitCount = units.length;
  return copy;
}
