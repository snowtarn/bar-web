// The ground's colour (webgpu's terrain.wgsl): what depends on the height takes the
// heightmap's, and the water is drawn where the grid hides its plane.
#include "include/fragment.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#ifdef LOOKS
uniform sampler2DArray matterTexture; // passes/ground-matter.ts: with the waves in it, as no texture unit is left for them
#define WAVES_IN_MATTER
#endif
#include "include/water-over.glsl"
#include "include/sea-floor.glsl"
#include "include/water-depth.glsl"

#include "include/ground-block.glsl"
#include "include/fog-shade.glsl"
#include "include/sunlight.glsl"
#include "include/lights-at.glsl"
uniform sampler2D mapTexture;
uniform sampler2DArray tiles;
uniform sampler2D distribution;
uniform sampler2DArray splatNormals;
uniform sampler2D blendNormals;
uniform sampler2D groundNormals;
uniform sampler2D specularTex;
#ifdef LOOKS
#include "include/ground-look.glsl"
#include "include/ground-matter.glsl"
#endif
in float vHeight;
in vec2 vUv;
in vec2 vWorld;
in vec3 vNormal;

const vec2 TILE_FADE = vec2(2.5, 3.5);

vec2 mapUv(vec2 uv, uint flipped) {
  return flipped == 1u ? vec2(uv.x, 1.0 - uv.y) : uv;
}

vec3 tileColour(vec2 world, vec2 dx, vec2 dy) {
  vec2 p = world / ground.pages.z;
  vec2 page = clamp(floor(p), vec2(0.0), ground.pages.xy - 1.0);
  float layer = page.y * ground.pages.x + page.x;
  return textureGrad(tiles, vec3(p - page, layer), dx, dy).rgb;
}

vec3 stn(vec3 n, vec3 t) {
  vec3 tTangent = normalize(cross(n, vec3(-1.0, 0.0, 0.0)));
  vec3 sTangent = cross(n, tTangent);
  return sTangent * t.x + tTangent * t.y + n * t.z;
}

// webgpu's terrain.wgsl groundSpecular.
vec3 groundSpecular(float height, vec3 normal, vec4 spec) {
  if (!effect(FX_GROUND_SPECULAR)) return vec3(0.0);
  vec3 v = normalize(frame.eye.xyz - vec3(vWorld.x, height, vWorld.y));
  vec3 h = normalize(frame.sun.xyz + v);
  bool mapped = ground.specularTex.x == 1u;
  vec3 colour = mapped ? spec.rgb : ground.specular.rgb;
  float exponent = mapped ? spec.a * 16.0 : frame.modelAmbient.w;
  return colour * pow(clamp(dot(normal, h), 0.001, 1.0), exponent);
}

// webgpu's terrain.wgsl surfaceNormal and groundNormal.
vec3 surfaceNormal(vec2 world) {
  vec2 size = vec2(textureSize(groundNormals, 0));
  vec2 xz = texture(groundNormals, (world / frame.terrainScale.x + 0.5) / size).xy;
  return vec3(xz.x, sqrt(max(1.0 - dot(xz, xz), 0.0)), xz.y);
}

vec3 groundNormal() {
  if (effect(FX_GROUND_NORMALS)) return surfaceNormal(vWorld);
  return normalize(vNormal);
}

vec3 groundColour(float height, vec3 surface, vec3 minimap, float footprint, vec3 tile, vec4 cofac, vec4 n0, vec4 n1, vec4 n2, vec4 n3, vec4 blend, vec4 spec) {
  if (frame.mode.y == 0u) {
    float range = max(frame.terrainScale.z, 1.0);
    vec3 c = mix(vec3(0.42, 0.40, 0.33), vec3(0.62, 0.62, 0.60), clamp(height / range, 0.0, 1.0));
    return lit(c, surface, 0.35);
  }
  vec3 place = vec3(vWorld.x, height, vWorld.y);
  float sunlight = sunlightAt(place, surface);
  if (ground.flags.x == 0u) {
    float d = max(dot(surface, frame.sun.xyz), 0.0) * sunlight;
    return minimap * seaFloor(0.6 * ambientTint() + 0.4 * d * sunTint(sunlight), d, height) + skySheen(max(d, float(height < 0.0))) + lightsAt(place, surface, minimap);
  }
  float near = 1.0 - smoothstep(TILE_FADE.x, TILE_FADE.y, log2(max(footprint, 1e-6)));
  vec3 diffuse = mix(minimap, tile, near);
#ifdef LOOKS
  float cliff = cliffAt(surface);
  Place at = Place(place, vec3(dFdx(vWorld.x), dFdx(height), dFdx(vWorld.y)), vec3(dFdy(vWorld.x), dFdy(height), dFdy(vWorld.y)));
  if (cliff > 0.0) diffuse = mix(diffuse, mix(minimap, tileLevel(vWorld, 3.0), near), cliff);
  if (look(LOOK_VARIETY)) diffuse *= variety(vWorld);
#endif
  vec3 normal = surface;
  if (ground.flags.z == 1u) normal = normalize(mix(normal, stn(surface, blend.xyz * 2.0 - 1.0), blend.a));
  float detail = 0.0;
  float sky = 1.0;
  if (ground.flags.y == 1u) {
    float strength = min(1.0, dot(cofac, vec4(1.0)));
    vec4 splat = n0 * cofac.r + n1 * cofac.g + n2 * cofac.b + n3 * cofac.a;
#ifdef LOOKS
    if (look(LOOK_RELIEF)) splat *= vec4(1.8, 1.8, 1.0, 1.5);
#endif
    splat.y = max(splat.y, 0.01);
    if (ground.flags.w == 1u) detail = clamp(splat.a, -1.0, 1.0);
    normal = normalize(mix(normal, normalize(stn(surface, splat.xyz)), strength));
#ifdef LOOKS
    if (cliff > 0.0) {
      vec4 side = cliffDetail(at, surface, cofac);
      normal = normalize(mix(normal, side.xyz, cliff));
      sky = cliffSky(side.xyz, surface, cliff);
      if (ground.flags.w == 1u) detail = mix(detail, side.w, cliff);
    }
#endif
  }
#ifdef LOOKS
  if (look(LOOK_RELIEF)) normal = normalize(mix(relief(normal, vWorld, footprint), normal, cliff));
  float shown = matterShown(height, cliff, footprint);
  if (shown > 0.0) {
    Matter matter = matterAt(at, vUv, footprint);
    normal = normalize(normal - vec3(matter.bend.x, 0.0, matter.bend.y) * shown);
    diffuse *= 1.0 + matter.shade * shown;
  }
#endif
  float light = max(dot(normal, frame.sun.xyz), 0.0) * sunlight;
  vec3 shade = (ground.ambient.rgb * ambientTint() * sky + ground.diffuse.rgb * sunTint(sunlight) * light) * SMF_INTENSITY_MULT;
  return (diffuse + detail) * seaFloor(shade, light, height) + skySheen(max(light, float(height < 0.0))) + sunlight * calmGleam(groundSpecular(height, normal, spec), diffuse) + lightsAt(place, normal, diffuse);
}

// webgpu's terrain.wgsl underWater: the water where the grid is above its plane and the heightmap below.
vec3 underWater(vec3 seen, float depth, float cover, float footprint) {
  if (frame.water.w < 0.5 || vHeight <= 0.0 || cover <= 0.0) return seen;
  vec4 water = waterAt(vWorld, depth, cover, footprint);
  return seen * (1.0 - water.a) + water.rgb;
}

void main() {
  // every sample first, in uniform control flow
  vec3 surface = groundNormal();
  float height = terrainAt(vWorld.x, vWorld.y);
  float cover = shoreCover(-height, fwidth(height));
  vec3 minimap = texture(mapTexture, vUv).rgb;
  vec2 pageDx = dFdx(vWorld) / ground.pages.z;
  vec2 pageDy = dFdy(vWorld) / ground.pages.z;
  float footprint = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
  vec3 tile = tileColour(vWorld, pageDx, pageDy);
  vec4 cofac = texture(distribution, mapUv(vUv, ground.flips.x)) * ground.splatMults;
  vec4 c0 = vWorld.xyxy * ground.splatScales.rrgg;
  vec4 c1 = vWorld.xyxy * ground.splatScales.bbaa;
  vec4 n0 = texture(splatNormals, vec3(c0.xy, 0.0)) * 2.0 - 1.0;
  vec4 n1 = texture(splatNormals, vec3(c0.zw, 1.0)) * 2.0 - 1.0;
  vec4 n2 = texture(splatNormals, vec3(c1.xy, 2.0)) * 2.0 - 1.0;
  vec4 n3 = texture(splatNormals, vec3(c1.zw, 3.0)) * 2.0 - 1.0;
  vec4 blend = texture(blendNormals, mapUv(vUv, ground.flips.y));
  vec4 spec = texture(specularTex, mapUv(vUv, ground.specularTex.y));
  if (outsideHas(OUTSIDE_VOID_WATER) && height < 0.0) discard; // the engine's SMF_VOID_WATER
  if (classMode()) {
    fragColour = classColour(CLASS_TERRAIN, 0u);
    return;
  }
  vec3 bare = groundColour(height, surface, minimap, footprint, tile, cofac, n0, n1, n2, n3, blend, spec);
  float slope = length(surface.xz) / max(surface.y, 0.05);
  vec3 c = fogged(inWater(bare, vWorld, -height, slope, footprint), vWorld);
  if (height >= 0.0 || frame.water.w < 0.5) c = groundTone(c);
  fragColour = vec4(underWater(hazed(c, vec3(vWorld.x, height, vWorld.y)), -height, cover, footprint), 1.0);
}
