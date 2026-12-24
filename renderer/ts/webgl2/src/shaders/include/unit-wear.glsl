// Damaged units (webgpu's include/unit-wear.wgsl).

// Smooth value noise in space, 0..1, one hill a unit; the hash has no sine, so that every GPU has
// the same pattern.
float spaceCell(vec3 i) {
  vec3 p = fract(i * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float spaceNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  vec4 near = vec4(spaceCell(i), spaceCell(i + vec3(1.0, 0.0, 0.0)), spaceCell(i + vec3(0.0, 1.0, 0.0)), spaceCell(i + vec3(1.0, 1.0, 0.0)));
  vec4 far = vec4(spaceCell(i + vec3(0.0, 0.0, 1.0)), spaceCell(i + vec3(1.0, 0.0, 1.0)), spaceCell(i + vec3(0.0, 1.0, 1.0)), spaceCell(i + 1.0));
  vec4 layer = mix(near, far, u.z);
  vec2 row = mix(layer.xy, layer.zw, u.y);
  return mix(row.x, row.y, u.x);
}

// Damaged units, as BAR's unit shader draws them (cus_gl4, its health texturing): patches of the unit
// turn to its faction's wreck, and its surface dents. BAR blends three wreck textures in; they are
// nearly black, dull and without lights or team colour, so soot in the shader takes their place. A
// trace of the panels stays in it, as in Cortex's and Legion's wrecks.

// A model instance's team, wear (0 as new to 2), pattern and unit's number (0 to 255) (unit-wear.ts teamWearAndUnit).
struct Worn {
  uint team;
  float wear;
  float pattern;
  float unit;
};
Worn wornTeam(float code) {
  uint bits = uint(code);
  return Worn(bits % 256u, float((bits / 256u) % 256u) / 127.0, float((bits / 65536u) % 64u) * 17.0, float(bits / 65536u));
}

// How far a vertex at `at` of the model is pushed in or out.
const float DENT = 2.5; // elmos
const float DENT_SHARE = 0.12;
vec3 dented(vec3 at, Worn worn) {
  if (worn.wear < 0.05 || dot(at, at) < 0.01) { return at; }
  float bump = spaceNoise(at * 0.1 + worn.pattern) * 2.0 - 1.0;
  float reach = min(DENT, DENT_SHARE * length(at));
  return at + normalize(at) * bump * reach * min(worn.wear * 0.8, 1.0);
}

// How much of the surface at `at` (0 to 0.8) is burnt.
float burnt(vec3 at, vec2 worn) {
  float resistance = 0.35 + 1.3 * spaceNoise(at * 0.1 + worn.y);
  return 0.8 * smoothstep(0.0, resistance, worn.x);
}

// How much of the team's colour shows through the soot: enough to tell whose a wreck of a unit is.
float teamThroughSoot(float burn) {
  return 1.0 - 0.5 * burn;
}

// A colour under soot.
vec3 sooty(vec3 base, float burn) {
  vec3 soot = 0.25 * dot(base, LUMA) + vec3(0.024, 0.021, 0.018);
  return mix(base, soot, burn);
}

// Metal turns dull, and everything rougher.
vec3 burntSurface(vec3 other, float burn) {
  return mix(other, vec3(0.0, 0.25, 0.83), burn) + vec3(0.0, 0.0, 0.5 * burn);
}
