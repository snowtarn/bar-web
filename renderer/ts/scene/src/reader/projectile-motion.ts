// The render interface's motion rule for a projectile (ProjectileRecord): k
// frames after its keyframe it is at position + k velocity + acceleration
// k (k + 1) / 2, which is exact at whole k, and moves at velocity +
// acceleration (k + 1/2). Every reader of a keyframe goes through this, whatever
// array holds it; the shaders write the same rule.

/** Where a keyframe's vectors (x y z each) are, from the keyframe's start. */
export interface KeyframeLayout {
  readonly position: number;
  readonly velocity: number;
  readonly acceleration: number;
}

/**
 * The place k frames after the keyframe at data[at ..] into out[0 .. 3), and with
 * `rate` its rate of change into out[3 .. 6). Nothing allocates.
 */
export function projectileMotion(
  data: Float32Array,
  at: number,
  layout: KeyframeLayout,
  k: number,
  out: Float32Array,
  rate: boolean,
): void {
  const steps = (k * (k + 1)) / 2;
  for (let c = 0; c < 3; c++) {
    const v = data[at + layout.velocity + c] as number;
    const a = data[at + layout.acceleration + c] as number;
    out[c] = (data[at + layout.position + c] as number) + k * v + steps * a;
    if (rate) out[3 + c] = v + (k + 0.5) * a;
  }
}
