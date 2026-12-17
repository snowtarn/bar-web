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
// building queued by a selected unit (DrawBuildIcons: 0.9 0.9 0.9 0.3).
override GHOST: bool = false;
const GHOST_FREE = vec4f(0.7, 1.0, 1.0, 0.4);
const GHOST_BLOCKED = vec4f(1.0, 0.5, 0.5, 0.4);
const GHOST_QUEUED = vec4f(0.9, 0.9, 0.9, 0.3);
// x y z team, orientation (quaternion), fade cut pieces built (unit-batches.ts)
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
const ENV_ZENITH = vec3f(0.70, 0.66, 0.58);
const ENV_HORIZON = vec3f(0.62, 0.58, 0.50);
const ENV_GROUND = vec3f(0.30, 0.27, 0.22);

fn environment(r: vec3f, roughness: f32) -> vec3f {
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

fn barShading(albedo: vec3f, other: vec3f, n: vec3f, v: vec3f, ao: f32) -> vec3f {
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
  let shadow = smoothstep(0.0, 0.35, nDotLu); // BAR's normal-based shadowing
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
  let sun = select(specularSun, diffuseSun, dot(diffuseSun, LUMA) >= dot(specularSun, LUMA));
  let highlight = fresnel * visibility * distribution * sun * nDotL * shadow * compensation;
  let direct = sun * ((1.0 - fresnel) * (1.0 - metal) * albedo) * nDotL * shadow + highlight;
  // ambient and the environment
  let fresnelAmbient = f0 + (max(f90 - vec3f(roughness), f0) - f0) * pow(1.0 - nDotV, 5.0);
  let kD = (1.0 - fresnelAmbient) * (1.0 - metal);
  let ambient = frame.modelAmbient.rgb * (1.0 - ENV_AMBIENT) * skyLight(n);
  let rv = mix(reflect(-v, n), n, r4);
  let reflection = environment(rv, roughness) * (1.0 - roughness);
  let specularAo = clamp(pow(nDotV + ao, exp2(-16.0 * r2 - 1.0)) - 1.0 + ao, 0.0, 1.0);
  let environmentLight = reflection * (f0 * brdf.x + f90 * brdf.y) * specularAo * compensation;
  let colour = kD * ambient * albedo * ao + environmentLight + direct + other.r * albedo;
  return barTone(colour);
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
  @location(6) @interpolate(flat) drawHeight: f32, // UNCUT: built
  @location(7) height: f32, // the vertex's height in the model (posed)
  @location(8) @interpolate(flat) built: f32,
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
// is the engine's. BAR's perlin noise, its world grid lines and its bloom are left out.
const NANO_LINE = 100.0; // a level line is 1/100 of the model high
fn nanoframe(lit: vec3f, team: vec3f, h: f32, p: f32, nDotL: f32) -> vec3f {
  let levels = pow(vec4f(p), vec4f(3.0, 1.5, 0.7, 0.35));
  let pulse = mix(team, team * 1.78, 0.5 + 0.5 * sin(frame.shots.x * 0.15));
  var colour = lit;
  if (h > levels.y) { colour = mix(colour, pulse, smoothstep(levels.y, levels.z, h)); }
  if (h > levels.z) { colour = pulse * clamp(nDotL, 0.3, 1.0); }
  if (h > levels.w) {
    let top = smoothstep(levels.w, 1.0, h);
    let alpha = max(0.4, max(p, 1.0 - top));
    colour = pulse * (0.3 + 0.7 * clamp(nDotL * 0.5 + 0.5, top * 0.2, 1.0)) * alpha;
  }
  let lines = clamp(1.0 - NANO_LINE * abs(levels - vec4f(h)), vec4f(0.0), vec4f(1.0));
  return colour + vec3f(dot(lines, vec4f(1.0)));
}

@vertex fn vs(vertex: In, @builtin(instance_index) instance: u32) -> Out {
  let place = units[instance * 3u];
  let turn = units[instance * 3u + 1u];
  let extra = units[instance * 3u + 2u];
  // The vertex's piece, between its previous and current pose (the short way round).
  let p = (u32(extra.z) + vertex.piece) * 4u;
  let q0 = pieces[p];
  let q1 = pieces[p + 2u];
  let a = frame.pieces.x;
  let q = normalize(mix(select(q0, -q0, dot(q0, q1) < 0.0), q1, a));
  let model = (rotateBy(q, vertex.position) + mix(pieces[p + 1u].xyz, pieces[p + 3u].xyz, a)) * modelScale(extra.w);
  let world = place.xyz + rotateBy(turn, model);
  var out: Out;
  out.position = frame.viewProjection * vec4f(world, 1.0);
  if (pieces[p + 3u].w > 0.5) {
    out.position = vec4f(0.0, 0.0, -1.0, 1.0); // a hidden piece: outside the clip volume
  }
  out.world = world;
  out.normal = rotateBy(turn, rotateBy(q, vertex.normal));
  out.uv = vec2f(vertex.uv.x, 1.0 - vertex.uv.y);
  out.team = u32(place.w) % 256u;
  out.fade = extra.x;
  out.drawHeight = extra.y;
  out.built = extra.w;
  out.height = model.y;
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

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let colour = textureSample(tex1, modelSampler, in.uv);
  let other = textureSample(tex2, modelSampler, in.uv);
  let bump = textureSample(normalTex, modelSampler, in.uv).xyz;
  let dp = mat2x3f(dpdx(in.world), dpdy(in.world));
  let duv = mat2x2f(dpdx(in.uv), dpdy(in.uv));
  let threshold = dither(in.position.xy);
  let building = in.drawHeight < 1e8;
  if (threshold >= in.fade || other.a < 0.5) { discard; }
  if (frame.mode.x == 1u) {
    let kind = select(CLASS_MODEL, CLASS_FEATURE, FEATURES);
    return vec4f(f32(kind) / 255.0, f32(in.team) / 255.0, select(colour.a, 0.0, building), 1.0);
  }
  var base = colour.rgb;
  if (FEATURES && surface.w > 0.5) { base = base * treeLuma(base, in.built); }
  let albedo = mix(base, teams[in.team].rgb, colour.a);
  var n = normalize(select(vec3f(0.0, 1.0, 0.0), in.normal, dot(in.normal, in.normal) > 0.0));
  if (effect(FX_NORMAL_MAPS)) { n = mappedNormal(n, dp, duv, bump); }
  let v = normalize(frame.eye.xyz - in.world);
  let nDotL = clamp(dot(n, frame.sun.xyz), 0.0, 1.0);
  let lit = barShading(albedo, select(other.rgb, surface.xyz, surface.w > 0.5), n, v, in.ao);
  if (GHOST) {
    var tint = select(GHOST_FREE, GHOST_BLOCKED, in.built > 0.5);
    tint = select(tint, GHOST_QUEUED, in.built > 1.5);
    return vec4f(hazed(lit, in.world) * tint.rgb, tint.a);
  }
  if (building) {
    let h = clamp(in.height / in.drawHeight, 0.0, 1.0);
    return vec4f(hazed(nanoframe(lit, teams[in.team].rgb, h, clamp(in.built, 0.0, 1.0), nDotL), in.world), 1.0);
  }
  return vec4f(hazed(lit, in.world), 1.0);
}
