// What the ground is made of, close up: sand in ripples, gravel, grass, rock, snow or bare earth, as
// relief and shading over the map's own colours (a look being tried out). Which one lies where comes from the
// map's picture, the slope and a soft noise. The layers (matterTexture, scene's ground-matter.ts) turn
// flat in their smaller mip levels, so that what is too small to see fades without flicker.
const LOOK_MATTER = 2097152u;
const LOOK_DRIFTS = 4194304u;
const MATTERS = 6;
const SAND = 0;
const GRAVEL = 1;
const GRASS = 2;
const ROCK = 3;
const SNOW = 4;
const EARTH = 5;
const MATTER_SLOPE = 1.5; // the slope of a texel's full scale (ground-matter.ts)
const MATTER_DEPTH = -12.0; // the height under water at which it ends
// Elmos over which a layer repeats, close up and at normal height.
const CLOSE = array(170.0, 130.0, 100.0, 240.0, 260.0, 190.0);
const WIDE = array(610.0, 310.0, 330.0, 900.0, 940.0, 720.0);
const CLOSE_STRENGTH = array(0.8, 0.8, 0.7, 0.7, 0.5, 0.6);
const WIDE_STRENGTH = array(0.4, 0.55, 0.7, 0.35, 0.3, 0.35);
const WIDE_TURN = vec2f(0.83, 0.5577); // the wide layers lie turned, so that the two never fall together

struct Matter {
  bend: vec2f, // the slope along x and z
  shade: f32,  // brighter or darker than the map's colour, as a share of it
}

// How much is left for the matter beside the map's own detail normals, weighted as on the ground
// (cofac): the rougher a layer of them, the shorter the mean of its normals, its smallest mip level.
const OWN = vec2f(0.03, 0.11); // the roughness from which it gives way, and where it is down to LEFT
const LEFT = 0.5;
fn besideOwn(cofac: vec4f) -> f32 {
  if (ground.flags.y == 0u) { return 1.0; }
  let last = i32(textureNumLevels(splatNormals)) - 1;
  var rough = 0.0;
  for (var i = 0; i < 4; i++) {
    let mean = textureLoad(splatNormals, vec2i(0), i, last).xyz * 2.0 - 1.0;
    rough += cofac[i] * max(1.0 - length(mean), 0.0);
  }
  return mix(1.0, LEFT, smoothstep(OWN.x, OWN.y, rough));
}

// How much of it shows: none on cliffs (they have their own look), under water or from far off.
const MATTER_FAR = vec2f(6.0, 11.0); // elmos per pixel over which it ends
fn matterShown(height: f32, cliff: f32, footprint: f32, cofac: vec4f) -> f32 {
  if (!look(LOOK_MATTER | LOOK_DRIFTS)) { return 0.0; }
  return besideOwn(cofac) * (1.0 - cliff) * smoothstep(MATTER_DEPTH, 0.0, height) * (1.0 - smoothstep(MATTER_FAR.x, MATTER_FAR.y, footprint));
}

fn mapColour(uv: vec2f) -> vec3f {
  return textureSampleLevel(mapTexture, mapSampler, uv, 1.0).rgb;
}

// How much of each matter lies at a place, 1 together.
fn matterShares(uv: vec2f, world: vec2f, surface: vec3f) -> array<f32, 6> {
  let c = mapColour(uv);
  let top = max(max(c.r, max(c.g, c.b)), 0.02);
  let saturation = (top - min(c.r, min(c.g, c.b))) / top;
  let bright = dot(c, LUMA);
  let steep = smoothstep(0.3, 0.65, length(surface.xz) / max(surface.y, 0.05));
  let green = smoothstep(-0.1, 0.03, (c.g - c.r) / top) * smoothstep(0.02, 0.15, (c.g - c.b) / top) * smoothstep(0.25, 0.42, saturation);
  let pale = smoothstep(0.45, 0.62, bright) * (1.0 - smoothstep(0.12, 0.25, saturation)) * smoothstep(-0.1, -0.03, (c.b - c.r) / top);
  let shaded = smoothstep(0.36, 0.5, bright) * (1.0 - smoothstep(0.05, 0.1, saturation)); // snow in shade is an even grey
  let white = max(pale, shaded);
  let warm = smoothstep(0.2, 0.32, (c.r - c.b) / top) * smoothstep(0.26, 0.38, bright) * (1.0 - green);
  let turned = vec2f(world.x * 0.6 + world.y * 0.8, world.y * 0.6 - world.x * 0.8);
  let patches = 0.6 * softNoise(turned / 340.0) + 0.4 * softNoise(world / 130.0);
  let stony = 0.85 * smoothstep(0.12, 0.4, patches);
  let soft = min(green + white + warm, 1.0) * (1.0 - steep);
  let bare = max(1.0 - soft, 0.0);
  let rough = max(steep, smoothstep(0.0, -0.3, patches)); // rock that comes through
  var shares: array<f32, 6>;
  shares[SAND] = warm * (1.0 - steep) * (1.0 - stony);
  shares[GRASS] = green * (1.0 - steep) * (1.0 - 0.6 * stony);
  shares[SNOW] = white * (1.0 - steep) * (1.0 - 0.15 * stony);
  shares[ROCK] = bare * rough;
  shares[EARTH] = bare * (1.0 - rough) * (1.0 - stony);
  shares[GRAVEL] = max(1.0 - shares[SAND] - shares[GRASS] - shares[SNOW] - shares[ROCK] - shares[EARTH], 0.0);
  return shares;
}

// One matter around a place, its layer repeating over `size` elmos: slope, height and how far it stands out.
fn matterLayer(layer: i32, world: vec2f, dx: vec2f, dy: vec2f, size: f32) -> vec4f {
  return textureSampleGrad(matterTexture, repeatSampler, world / size, layer, dx / size, dy / size) * 2.0 - 1.0;
}

fn turnedBy(v: vec2f, turn: vec2f) -> vec2f {
  return vec2f(v.x * turn.x - v.y * turn.y, v.x * turn.y + v.y * turn.x);
}

// A place moved by up to `BENT` elmos, slowly over the map: ripples turn with it and no layer shows its repeats.
const BENT = 110.0;
fn bentPlace(p: Place) -> Place {
  let far = p.at.xz / 520.0;
  let by = BENT * vec2f(softNoise(far), softNoise(far.yx + 71.3));
  return Place(p.at + vec3f(by.x, 0.0, by.y), p.dx, p.dy);
}

fn matterSample(layer: i32, p: Place) -> vec4f {
  var sum = vec4f(0.0);
  if (look(LOOK_MATTER)) { sum += CLOSE_STRENGTH[layer] * matterLayer(layer, p.at.xz, p.dx.xz, p.dy.xz, CLOSE[layer]); }
  if (look(LOOK_DRIFTS)) {
    let wide = matterLayer(layer, turnedBy(p.at.xz, WIDE_TURN), turnedBy(p.dx.xz, WIDE_TURN), turnedBy(p.dy.xz, WIDE_TURN), WIDE[layer]);
    sum += WIDE_STRENGTH[layer] * vec4f(turnedBy(wide.xy, vec2f(WIDE_TURN.x, -WIDE_TURN.y)), wide.zw);
  }
  return sum;
}

// The matters at a place, the higher one over the lower where two meet.
const MEETING = 0.35;
fn matterAt(p: Place, uv: vec2f, surface: vec3f) -> Matter {
  let shares = matterShares(uv, p.at.xz, surface);
  let bent = bentPlace(p);
  var sum = vec4f(0.0);
  var most = 0.0;
  for (var i = 0; i < MATTERS; i++) {
    if (shares[i] < 0.04) { continue; }
    let texel = matterSample(i, bent);
    let weight = pow(shares[i], 2.0) * exp2(texel.z / MEETING);
    sum += weight * texel;
    most += weight;
  }
  let texel = sum / max(most, 1e-4);
  return Matter(texel.xy * MATTER_SLOPE, 0.4 * texel.w);
}
