// Large explosions: their light and cloud can burn for longer than the frames of events a seek
// gives otherwise (a nuclear blast's light: several seconds).
import { EventRecord, EventType } from "../../../scene/dist/interface.js";

/** From this damage radius on, in elmos. */
const LARGE_BLAST_RADIUS = 300;

/** The frames its light burns at most (scene/src/effects/light-looks.ts); its cloud is gone sooner. */
export const LARGE_BLAST_FRAMES = 500;

const floats = new Float32Array(1);
const bits = new Uint32Array(floats.buffer);

function floatAt(record: Uint32Array, at: number): number {
  bits[0] = record[at / 4] as number;
  return floats[0] as number;
}

/** Whether an event record is one. */
export function isLargeBlast(event: Uint32Array): boolean {
  const type = (event[EventRecord.type / 4] as number) & 0xff;
  return type === EventType.Explosion && floatAt(event, EventRecord.radius) >= LARGE_BLAST_RADIUS;
}
