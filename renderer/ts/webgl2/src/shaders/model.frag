// Unit and feature models (webgpu's model.wgsl); features with FEATURES defined.
//
// BAR's unit shading (webgpu's model.wgsl barShading and its helpers) and the nanoframe.
#include "include/fragment.glsl"
#include "include/sunlight.glsl"
#include "include/lights-at.glsl"
#include "include/unit-states.glsl"
#include "include/unit-wear.glsl"
#include "include/build-grid.glsl"

const float MIN_ROUGHNESS = 0.04;
const float ENV_AMBIENT = 0.23;
#ifdef FEATURES
const float BRIGHTNESS = 1.3; // BAR's brightnessFactor for features
#else
const float BRIGHTNESS = 1.5; // and for units
#endif
const float LIGHTS_ON_MODELS = 1.6; // webgpu's model.wgsl
const vec3 ENV_ZENITH = vec3(0.70, 0.66, 0.58);
const vec3 ENV_HORIZON = vec3(0.62, 0.58, 0.50);
const vec3 ENV_GROUND = vec3(0.30, 0.27, 0.22);
const float NANO_LINE = 100.0;
// A building being placed (GHOST; webgpu's model.wgsl): the model translucent and tinted as the
// engine's build preview draws it, 0.7 1 1 0.4 where the place is free, 1 0.5 0.5 0.4 where not.
const vec4 GHOST_FREE = vec4(0.7, 1.0, 1.0, 0.4);
const vec4 GHOST_BLOCKED = vec4(1.0, 0.5, 0.5, 0.4);
const vec4 GHOST_QUEUED = vec4(0.9, 0.9, 0.9, 0.3);
const float CLOAKED = 3.0; // and from here a cloaked unit: CLOAKED + how far it is

vec3 mappedNormal(vec3 n, vec3 dpx, vec3 dpy, vec2 duvx, vec2 duvy, vec3 texel) {
  vec3 dp2perp = cross(dpy, n);
  vec3 dp1perp = cross(n, dpx);
  vec3 t = dp2perp * duvx.x + dp1perp * duvy.x;
  vec3 b = dp2perp * duvx.y + dp1perp * duvy.y;
  float scale = inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-20));
  vec3 local = texel * 2.0 - 1.0;
  return normalize(t * scale * local.x + b * scale * local.y + n * local.z);
}

vec3 environment(vec3 r, float roughness) {
  vec3 sharp = r.y >= 0.0 ? mix(ENV_HORIZON, ENV_ZENITH, smoothstep(0.0, 0.8, r.y))
                          : mix(ENV_HORIZON, ENV_GROUND, smoothstep(0.0, 0.4, -r.y));
  return mix(sharp, (ENV_ZENITH + ENV_HORIZON + ENV_GROUND) / 3.0, roughness);
}

vec2 envBrdf(float nDotV, float roughness) {
  vec4 r = roughness * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(r.x * r.x, exp2(-9.28 * nDotV)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a004 + r.zw;
}

vec3 barTone(vec3 x) {
  vec3 c = max(x, vec3(0.0));
  return (c * (4.85 * c + 0.85)) / (c * (3.5 * c + 0.85) + 1.0) * BRIGHTNESS;
}

vec3 barShading(vec3 albedo, vec3 other, vec3 n, vec3 v, float ao, float sunlight) {
  float metal = clamp(other.g, 0.0, 1.0);
  float roughness = clamp(other.b, MIN_ROUGHNESS, 1.0);
  float r2 = roughness * roughness;
  float r4 = r2 * r2;
  vec3 l = frame.sun.xyz;
  vec3 h = normalize(l + v);
  float nDotLu = dot(n, l);
  float nDotL = clamp(nDotLu, 0.0, 1.0);
  float nDotH = clamp(dot(n, h), 0.0, 1.0);
  float nDotV = clamp(dot(n, v), 1e-4, 1.0);
  float vDotH = clamp(dot(v, h), 0.0, 1.0);
  float shadow = sunlight * smoothstep(0.0, 0.35, nDotLu);
  vec3 f0 = mix(vec3(0.04), albedo, metal);
  vec3 f90 = vec3(clamp(max(f0.r, max(f0.g, f0.b)) * 50.0, 0.0, 1.0));
  vec2 brdf = envBrdf(nDotV, roughness);
  vec3 compensation = clamp(1.0 + f0 * (1.0 / max(brdf.x, 1e-4) - 1.0), vec3(1.0), vec3(2.0));
  vec3 fresnel = f0 + (f90 - f0) * pow(1.0 - vDotH, 5.0);
  float ggxV = nDotL * (nDotV * (1.0 - r2) + r2);
  float ggxL = nDotV * (nDotL * (1.0 - r2) + r2);
  float visibility = 0.5 / max(ggxV + ggxL, 1e-5);
  float d = (nDotH * r4 - nDotH) * nDotH + 1.0;
  float distribution = r4 / (d * d);
  vec3 diffuseSun = frame.modelDiffuse.rgb;
  vec3 specularSun = frame.modelSpecular.rgb;
  vec3 light = dot(diffuseSun, LUMA) >= dot(specularSun, LUMA) ? diffuseSun : specularSun;
  vec3 highlight = fresnel * visibility * distribution * light * nDotL * shadow * compensation;
  vec3 direct = light * ((1.0 - fresnel) * (1.0 - metal) * albedo) * nDotL * shadow + highlight;
  vec3 fresnelAmbient = f0 + (max(f90 - vec3(roughness), f0) - f0) * pow(1.0 - nDotV, 5.0);
  vec3 kD = (1.0 - fresnelAmbient) * (1.0 - metal);
  vec3 ambient = frame.modelAmbient.rgb * (1.0 - ENV_AMBIENT) * skyLight(n);
  vec3 rv = mix(reflect(-v, n), n, r4);
  vec3 reflection = environment(rv, roughness) * (1.0 - roughness);
  float specularAo = clamp(pow(nDotV + ao, exp2(-16.0 * r2 - 1.0)) - 1.0 + ao, 0.0, 1.0);
  vec3 environmentLight = reflection * (f0 * brdf.x + f90 * brdf.y) * specularAo * compensation;
  return barTone(kD * ambient * albedo * ao + environmentLight + direct + other.r * albedo);
}

vec3 nanoframe(vec3 shaded, vec3 team, float h, float p, float nDotL, vec3 place, float line) {
  vec4 levels = wavering(pow(vec4(p), vec4(3.0, 1.5, 0.7, 0.35)), place, p);
  float beat = 0.5 + 0.5 * sin(frame.shots.x * 0.15);
  vec3 pulse = mix(team, team * 1.78, beat);
  vec3 c = shaded;
  if (h > levels.y) c = mix(c, pulse, smoothstep(levels.y, levels.z, h));
  if (h > levels.z) c = pulse * clamp(nDotL, 0.3, 1.0);
  if (h > levels.w) {
    float top = smoothstep(levels.w, 1.0, h);
    float alpha = max(0.4, max(p, 1.0 - top));
    c = pulse * (0.3 + 0.7 * clamp(nDotL * 0.5 + 0.5, top * 0.2, 1.0)) * alpha;
  }
  c = mix(c, pulse * (1.0 + 0.4 * beat), line * unfinished(p));
  vec4 lines = clamp(1.0 - NANO_LINE * abs(levels - vec4(h)), vec4(0.0), vec4(1.0));
  return c + vec3(dot(lines, vec4(1.0)));
}
uniform sampler2D tex1;
uniform sampler2D tex2;
uniform sampler2D normalTex;
uniform sampler2D teams;
// BAR's fixed feature surface: emission, metalness, roughness in place of tex2's when w is 1.
uniform vec4 surface;
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUv;
flat in uint vTeam;
flat in float vFade;
in float vAo;
flat in float vDrawHeight;
in vec3 vModel;
flat in float vBuilt;
in vec3 vRest;
flat in vec2 vWorn;

// BAR's tree randomization (webgpu's model.wgsl treeLuma); id: the feature's id.
vec3 treeLuma(vec3 c, float id) {
  float saturation = clamp(dot(abs(c - c.gbr), vec3(1.0)), 0.0, 1.0);
  return fract(id * vec3(0.01, 0.013, 0.017) - 0.5) * saturation + 1.0;
}

// The surface's normal: from the normal map where the preset has them. Without, nothing is read.
vec3 shadingNormal(vec3 facing) {
  if (!effect(FX_NORMAL_MAPS)) return facing;
  vec3 bump = texture(normalTex, vUv).xyz;
  // WGSL's dpdy runs down the window, GL's dFdy up it: negated, the normal map's frame is WebGPU's.
  return mappedNormal(facing, dFdx(vWorld), -dFdy(vWorld), dFdx(vUv), -dFdy(vUv), bump);
}

// A rocket's or a torpedo's body (webgpu's model.wgsl shotShading).
const float SHOT_BRIGHTNESS = 0.8;
vec3 shotShading(vec3 lit, vec3 albedo, float nDotL, float sunlight) {
  return max(lit, albedo * (frame.modelAmbient.rgb + frame.modelDiffuse.rgb * nDotL * sunlight) * SHOT_BRIGHTNESS);
}

void main() {
  vec4 c = texture(tex1, vUv);
  vec4 other = texture(tex2, vUv);
  bool building = vDrawHeight >= 0.0 && vDrawHeight < 1e8; // below 0: built, and how high it is
  float threshold = dither(pixel());
  // a fade above 1: only where a model of the fade - 1 is not (level-blends.ts)
  bool shown = vFade > 1.0 ? threshold >= vFade - 1.0 : threshold < vFade;
  if (!shown || other.a < 0.5) discard;
#ifdef FEATURES
  uint kind = CLASS_FEATURE;
#else
  uint kind = CLASS_MODEL;
#endif
  if (classMode()) {
    fragColour = vec4(float(kind) / 255.0, float(vTeam) / 255.0, building ? 0.0 : c.a, 1.0);
    return;
  }
  vec3 team = texelFetch(teams, ivec2(int(vTeam), 0), 0).rgb;
  vec3 base = c.rgb;
#ifdef FEATURES
  if (surface.w > 0.5) base *= treeLuma(base, vBuilt);
#endif
  float mask = c.a;
  vec3 material = surface.w > 0.5 ? surface.xyz : other.rgb;
  if (vWorn.x > 0.0) {
    float burn = burnt(vRest, vWorn) * (1.0 - 0.9 * other.r); // its lights stay
    base = sooty(base, burn);
    mask *= teamThroughSoot(burn);
    material = burntSurface(material, burn);
  }
  vec3 albedo = mix(base, team, mask);
  vec3 facing = normalize(dot(vNormal, vNormal) > 0.0 ? vNormal : vec3(0.0, 1.0, 0.0));
  vec3 n = shadingNormal(facing);
  vec3 perPixel = fwidth(vWorld); // here, not where it is used: only some units are being built
  vec3 v = normalize(frame.eye.xyz - vWorld);
  float nDotL = clamp(dot(n, frame.sun.xyz), 0.0, 1.0);
  float sunlight = sunlightAt(vWorld, facing);
  vec3 shaded = barShading(albedo, material, n, v, vAo, sunlight);
#ifndef FEATURES
  if (vBuilt < 0.0) shaded = shotShading(shaded, albedo, nDotL, sunlight);
#endif
#ifdef GHOST
  if (vBuilt > CLOAKED) {
    vec4 veiled = cloaked(shaded, team, vModel, clamp(dot(n, v), 0.0, 1.0), vBuilt - CLOAKED);
    fragColour = vec4(hazed(veiled.rgb, vWorld), veiled.a);
    return;
  }
  vec4 tint = vBuilt > 1.5 ? GHOST_QUEUED : (vBuilt > 0.5 ? GHOST_BLOCKED : GHOST_FREE);
  fragColour = vec4(hazed(shaded, vWorld) * tint.rgb, tint.a);
  return;
#endif
  shaded += lightsAt(vWorld, n, albedo) * LIGHTS_ON_MODELS;
  if (building) {
    float h = clamp(vModel.y / vDrawHeight, 0.0, 1.0);
    float line = gridLine(vWorld, perPixel);
    shaded = nanoframe(shaded, team, h, clamp(vBuilt, 0.0, 1.0), nDotL, vModel, line);
  }
#ifndef FEATURES
  if (vBuilt > 1.0) shaded = paralysed(shaded, vModel, vBuilt - 1.0);
#endif
  fragColour = vec4(hazed(shaded, vWorld), 1.0);
}
