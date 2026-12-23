// Large flashes and clouds stand on the ground or in it: tested by their own depth, the ground would
// cut them off in a straight line. So they are drawn where they are, but tested as if nearer to the
// eye: far enough for the ground under them, not for a hill in front of them.
const NEARER_MOST = 3.0;  // half widths a square's lower edge comes nearer at most, seen from low down
const NEARER_SLOPE = 0.25; // half widths all of it does, for ground that is not level

// Where p is on the screen, with the depth of a point `by` elmos nearer to the eye.
fn clipNearer(p: vec3f, by: f32) -> vec4f {
  let clip = frame.viewProjection * vec4f(p, 1.0);
  let toEye = frame.eye.xyz - p;
  let share = min(by / length(toEye), 0.5); // never as far as the eye
  let near = frame.viewProjection * vec4f(p + toEye * share, 1.0);
  return vec4f(clip.xy, near.z / near.w * clip.w, clip.w);
}

// How much nearer the edge of a square facing the eye has to be: `side` 1 for its upper, -1 for its
// lower edge, its middle `above` the ground, the eye `rise` up from it per elmo towards it. The lower
// edge comes to where the line of sight through it meets level ground.
fn clearOfGround(side: f32, halfWidth: f32, above: f32, rise: f32) -> f32 {
  let under = max(halfWidth * sqrt(1.0 - min(rise * rise, 1.0)) - above, 0.0);
  let nearer = min(under / max(rise, 0.01), NEARER_MOST * halfWidth);
  return select(0.0, nearer, side < 0.0) + NEARER_SLOPE * halfWidth;
}
