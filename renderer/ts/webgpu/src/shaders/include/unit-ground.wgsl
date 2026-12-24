// Looks being tried out that make units part of the ground they stand on. The shader that includes
// this has groundPicture (the map's own, from above) and lightSampler, and sunlight.wgsl.
const LOOK_BOUNCE = 16777216u;  // the ground's light on what faces it, and the ground's own sun and shade
const LOOK_DUST = 33554432u;    // dust in the map's own colour
const LOOK_CONTACT = 67108864u; // darker where a unit meets the ground
const LOOK_GROUNDED = LOOK_BOUNCE | LOOK_DUST;

const PICTURE_LEVEL = 2.0; // of the map's picture: a patch about as large as a unit
const BOUNCE = 1.15;       // over what a flat ground of its colour gives back
const MIRRORED = 0.45;      // how bright the ground is in what reflects it
const TEAM_HELD = 0.9;     // how much of a change the team's colour holds off, all of it on upper faces

// The ground around a fragment, and how much of the fragment is not its team's colour.
struct Around { ground: vec3f, light: vec3f, open: f32 }

fn groundUnder(world: vec3f) -> vec3f {
  if (!look(LOOK_GROUNDED)) { return vec3f(0.0); }
  return textureSampleLevel(groundPicture, lightSampler, world.xz / mapSize(), PICTURE_LEVEL).rgb;
}

// `sunlight`: how much of the sun reaches the unit; the ground around it has a part of it in any case.
fn around(ground: vec3f, mask: f32, n: vec3f, sunlight: f32) -> Around {
  let sun = mix(0.3, 1.0, sunlight);
  let light = frame.modelAmbient.rgb * ambientTint() + frame.modelDiffuse.rgb * sunTint(sun) * frame.sun.y * sun;
  let held = mix(TEAM_HELD, 1.0, smoothstep(0.0, 0.5, n.y));
  return Around(ground, ground * light * BOUNCE, 1.0 - held * smoothstep(0.0, 0.5, mask));
}

// The ambient light on a face: from the ground what faces down, from the sky what faces up.
fn groundedAmbient(plain: vec3f, sky: vec3f, n: vec3f, near: Around) -> vec3f {
  if (!look(LOOK_BOUNCE)) { return plain; }
  return mix(plain, mix(near.light, sky, clamp(n.y * 0.5 + 0.5, 0.0, 1.0)), near.open);
}

// What a face reflects from direction r: the ground where today's surroundings have a grey one.
fn groundedReflection(plain: vec3f, r: vec3f, roughness: f32, near: Around) -> vec3f {
  if (!look(LOOK_BOUNCE)) { return plain; }
  let share = mix(1.0 - smoothstep(-0.25, 0.35, r.y), 0.2, roughness);
  return mix(plain, near.light * MIRRORED, share * near.open);
}

// The light's tints as the ground has them; half of them on the team's colour.
fn groundedTint(half: vec3f, tint: vec3f, near: Around) -> vec3f {
  if (!look(LOOK_BOUNCE)) { return half; }
  return mix(half, tint, near.open);
}

// Paint no brighter than the ground's brightest places and no blacker than its darkest: white rolls
// off early, a colour less, and the ground's light lies thinly over black.
const VEIL = 0.03;
const HELD = 0.4; // of the way there: units stay easy to read
fn groundedRange(colour: vec3f, near: Around) -> vec3f {
  if (!look(LOOK_BOUNCE)) { return colour; }
  let peak = max(colour.r, max(colour.g, colour.b));
  let grey = min(colour.r, min(colour.g, colour.b)) / max(peak, 1e-3);
  let over = max(peak - 0.5, 0.0);
  let held = colour * mix(1.0, (0.5 + 0.38 * over / (over + 0.38)) / max(peak, 1e-3), step(0.5, peak) * grey);
  return mix(colour, held + near.light * VEIL * (1.0 - clamp(peak, 0.0, 1.0)), near.open * HELD);
}

// The ground's colour as dust on a model: models are lit brighter than the ground.
fn dustOf(ground: vec3f) -> vec3f {
  return mix(vec3f(dot(ground, LUMA)), ground, 1.1) * 0.46;
}

// How far a face near a unit's foot is in its own and the ground's shade.
fn footShade(height: f32) -> f32 {
  if (!look(LOOK_CONTACT)) { return 1.0; }
  return 1.0 - 0.5 * exp(-max(height, 0.0) / 4.0);
}
