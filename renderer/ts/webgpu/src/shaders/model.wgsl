// Unit models in their static pose, instanced per unit definition: vertices from
// the model's buffer (model space, pieces at rest), the instance's place,
// heading, team and fade from a storage buffer. Shaded with BAR's convention for
// its two unit textures (docs/renderer.md):
//   tex1: rgb colour, a team colour mask (the colour is mixed towards the team's
//         colour by a);
//   tex2: r self-illumination, g reflectivity (specular strength and mirror
//         reflection, as in the engine's ModelFragProgGL4; BAR's own shader reads
//         it as metalness), b roughness (BAR only; unused here), a alpha test
//         (drawn where a >= 0.5).
// The engine flips DDS images vertically on load and the models' texture
// coordinates expect that, so v is flipped here; decoded TGA and PNG images
// are flipped on upload to match. BAR bakes ambient occlusion into the
// fraction of u (u * 16384); it is applied as BAR's vertex AO option does, which
// its unit bins have and its feature bins do not (in a feature's u it is noise).
#include "include/frame.wgsl"

// Features are drawn by the same shader with FEATURES set: their own pixel
// class, never under construction.
override FEATURES: bool = false;
// A building being placed (a ghost): the model translucent and tinted as the engine's build
// preview draws it (CGuiHandler::DrawMapStuff: glColor 0.7 1 1 0.4 where the place is free,
// 1 0.5 0.5 0.4 where it is not). The instance's build float is 1 where it is blocked, 2 for a
// building queued by a selected unit (DrawBuildIcons: 0.9 0.9 0.9 0.3), and from CLOAKED a cloaked
// unit: CLOAKED + how far it is.
override GHOST: bool = false;
const GHOST_FREE = vec4f(0.7, 1.0, 1.0, 0.4);
const GHOST_BLOCKED = vec4f(1.0, 0.5, 0.5, 0.4);
const GHOST_QUEUED = vec4f(0.9, 0.9, 0.9, 0.3);
const CLOAKED = 3.0;
// x y z team (and wear, unit-wear.ts), orientation (quaternion), fade cut pieces built (unit-batches.ts)
@group(0) @binding(1) var<storage, read> units: array<vec4f>;
@group(0) @binding(2) var<storage, read> teams: array<vec4f>;
// Per piece, model space: previous rotation (quaternion), translation (w: 1 if
// hidden), current rotation, translation (passes/palette.ts).
@group(0) @binding(3) var<storage, read> pieces: array<vec4f>;
@group(1) @binding(0) var tex1: texture_2d<f32>;
@group(1) @binding(1) var tex2: texture_2d<f32>;
@group(1) @binding(2) var modelSampler: sampler;
@group(1) @binding(3) var normalTex: texture_2d<f32>; // tangent space; flat when the model has none
// BAR's fixed feature surface (feature-surface.ts): emission, metalness,
// roughness used in place of tex2's when w is 1 (tex2's alpha still tests).
@group(1) @binding(4) var<uniform> surface: vec4f;

@group(0) @binding(4) var shadowMap: texture_depth_2d;
@group(0) @binding(5) var shadowSampler: sampler_comparison;
@group(0) @binding(6) var lightColours: texture_2d<f32>;
@group(0) @binding(7) var lightPlaces: texture_2d<f32>;
@group(0) @binding(8) var lightSampler: sampler;
@group(0) @binding(9) var groundShade: texture_2d<f32>;
@group(0) @binding(10) var groundPicture: texture_2d<f32>;
@group(0) @binding(11) var noiseVolume: texture_3d<f32>; // scene noise-volume.ts
@group(0) @binding(12) var noiseSampler: sampler;
@group(0) @binding(13) var shadowRange: texture_2d<f32>; // shadow-range.wgsl
#include "include/light-falloff.wgsl"
#include "include/lights-at.wgsl"
#include "include/sunlight.wgsl"
#include "include/unit-states.wgsl"
#include "include/unit-wear.wgsl"
#include "include/unit-ground.wgsl"
#include "include/unit-variety.wgsl"
#include "include/build-grid.wgsl"

// A normal map's normal in world space, in the frame its texture
// coordinates make on the surface (the cotangent frame, from the derivatives
// of the world position and texture coordinates: no tangents in the vertices).
fn mappedNormal(n: vec3f, dp: mat2x3f, duv: mat2x2f, texel: vec3f) -> vec3f {
  let dp2perp = cross(dp[1], n);
  let dp1perp = cross(n, dp[0]);
  let t = dp2perp * duv[0].x + dp1perp * duv[1].x;
  let b = dp2perp * duv[0].y + dp1perp * duv[1].y;
  let scale = inverseSqrt(max(max(dot(t, t), dot(b, b)), 1e-20));
  let local = texel * 2.0 - 1.0;
  return normalize(t * scale * local.x + b * scale * local.y + n * local.z);
}

// The surface's normal: from the normal map where the preset has them. Without, nothing is read.
fn shadingNormal(facing: vec3f, in: Out) -> vec3f {
  if (!effect(FX_NORMAL_MAPS)) { return facing; }
  let dp = mat2x3f(dpdx(in.world), dpdy(in.world));
  let duv = mat2x2f(dpdx(in.uv), dpdy(in.uv));
  return mappedNormal(facing, dp, duv, textureSample(normalTex, modelSampler, in.uv).xyz);
}

// How BAR shades its units (its cus_gl4 unit shader, metallic
// workflow): tex2 is r emission, g metalness, b roughness; a metal reflects in
// its own colour (F0 = albedo) and has no diffuse light, anything else
// reflects 4 % untinted; the sun's highlight is a GGX lobe in the brighter of
// the sun's specular and diffuse colours; ambient light is 77 % of the map's
// unit ambient; the environment's reflection fades with roughness; then BAR's
// tone curve and its brightness factor (1.5; 1.3 for features). Without the engine's sky cube map
// the environment is a fixed sky above and ground below, blurred by roughness.
const MIN_ROUGHNESS = 0.04;
const ENV_AMBIENT = 0.23; // BAR's pbrParams[5]: the share of ambient light the environment replaces
const BRIGHTNESS = 1.5;   // BAR's brightnessFactor for units
const FEATURE_BRIGHTNESS = 1.3; // and for features
const LIGHTS_ON_MODELS = 1.6; // BAR's deferred lights are stronger on models (its modelfactor)
const ENV_ZENITH = vec3f(0.70, 0.66, 0.58);
const ENV_HORIZON = vec3f(0.62, 0.58, 0.50);
const ENV_GROUND = vec3f(0.30, 0.27, 0.22);

// A brighter sky over a darker ground, for units that stand out: metal shows its shape.
const BRIGHT_ZENITH = vec3f(1.10, 1.14, 1.22);
const BRIGHT_HORIZON = vec3f(0.74, 0.72, 0.68);
const BRIGHT_GROUND = vec3f(0.16, 0.14, 0.12);
fn brightEnvironment(r: vec3f, roughness: f32) -> vec3f {
  let sky = mix(BRIGHT_HORIZON, BRIGHT_ZENITH, smoothstep(0.0, 0.7, r.y));
  let sharp = select(mix(BRIGHT_HORIZON, BRIGHT_GROUND, smoothstep(0.0, 0.3, -r.y)), sky, r.y >= 0.0);
  return mix(sharp, (BRIGHT_ZENITH + BRIGHT_HORIZON + BRIGHT_GROUND) / 3.0, roughness);
}

// What a unit's top shows brighter than its sides, the sky's light along its outline, and its
// team's colour glowing a little; bright places roll off below white.
const RIM = 0.35;
const TEAM_GLOW = 0.14;
fn standingOut(colour: vec3f, team: vec3f, mask: f32, n: vec3f, v: vec3f) -> vec3f {
  if (FEATURES || !look(LOOK_UNITS)) { return colour; }
  let up = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
  let shaped = colour * mix(0.62, 1.22, up * up) + team * mask * mask * TEAM_GLOW;
  let rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0) * up * RIM * vec3f(0.80, 0.95, 1.15);
  return shoulder(shaped + rim);
}

// Models have a tone curve of their own: they take half the map's.
fn hazedModel(colour: vec3f, p: vec3f) -> vec3f {
  return mix(mix(colour, toned(colour), 0.5), HAZE_COLOUR, hazeAt(p));
}

// As it is up to 0.7, then slower towards 1, in its own hue: an orange stays an orange.
fn shoulder(c: vec3f) -> vec3f {
  let peak = max(c.r, max(c.g, c.b));
  if (peak <= 0.7) { return c; }
  let over = peak - 0.7;
  return c * (0.7 + 0.3 * over / (over + 0.3)) / peak;
}

// Units take half of the light's tints: their teams' colours stay what they are.
fn unitTint(tint: vec3f) -> vec3f {
  return select(mix(vec3f(1.0), tint, 0.5), tint, FEATURES);
}

fn environment(r: vec3f, roughness: f32) -> vec3f {
  if (!FEATURES && look(LOOK_UNITS)) { return brightEnvironment(r, roughness); }
  let sharp = select(mix(ENV_HORIZON, ENV_GROUND, smoothstep(0.0, 0.4, -r.y)), mix(ENV_HORIZON, ENV_ZENITH, smoothstep(0.0, 0.8, r.y)), r.y >= 0.0);
  return mix(sharp, (ENV_ZENITH + ENV_HORIZON + ENV_GROUND) / 3.0, roughness);
}

// Karis's analytic fit of the split-sum BRDF table (BAR reads it from brdfLUT).
fn envBrdf(nDotV: f32, roughness: f32) -> vec2f {
  let r = roughness * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
  let a004 = min(r.x * r.x, exp2(-9.28 * nDotV)) * r.x + r.y;
  return vec2f(-1.04, 1.04) * a004 + r.zw;
}

fn barTone(x: vec3f) -> vec3f {
  let c = max(x, vec3f(0.0));
  return (c * (4.85 * c + 0.85)) / (c * (3.5 * c + 0.85) + 1.0) * select(BRIGHTNESS, FEATURE_BRIGHTNESS, FEATURES);
}

// sunlight: how much of it no shadow holds back.
fn barShading(albedo: vec3f, other: vec3f, n: vec3f, v: vec3f, ao: f32, sunlight: f32, near: Around) -> vec3f {
  let metal = clamp(other.g, 0.0, 1.0);
  let roughness = clamp(other.b, MIN_ROUGHNESS, 1.0);
  let r2 = roughness * roughness;
  let r4 = r2 * r2;
  let l = frame.sun.xyz;
  let h = normalize(l + v);
  let nDotLu = dot(n, l);
  let nDotL = clamp(nDotLu, 0.0, 1.0);
  let nDotH = clamp(dot(n, h), 0.0, 1.0);
  let nDotV = clamp(dot(n, v), 1e-4, 1.0);
  let vDotH = clamp(dot(v, h), 0.0, 1.0);
  let shadow = sunlight * smoothstep(0.0, 0.35, nDotLu); // BAR's normal-based shadowing
  let f0 = mix(vec3f(0.04), albedo, metal);
  let f90 = vec3f(clamp(max(f0.r, max(f0.g, f0.b)) * 50.0, 0.0, 1.0));
  let brdf = envBrdf(nDotV, roughness);
  let compensation = clamp(1.0 + f0 * (1.0 / max(brdf.x, 1e-4) - 1.0), vec3f(1.0), vec3f(2.0));
  // the sun
  let fresnel = f0 + (f90 - f0) * pow(1.0 - vDotH, 5.0);
  let ggxV = nDotL * (nDotV * (1.0 - r2) + r2);
  let ggxL = nDotV * (nDotL * (1.0 - r2) + r2);
  let visibility = 0.5 / max(ggxV + ggxL, 1e-5);
  let d = (nDotH * r4 - nDotH) * nDotH + 1.0;
  let distribution = r4 / (d * d);
  let diffuseSun = frame.modelDiffuse.rgb;
  let specularSun = frame.modelSpecular.rgb;
  let sun = select(specularSun, diffuseSun, dot(diffuseSun, LUMA) >= dot(specularSun, LUMA)) * groundedTint(unitTint(sunTint(sunlight)), sunTint(sunlight), near);
  let highlight = fresnel * visibility * distribution * sun * nDotL * shadow * compensation;
  let direct = sun * ((1.0 - fresnel) * (1.0 - metal) * albedo) * nDotL * shadow + highlight;
  // ambient and the environment
  let fresnelAmbient = f0 + (max(f90 - vec3f(roughness), f0) - f0) * pow(1.0 - nDotV, 5.0);
  let kD = (1.0 - fresnelAmbient) * (1.0 - metal);
  let plain = frame.modelAmbient.rgb * (1.0 - ENV_AMBIENT);
  let ambient = groundedAmbient(plain * skyLight(n) * unitTint(ambientTint()), plain * SKY_ABOVE * ambientTint(), n, near);
  let rv = mix(reflect(-v, n), n, r4);
  let reflection = groundedReflection(environment(rv, roughness), rv, roughness, near) * (1.0 - roughness);
  let specularAo = clamp(pow(nDotV + ao, exp2(-16.0 * r2 - 1.0)) - 1.0 + ao, 0.0, 1.0);
  let environmentLight = reflection * (f0 * brdf.x + f90 * brdf.y) * specularAo * compensation;
  let colour = kD * ambient * albedo * ao + environmentLight + direct + other.r * albedo;
  return barTone(colour);
}

// The engine lights what flies by its plain shader, not as BAR's metal: brighter, so that a rocket's
// body stands out from the ground.
const SHOT_BRIGHTNESS = 0.8;
fn shotShading(lit: vec3f, albedo: vec3f, nDotL: f32, sunlight: f32) -> vec3f {
  return max(lit, albedo * (frame.modelAmbient.rgb + frame.modelDiffuse.rgb * nDotL * sunlight) * SHOT_BRIGHTNESS);
}

struct In {
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) piece: u32,
}

struct Out {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) @interpolate(flat) team: u32,
  @location(4) @interpolate(flat) fade: f32,
  @location(5) ao: f32,
  @location(6) @interpolate(flat) drawHeight: f32, // UNCUT: built; below 0: built, and how high the model is
  @location(7) model: vec3f, // the vertex's place in the model (posed)
  @location(8) @interpolate(flat) built: f32, // unit-batches.ts unitLook; below 0: a shot
  @location(9) rest: vec3f, // the vertex's place in the model at rest
  @location(10) @interpolate(flat) worn: vec2f, // its wear and pattern
  @location(11) @interpolate(flat) unit: f32, // its number (unit-variety)
  @location(12) restNormal: vec3f, // the vertex's normal in its piece
  @location(13) @interpolate(flat) turn: vec4f, // from its piece to the world
}

// A unit under construction, after BAR's unit shader (cus_gl4.frag.glsl,
// "Under Construction effect"): the whole model is drawn from the start; by the
// fragment's height h in the model (0 at the bottom, 1 at its draw height) and
// four levels that rise with build progress p (p^3, p^1.5, p^0.7, p^0.35): below
// the first it is the finished unit, above the second it turns into its team
// colour pulsing, above the third it is team colour lit, above the fourth a
// team-coloured frame with flat light; bright lines mark the four levels. BAR
// draws that frame translucent (alpha at least 0.4); here it is opaque and as
// much darker (the pipeline does not blend models), so that the unit's outline
// is the engine's. The grid's lines pulse (BAR blooms them); its bloom is left out.
const NANO_LINE = 100.0; // a level line is 1/100 of the model high
fn nanoframe(lit: vec3f, team: vec3f, h: f32, p: f32, nDotL: f32, place: vec3f, line: f32) -> vec3f {
  let levels = wavering(pow(vec4f(p), vec4f(3.0, 1.5, 0.7, 0.35)), place, p);
  let beat = 0.5 + 0.5 * sin(frame.shots.x * 0.15);
  let pulse = mix(team, team * 1.78, beat);
  var colour = lit;
  if (h > levels.y) { colour = mix(colour, pulse, smoothstep(levels.y, levels.z, h)); }
  if (h > levels.z) { colour = pulse * clamp(nDotL, 0.3, 1.0); }
  if (h > levels.w) {
    let top = smoothstep(levels.w, 1.0, h);
    let alpha = max(0.4, max(p, 1.0 - top));
    colour = pulse * (0.3 + 0.7 * clamp(nDotL * 0.5 + 0.5, top * 0.2, 1.0)) * alpha;
  }
  colour = mix(colour, pulse * (1.0 + 0.4 * beat), line * unfinished(p));
  let lines = clamp(1.0 - NANO_LINE * abs(levels - vec4f(h)), vec4f(0.0), vec4f(1.0));
  return colour + vec3f(dot(lines, vec4f(1.0)));
}

// Where a vertex is: its piece between its previous and current pose (the short way round), its
// model turned and placed.
struct Posed {
  world: vec3f,
  model: vec3f, // in the model
  turn: vec4f,  // the piece's
  shown: bool,
}

fn posed(vertex: In, instance: u32) -> Posed {
  let extra = units[instance * 3u + 2u];
  let p = (u32(extra.z) + vertex.piece) * 4u;
  let q0 = pieces[p];
  let q1 = pieces[p + 2u];
  let a = frame.pieces.x;
  let q = normalize(mix(select(q0, -q0, dot(q0, q1) < 0.0), q1, a));
  let at = dented(vertex.position, wornTeam(units[instance * 3u].w));
  let model = (rotateBy(q, at) + mix(pieces[p + 1u].xyz, pieces[p + 3u].xyz, a)) * modelScale(extra.w);
  let world = units[instance * 3u].xyz + rotateBy(units[instance * 3u + 1u], model);
  return Posed(world, model, q, pieces[p + 3u].w <= 0.5);
}

// One rotation after another: `first`, then `then`.
fn turnedBy(then: vec4f, first: vec4f) -> vec4f {
  return vec4f(then.w * first.xyz + first.w * then.xyz + cross(then.xyz, first.xyz), then.w * first.w - dot(then.xyz, first.xyz));
}

// Where a fragment is on its unit, for the looks that make units differ.
fn spotOf(in: Out, luma: f32, ground: vec3f) -> Spot {
  let around = dot(textureSampleBias(tex1, modelSampler, in.uv, 3.0).rgb, LUMA);
  let normal = normalize(select(vec3f(0.0, 1.0, 0.0), in.restNormal, dot(in.restNormal, in.restNormal) > 0.0));
  let pixel = length(fwidth(in.rest)) * 0.6;
  let tall = select(UNKNOWN_HEIGHT, -in.drawHeight, in.drawHeight < 0.0);
  let at = plane(in.rest, normal);
  return Spot(in.rest, normal, in.model.y, luma, 1.0 - in.ao, luma - around, in.unit, pixel, ground, tall, unitDice(in.unit), at, plateAt(at, in.unit));
}

const HIDDEN = vec4f(0.0, 0.0, -1.0, 1.0); // outside the clip volume

@vertex fn vs(vertex: In, @builtin(instance_index) instance: u32) -> Out {
  let place = units[instance * 3u];
  let turn = units[instance * 3u + 1u];
  let extra = units[instance * 3u + 2u];
  let at = posed(vertex, instance);
  var out: Out;
  out.position = select(HIDDEN, frame.viewProjection * vec4f(at.world, 1.0), at.shown);
  out.world = at.world;
  out.normal = rotateBy(turn, rotateBy(at.turn, vertex.normal));
  out.uv = vec2f(vertex.uv.x, 1.0 - vertex.uv.y);
  let worn = wornTeam(place.w);
  out.team = worn.team;
  out.worn = vec2f(worn.wear, worn.pattern);
  out.rest = vertex.position;
  out.unit = worn.unit;
  out.restNormal = vertex.normal;
  out.turn = turnedBy(turn, at.turn);
  out.fade = extra.x;
  out.drawHeight = extra.y;
  out.built = extra.w;
  out.model = at.model;
  out.ao = select(clamp(fract(vertex.uv.x * 16384.0), 0.1, 1.0), 1.0, FEATURES);
  return out;
}

// BAR's tree randomization also scales each tree by 0.9 to 1.1 by its id
// (\`extra.w\`, a feature instance's float 11); units and other features keep their size.
fn modelScale(id: f32) -> f32 {
  if (!FEATURES || surface.w < 0.5) { return 1.0; }
  return fract(id * 0.01) * 0.2 + 0.9;
}

// BAR's tree randomization: each tree's colour brightened by its own amount
// (from its id), in proportion to how saturated the colour is (grey bark and
// rocks hardly change). Features with BAR's fixed surface; \`id\` is the
// feature's id (a feature instance's float 11).
fn treeLuma(c: vec3f, id: f32) -> vec3f {
  let saturation = clamp(dot(abs(c - c.gbr), vec3f(1.0)), 0.0, 1.0);
  return fract(id * vec3f(0.01, 0.013, 0.017) - 0.5) * saturation + 1.0;
}

// The shadow map: the models seen from the sun, their see-through texels left out.
struct ShadowOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn vsShadow(vertex: In, @builtin(instance_index) instance: u32) -> ShadowOut {
  let at = posed(vertex, instance);
  let position = select(HIDDEN, frame.shadow * vec4f(at.world, 1.0), at.shown);
  return ShadowOut(position, vec2f(vertex.uv.x, 1.0 - vertex.uv.y));
}

@fragment fn fsShadow(in: ShadowOut) {
  if (textureSample(tex2, modelSampler, in.uv).a < 0.5) { discard; }
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let colour = textureSample(tex1, modelSampler, in.uv);
  let other = textureSample(tex2, modelSampler, in.uv);
  let threshold = dither(in.position.xy);
  // a fade above 1: only where a model of the fade - 1 is not (level-blends.ts)
  let shown = select((threshold < in.fade), (threshold >= in.fade - 1.0), (in.fade > 1.0));
  if (!shown || other.a < 0.5) { discard; }
  return surfaceColour(in, colour, other);
}

// Models without holes, wholly shown: with no discard in it the GPU shades only what is in front.
@fragment fn fsWhole(in: Out) -> @location(0) vec4f {
  return surfaceColour(in, textureSample(tex1, modelSampler, in.uv), textureSample(tex2, modelSampler, in.uv));
}

fn surfaceColour(in: Out, colour: vec4f, other: vec4f) -> vec4f {
  let building = in.drawHeight >= 0.0 && in.drawHeight < 1e8;
  if (frame.mode.x == 1u) {
    let kind = select(CLASS_MODEL, CLASS_FEATURE, FEATURES);
    return vec4f(f32(kind) / 255.0, f32(in.team) / 255.0, select(colour.a, 0.0, building), 1.0);
  }
  var base = colour.rgb;
  if (FEATURES && surface.w > 0.5) { base = base * treeLuma(base, in.built); }
  var mask = colour.a;
  var material = select(other.rgb, surface.xyz, surface.w > 0.5);
  if (in.worn.x > 0.0) {
    let burn = burnt(in.rest, in.worn) * (1.0 - 0.9 * other.r); // its lights stay
    base = sooty(base, burn);
    mask *= teamThroughSoot(burn);
    material = burntSurface(material, burn);
  }
  let facing = normalize(select(vec3f(0.0, 1.0, 0.0), in.normal, dot(in.normal, in.normal) > 0.0));
  var n = shadingNormal(facing, in);
  let ground = groundUnder(in.world);
  if (!FEATURES && look(LOOK_VARIETY)) {
    let spot = spotOf(in, dot(colour.rgb, LUMA), ground);
    let paint = varied(Paint(base, material, spot.normal), spot, in.worn.x, mask);
    if (in.built >= 0.0) { // a shot is new: no rust, no dust
      base = paint.base;
      material = paint.material;
      n = normalize(n + rotateBy(in.turn, paint.normal - spot.normal));
    }
  }
  let albedo = mix(base, teams[in.team].rgb, mask);
  let perPixel = fwidth(in.world); // here, not where it is used: only some units are being built
  let v = normalize(frame.eye.xyz - in.world);
  let nDotL = clamp(dot(n, frame.sun.xyz), 0.0, 1.0);
  let sunlight = sunlightAt(in.world, facing);
  let near = around(ground, mask, n, sunlight);
  var lit = barShading(albedo, material, n, v, in.ao * footShade(in.model.y), sunlight, near);
  lit = groundedRange(standingOut(lit, teams[in.team].rgb, mask, n, v), near);
  if (!FEATURES && in.built < 0.0) { lit = shotShading(lit, albedo, nDotL, sunlight); }
  if (!GHOST) { lit += lightsAt(in.world, n, albedo) * LIGHTS_ON_MODELS; }
  if (GHOST && in.built > CLOAKED) {
    let look = cloaked(lit, teams[in.team].rgb, in.model, clamp(dot(n, v), 0.0, 1.0), in.built - CLOAKED);
    return vec4f(hazedModel(look.rgb, in.world), look.a);
  }
  if (GHOST) {
    var tint = select(GHOST_FREE, GHOST_BLOCKED, in.built > 0.5);
    tint = select(tint, GHOST_QUEUED, in.built > 1.5);
    return vec4f(hazedModel(lit, in.world) * tint.rgb, tint.a);
  }
  if (building) {
    let h = clamp(in.model.y / in.drawHeight, 0.0, 1.0);
    let line = gridLine(in.world, perPixel);
    let built = nanoframe(lit, teams[in.team].rgb, h, clamp(in.built, 0.0, 1.0), nDotL, in.model, line);
    return vec4f(hazedModel(built, in.world), 1.0);
  }
  if (!FEATURES && in.built > 1.0) {
    return vec4f(hazedModel(paralysed(lit, in.model, in.built - 1.0), in.world), 1.0);
  }
  return vec4f(hazedModel(lit, in.world), 1.0);
}
