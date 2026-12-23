// Test support: a fire played through time, and the particles alive in it.
import { FIRE_FLOATS, FireFloat } from "../effects/fire-particles.ts";
import type { Fires } from "../effects/fires.ts";
import type { Sight } from "../effects/wreck-fires.ts";

/** The sight without a team's view, and of a team that sees nothing. */
export const everywhere: Sight = () => true;
export const nowhere: Sight = () => false;

export interface Particle {
  kind: number;
  born: number;
  x: number;
  y: number;
}

export function play(fires: Fires, from: number, to: number): void {
  for (let t = from; t <= to; t += 0.5) fires.update(t);
}

/**
 * The particles drawn at `time`, in the order of the rings: those alive and, as the shaders
 * have it, those the fog hides only where `sight` sees.
 */
export function alive(fires: Fires, time: number, sight: Sight = everywhere): Particle[] {
  const found: Particle[] = [];
  for (let at = 0; at < fires.data.length; at += FIRE_FLOATS) {
    const born = fires.data[at + FireFloat.born] as number;
    if (time < born || time >= born + (fires.data[at + FireFloat.life] as number)) continue;
    const [x = 0, y = 0, z = 0] = fires.data.subarray(at, at + 3);
    if (fires.data[at + FireFloat.fogged] === 1 && !sight(x, z)) continue;
    found.push({ kind: fires.data[at + FireFloat.kind] as number, born, x, y });
  }
  return found;
}

export const ofKind = (particles: Particle[], kind: number): Particle[] =>
  particles.filter((p) => p.kind === kind);
