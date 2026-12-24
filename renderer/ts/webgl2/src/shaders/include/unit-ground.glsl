// webgpu's include/unit-ground.wgsl. Looks being tried out that make units part of the ground they stand on. The shader that includes
// this has sunlight.glsl.
const uint LOOK_BOUNCE = 16777216u;  // the ground's light on what faces it, and the ground's own sun and shade
const uint LOOK_DUST = 33554432u;    // dust in the map's own colour
const uint LOOK_CONTACT = 67108864u; // darker where a unit meets the ground
const uint LOOK_GROUNDED = LOOK_BOUNCE | LOOK_DUST;

#ifdef LOOKS
uniform sampler2D groundPicture;
#endif

const float PICTURE_LEVEL = 2.0; // of the map's picture: a patch about as large as a unit
const float BOUNCE = 1.15;       // over what a flat ground of its colour gives back
const float MIRRORED = 0.9;       // how bright the ground is in what reflects it
const float TEAM_HELD = 0.9;     // how much of a change the team's colour holds off, all of it on upper faces

// The ground around a fragment, and how much of the fragment is not its team's colour.
struct Around { vec3 ground; vec3 light; float open; };

vec3 groundUnder(vec3 world) {
#ifdef LOOKS
  if (look(LOOK_GROUNDED)) return textureLod(groundPicture, world.xz / mapSize(), PICTURE_LEVEL).rgb;
#endif
  return vec3(0.0);
}

// `sunlight`: how much of the sun reaches the unit; the ground around it has a part of it in any case.
Around around(vec3 ground, float mask, vec3 n, float sunlight) {
  float sun = mix(0.3, 1.0, sunlight);
  vec3 light = frame.modelAmbient.rgb * ambientTint() + frame.modelDiffuse.rgb * sunTint(sun) * frame.sun.y * sun;
  float held = mix(TEAM_HELD, 1.0, smoothstep(0.0, 0.5, n.y));
  return Around(ground, ground * light * BOUNCE, 1.0 - held * smoothstep(0.0, 0.5, mask));
}

// The ambient light on a face: from the ground what faces down, from the sky what faces up.
vec3 groundedAmbient(vec3 plain, vec3 sky, vec3 n, Around near) {
  if (!look(LOOK_BOUNCE)) { return plain; }
  return mix(plain, mix(near.light, sky, clamp(n.y * 0.5 + 0.5, 0.0, 1.0)), near.open);
}

// What a face reflects from direction r: the ground where today's surroundings have a grey one.
vec3 groundedReflection(vec3 plain, vec3 r, float roughness, Around near) {
  if (!look(LOOK_BOUNCE)) { return plain; }
  float share = mix(1.0 - smoothstep(-0.3, 0.1, r.y), 0.15, roughness);
  return mix(plain, near.light * MIRRORED, share * near.open);
}

// The light's tints as the ground has them; half of them on the team's colour.
vec3 groundedTint(vec3 partly, vec3 tint, Around near) {
  if (!look(LOOK_BOUNCE)) { return partly; }
  return mix(partly, tint, near.open);
}

// Paint no brighter than the ground's brightest places and no blacker than its darkest: white rolls
// off early, a colour less, and the ground's light lies thinly over black.
const float VEIL = 0.03;
const float HELD = 0.4; // of the way there: units stay easy to read
vec3 groundedRange(vec3 colour, Around near) {
  if (!look(LOOK_BOUNCE)) { return colour; }
  float peak = max(colour.r, max(colour.g, colour.b));
  float grey = min(colour.r, min(colour.g, colour.b)) / max(peak, 1e-3);
  float over = max(peak - 0.5, 0.0);
  vec3 held = colour * mix(1.0, (0.5 + 0.38 * over / (over + 0.38)) / max(peak, 1e-3), step(0.5, peak) * grey);
  return mix(colour, held + near.light * VEIL * (1.0 - clamp(peak, 0.0, 1.0)), near.open * HELD);
}

// The ground's colour as dust on a model: models are lit brighter than the ground.
vec3 dustOf(vec3 ground) {
  return mix(vec3(dot(ground, LUMA)), ground, 1.1) * 0.46;
}

// How far a face near a unit's foot is in its own and the ground's shade.
float footShade(float height) {
  if (!look(LOOK_CONTACT)) { return 1.0; }
  return 1.0 - 0.3 * exp(-max(height, 0.0) / 4.0);
}
