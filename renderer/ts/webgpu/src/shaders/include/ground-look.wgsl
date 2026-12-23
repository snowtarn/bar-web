// Looks of the ground being tried out (Quality.look). The shader that includes this
// has groundForm (scene's ground-form.ts), lightSampler, mapTexture, mapSampler, tiles and ground.
const LOOK_FORM = 1u;
const LOOK_RELIEF = 2u;
const LOOK_VARIETY = 4u;
const LOOK_CLIFFS = 8u;
const CLIFF = vec2f(0.5, 0.8); // the normal's y from which a face is all cliff, and up to which it is none (60 and 37 degrees)

// How much of the ambient light (x) and of the sunlight (y) the ground's shape leaves at a point.
fn formLight(world: vec2f) -> vec2f {
  if (!look(LOOK_FORM)) { return vec2f(1.0); }
  let size = vec2f(textureDimensions(groundForm));
  let uv = (world / mapSize() * (size - 1.0) + 0.5) / size;
  let form = textureSampleLevel(groundForm, lightSampler, uv, 0.0).xy;
  let sky = mix(0.55, 1.0, pow(form.x, 2.0));
  let above = form.y * 2.0 - 1.0;
  let ridge = 1.05 + select(0.3, 0.18, above > 0.0) * above;
  return vec2f(sky, mix(1.0, sky, 0.6)) * ridge;
}

// The brightness of the tiles, `lod` levels down.
fn tileHeight(world: vec2f, lod: f32) -> f32 {
  let p = world / ground.pages.z;
  let page = clamp(floor(p), vec2f(0.0), ground.pages.xy - 1.0);
  return dot(textureSampleLevel(tiles, mapSampler, p - page, i32(page.y * ground.pages.x + page.x), lod).rgb, LUMA);
}

fn mapHeight(world: vec2f, lod: f32) -> f32 {
  return dot(textureSampleLevel(mapTexture, mapSampler, world / mapSize(), lod).rgb, LUMA);
}

// The slope from the heights east, west, south and north of a point, by their share of the mean.
fn slopeOf(h: vec4f) -> vec2f {
  return (h.xz - h.yw) / (0.25 * dot(h, vec4f(1.0)) + 0.04);
}

fn tileSlope(world: vec2f, reach: f32, lod: f32) -> vec2f {
  let x = vec2f(reach, 0.0);
  return slopeOf(vec4f(tileHeight(world + x, lod), tileHeight(world - x, lod), tileHeight(world + x.yx, lod), tileHeight(world - x.yx, lod)));
}

fn mapSlope(world: vec2f, reach: f32, lod: f32) -> vec2f {
  let x = vec2f(reach, 0.0);
  return slopeOf(vec4f(mapHeight(world + x, lod), mapHeight(world - x, lod), mapHeight(world + x.yx, lod), mapHeight(world - x.yx, lod)));
}

// A relief whose height is the brightness of the map's own picture, at three sizes fixed on the
// ground (so that it stays put while zooming); each goes where it would be smaller than some pixels.
fn relief(normal: vec3f, world: vec2f, footprint: f32) -> vec3f {
  let shown = 1.0 - smoothstep(vec2f(1.5, 5.0), vec2f(4.0, 12.0), vec2f(footprint));
  let slope = 0.9 * shown.x * tileSlope(world, 5.0, 2.0) + 1.35 * shown.y * tileSlope(world, 16.0, 3.0) + 0.6 * mapSlope(world, 48.0, 1.5);
  let bounded = 0.75 * slope / (1.0 + length(slope)); // edges in the picture are not cliffs
  return normalize(normal - vec3f(bounded.x, 0.0, bounded.y));
}

fn hash(p: vec2f) -> f32 {
  let q = vec2u(vec2i(p) + 32768);
  var h = q.x * 374761393u + q.y * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return f32((h ^ (h >> 16u)) & 0xffffu) / 65535.0;
}

// Smooth noise, -1 to 1.
fn softNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), u.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), u.x), u.y) * 2.0 - 1.0;
}

// The map's own patches with more contrast, and soft ones where it has none.
fn variety(uv: vec2f, world: vec2f) -> vec3f {
  let near = textureSampleLevel(mapTexture, mapSampler, uv, 1.0).rgb;
  let around = textureSampleLevel(mapTexture, mapSampler, uv, 5.0).rgb;
  let own = pow(clamp((dot(near, LUMA) + 0.04) / (dot(around, LUMA) + 0.04), 0.6, 1.25), 0.6);
  let turned = vec2f(world.x * 0.8 - world.y * 0.6, world.x * 0.6 + world.y * 0.8);
  let large = softNoise(turned / 900.0) * 0.6 + softNoise(turned / 370.0) * 0.4;
  let small = softNoise(world / 140.0) * 0.6 + softNoise(turned / 55.0) * 0.4;
  let warm = softNoise(world / 620.0 + 40.0);
  let gain = own * (1.0 + 0.16 * large + 0.12 * small) * (1.0 + 0.05 * warm * vec3f(1.0, 0.1, -1.0));
  let room = 1.0 - smoothstep(0.3, 0.55, dot(around, LUMA)); // bright ground gets no brighter
  return min(gain, mix(vec3f(1.0), gain, room));
}

// A place on the ground with its screen derivatives, for samples that are taken only on cliffs.
struct Place {
  at: vec3f,
  dx: vec3f,
  dy: vec3f,
}

// How much of a cliff the ground is, 0 to 1.
fn cliffAt(surface: vec3f) -> f32 {
  if (!look(LOOK_CLIFFS) || ground.flags.y == 0u) { return 0.0; } // without detail normals there is nothing to draw on it
  return 1.0 - smoothstep(CLIFF.x, CLIFF.y, surface.y);
}

// The shares of the two views from the side: along x (its plane is z and height), along z (x and height).
fn sideShares(surface: vec3f) -> vec2f {
  let w = pow(abs(surface.xz), vec2f(4.0));
  return w / max(w.x + w.y, 1e-6);
}

// The detail normals seen along one side axis, weighted as on the ground (cofac): at the ground's
// own size, and larger for the slabs of rock that show from afar.
const SLABS = 0.27;
fn sideSplat(uv: vec2f, dx: vec2f, dy: vec2f, cofac: vec4f) -> vec4f {
  var sum = vec4f(0.0);
  for (var i = 0; i < 4; i++) {
    let k = ground.splatScales[i];
    if (cofac[i] > 0.02) {
      let small = textureSampleGrad(splatNormals, repeatSampler, uv * k, i, dx * k, dy * k) * 2.0 - 1.0;
      let l = k * SLABS;
      let large = textureSampleGrad(splatNormals, repeatSampler, uv * l, i, dx * l, dy * l) * 2.0 - 1.0;
      sum += cofac[i] * (0.35 * small + 0.65 * large) * vec4f(2.4, 2.4, 1.0, 1.0);
    }
  }
  return sum;
}

// A cliff's detail from the map's own detail textures: the normal (xyz) and the brightness (w).
fn cliffDetail(p: Place, surface: vec3f, cofac: vec4f) -> vec4f {
  let share = sideShares(surface);
  var bend = vec3f(0.0);
  var bright = 0.0;
  if (share.x > 0.03) {
    let s = sideSplat(p.at.zy, p.dx.zy, p.dy.zy, cofac);
    bend += share.x * vec3f(0.0, s.y, s.x) / max(s.z, 0.2);
    bright += share.x * s.w;
  }
  if (share.y > 0.03) {
    let s = sideSplat(p.at.xy, p.dx.xy, p.dy.xy, cofac);
    bend += share.y * vec3f(s.x, s.y, 0.0) / max(s.z, 0.2);
    bright += share.y * s.w;
  }
  return vec4f(normalize(surface + bend * min(1.0, dot(cofac, vec4f(1.0)))), clamp(bright, -1.0, 1.0));
}

// The light of the sky on a cliff's detail, against that on the plain face: what gives it shape in the shade.
fn cliffSky(normal: vec3f, surface: vec3f, cliff: f32) -> f32 {
  return mix(1.0, clamp((0.45 + normal.y) / (0.45 + surface.y), 0.45, 1.7), cliff);
}

// The tile colour without the detail that a cliff stretches.
fn softTile(world: vec2f) -> vec3f {
  let p = world / ground.pages.z;
  let page = clamp(floor(p), vec2f(0.0), ground.pages.xy - 1.0);
  return textureSampleLevel(tiles, mapSampler, p - page, i32(page.y * ground.pages.x + page.x), 3.0).rgb;
}
