// Smooth value noise in space, 0..1, one hill a unit; the hash has no sine, so that every GPU has
// the same pattern.
fn spaceCell(i: vec3f) -> f32 {
  var p = fract(i * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

fn spaceNoise(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let near = vec4f(spaceCell(i), spaceCell(i + vec3f(1.0, 0.0, 0.0)), spaceCell(i + vec3f(0.0, 1.0, 0.0)), spaceCell(i + vec3f(1.0, 1.0, 0.0)));
  let far = vec4f(spaceCell(i + vec3f(0.0, 0.0, 1.0)), spaceCell(i + vec3f(1.0, 0.0, 1.0)), spaceCell(i + vec3f(0.0, 1.0, 1.0)), spaceCell(i + 1.0));
  let layer = mix(near, far, u.z);
  let row = mix(layer.xy, layer.zw, u.y);
  return mix(row.x, row.y, u.x);
}

// Damaged units, as BAR's unit shader draws them (cus_gl4, its health texturing): patches of the unit
// turn to its faction's wreck, and its surface dents. BAR blends three wreck textures in; they are
// nearly black, dull and without lights or team colour, so soot in the shader takes their place. A
// trace of the panels stays in it, as in Cortex's and Legion's wrecks.

// A model instance's team, wear (0 as new to 2), pattern and unit's number (0 to 255) (unit-wear.ts teamAndWear).
struct Worn { team: u32, wear: f32, pattern: f32, unit: f32 }
fn wornTeam(code: f32) -> Worn {
  let bits = u32(code);
  return Worn(bits % 256u, f32((bits / 256u) % 256u) / 127.0, f32((bits / 65536u) % 64u) * 17.0, f32(bits / 65536u));
}

// How far a vertex at `at` of its piece is pushed in or out: at most a share of its distance from the
// piece's middle, or a small piece, which is one hill of the noise, would swell as a whole.
const DENT = 2.5; // elmos
const DENT_SHARE = 0.12;
fn dented(at: vec3f, worn: Worn) -> vec3f {
  if (worn.wear < 0.05 || dot(at, at) < 0.01) { return at; }
  let bump = spaceNoise(at * 0.1 + worn.pattern) * 2.0 - 1.0;
  let reach = min(DENT, DENT_SHARE * length(at));
  return at + normalize(at) * bump * reach * min(worn.wear * 0.8, 1.0);
}

// How much of the surface at `at` (0 to 0.8) is burnt.
fn burnt(at: vec3f, worn: vec2f) -> f32 {
  let resistance = 0.35 + 1.3 * spaceNoise(at * 0.1 + worn.y);
  return 0.8 * smoothstep(0.0, resistance, worn.x);
}

// How much of the team's colour shows through the soot: enough to tell whose a wreck of a unit is.
fn teamThroughSoot(burn: f32) -> f32 {
  return 1.0 - 0.5 * burn;
}

// A colour under soot.
fn sooty(base: vec3f, burn: f32) -> vec3f {
  let soot = 0.25 * dot(base, LUMA) + vec3f(0.024, 0.021, 0.018);
  return mix(base, soot, burn);
}

// Metal turns dull, and everything rougher.
fn burntSurface(other: vec3f, burn: f32) -> vec3f {
  return mix(other, vec3f(0.0, 0.25, 0.83), burn) + vec3f(0.0, 0.0, 0.5 * burn);
}
