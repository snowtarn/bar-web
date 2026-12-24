// The heightmap in square tiles (scene's terrain.ts), each drawn as the patch
// of its level: an index buffer of two triangles per cell over the patch's
// vertices (each vertex shaded once), vertex i being the patch's vertex
// (i % (cells + 1), i / (cells + 1)), every step-th heightmap vertex, with
// its edges next to a coarser tile moved onto that tile's grid
// (terrain-patch.ts). Instance k is the tile drawnTiles[k] (terrain-lod.ts); each
// vertex reads its height from the storage buffer. Coloured by the map's
// minimap texture, stretched over the whole map, and its ground textures; lit
// by the normals of the full heightmap (ground-normals.ts), not of the grid,
// whose step would flatten the relief. What depends on the height (the sea
// floor, the haze, the water) takes the heightmap's, not the grid's: a coarse
// tile's height is off by up to its error, which a view from above hides on
// screen but which would put land under water and sea floor above it.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"

@group(0) @binding(2) var mapTexture: texture_2d<f32>;
@group(0) @binding(3) var mapSampler: sampler;

// The ground's textures (passes/ground.ts): what is missing is off in flags.
struct Ground {
  flags: vec4u,       // tiles, splat detail normals (with their distribution), blend normals, splat alpha is detail
  flips: vec4u,       // distribution, blend normals: their first row is the map's far edge
  pages: vec4f,       // tile pages across x and z, texels (elmos) a side, mip levels
  splatScales: vec4f, // repeats per elmo
  splatMults: vec4f,
  ambient: vec4f,     // groundAmbientColor
  diffuse: vec4f,     // groundDiffuseColor
  specular: vec4f,    // groundSpecularColor
  specularTex: vec4u, // the specular texture: loaded, its first row is the map's far edge
}
@group(0) @binding(4) var<uniform> ground: Ground;
@group(0) @binding(5) var tiles: texture_2d_array<f32>;
@group(0) @binding(6) var distribution: texture_2d<f32>;
@group(0) @binding(7) var splatNormals: texture_2d_array<f32>;
@group(0) @binding(8) var blendNormals: texture_2d<f32>;
@group(0) @binding(9) var repeatSampler: sampler;
@group(0) @binding(10) var<storage, read> fogField: array<u32>; // passes/fog.ts
@group(0) @binding(14) var waveTexture: texture_2d<f32>; // scene wave-texture.ts
@group(0) @binding(15) var waveSampler: sampler;
@group(0) @binding(11) var groundNormals: texture_2d<f32>; // ground-normals.ts: x and z
@group(0) @binding(12) var specularTex: texture_2d<f32>; // colour (rgb), exponent / 16 (a)
// The tiles drawn (terrain-lod.ts): first vertex x and z, step, the neighbours'
// steps (a byte each: -x, +x, -z, +z; 0 at the map's edge).
@group(0) @binding(13) var<storage, read> drawnTiles: array<vec4u>;
@group(0) @binding(16) var shadowMap: texture_depth_2d;
@group(0) @binding(17) var shadowSampler: sampler_comparison;
@group(0) @binding(18) var lightColours: texture_2d<f32>;
@group(0) @binding(19) var lightPlaces: texture_2d<f32>;
@group(0) @binding(20) var lightSampler: sampler;
@group(0) @binding(21) var groundShade: texture_2d<f32>;
@group(0) @binding(22) var groundForm: texture_2d<f32>; // ground-form.ts
@group(0) @binding(23) var matterTexture: texture_2d_array<f32>; // ground-matter.ts
#include "include/light-falloff.wgsl"
#include "include/lights-at.wgsl"
#include "include/sunlight.wgsl"
#include "include/fog-shade.wgsl"
#include "include/water-over.wgsl"
#include "include/sea-floor.wgsl"
#include "include/water-depth.wgsl"
#include "include/ground-look.wgsl"
#include "include/ground-matter.wgsl"

const TILE_FADE = vec2f(2.5, 3.5); // tile mip levels over which far ground turns to the minimap

struct Out {
  @builtin(position) position: vec4f,
  @location(0) height: f32,
  @location(1) uv: vec2f,
  @location(2) world: vec2f,
  @location(3) normal: vec3f, // the grid's vertex normal, without FX_GROUND_NORMALS
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) tile: u32) -> Out {
  let v = patchVertex(drawnTiles[tile], index);
  let x = v.x;
  let z = v.y;
  let s = frame.terrainScale.x;
  let y = heightAt(x, z);
  let world = vec3f(f32(x) * s, y, f32(z) * s);
  var out: Out;
  out.position = frame.viewProjection * vec4f(world, 1.0);
  out.normal = vec3f(0.0, 1.0, 0.0);
  if (!effect(FX_GROUND_NORMALS)) { out.normal = gridNormal(x, z, v.z); }
  out.height = y;
  out.uv = world.xz / mapSize();
  out.world = world.xz;
  return out;
}

// Where vertex `index` of the patch of `tile` is (scene's terrain-patch.ts
// patchVertex): its heightmap vertex (x, y) and the step of the grid it lies on (z).
fn patchVertex(tile: vec4u, index: u32) -> vec3i {
  let step = tile.z;
  let n = u32(SCENE_TILE_CELLS) / step;
  let i = index % (n + 1u);
  let j = index / (n + 1u);
  let alongZ = max(sideStep(tile, 0u, i == 0u), sideStep(tile, 1u, i == n));
  let alongX = max(sideStep(tile, 2u, j == 0u), sideStep(tile, 3u, j == n));
  let x = min(snapped(tile.x + i * step, alongX), frame.terrain.x - 1u);
  let z = min(snapped(tile.y + j * step, alongZ), frame.terrain.y - 1u);
  return vec3i(i32(x), i32(z), i32(max(alongX, alongZ)));
}

// The grid step along a side: the coarser of the tile's and the neighbour's
// when the vertex is on that side, else the tile's.
fn sideStep(tile: vec4u, side: u32, on: bool) -> u32 {
  let neighbour = (tile.w >> (8u * side)) & 0xffu;
  return select(tile.z, max(tile.z, neighbour), on);
}

// v moved onto the nearest multiple of e (half way: up).
fn snapped(v: u32, e: u32) -> u32 {
  return (v + e / 2u) / e * e;
}

// A map-wide texture's coordinates: v from the far edge for a flipped file.
fn mapUv(uv: vec2f, flipped: u32) -> vec2f {
  return select(uv, vec2f(uv.x, 1.0 - uv.y), flipped == 1u);
}

// The tile colour at world (x, z), with the derivatives of the page coordinates.
fn tileColour(world: vec2f, dx: vec2f, dy: vec2f) -> vec3f {
  let p = world / ground.pages.z;
  let page = clamp(floor(p), vec2f(0.0), ground.pages.xy - 1.0);
  let layer = i32(page.y * ground.pages.x + page.x);
  return textureSampleGrad(tiles, mapSampler, p - page, layer, dx, dy).rgb;
}

// The engine's frame of a tangent-space normal over a surface normal n (SMFFragProg's stnMatrix).
fn stn(n: vec3f, t: vec3f) -> vec3f {
  let tTangent = normalize(cross(n, vec3f(-1.0, 0.0, 0.0)));
  let sTangent = cross(n, tTangent);
  return sTangent * t.x + tTangent * t.y + n * t.z;
}

// The ground's normal: with FX_GROUND_NORMALS the full heightmap's, else the grid's.
fn groundNormal(in: Out) -> vec3f {
  if (effect(FX_GROUND_NORMALS)) { return surfaceNormal(in.world); }
  return normalize(in.normal);
}

// The ground's normal at world (x, z), between the heightmap's vertices.
fn surfaceNormal(world: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(groundNormals));
  let xz = textureSample(groundNormals, mapSampler, (world / frame.terrainScale.x + 0.5) / size).xy;
  return vec3f(xz.x, sqrt(max(1.0 - dot(xz, xz), 0.0)), xz.y);
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  // every sample first, in uniform control flow
  let surface = groundNormal(in);
  let height = terrainAt(in.world.x, in.world.y);
  let cover = shoreCover(-height, fwidth(height));
  let minimap = textureSample(mapTexture, mapSampler, in.uv).rgb;
  let pageDx = dpdx(in.world) / ground.pages.z;
  let pageDy = dpdy(in.world) / ground.pages.z;
  let footprint = max(length(dpdx(in.world)), length(dpdy(in.world))); // tile texels (elmos) per pixel
  let tile = tileColour(in.world, pageDx, pageDy);
  let cofac = textureSample(distribution, mapSampler, mapUv(in.uv, ground.flips.x)) * ground.splatMults;
  let c0 = in.world.xyxy * ground.splatScales.rrgg;
  let c1 = in.world.xyxy * ground.splatScales.bbaa;
  let n0 = textureSample(splatNormals, repeatSampler, c0.xy, 0) * 2.0 - 1.0;
  let n1 = textureSample(splatNormals, repeatSampler, c0.zw, 1) * 2.0 - 1.0;
  let n2 = textureSample(splatNormals, repeatSampler, c1.xy, 2) * 2.0 - 1.0;
  let n3 = textureSample(splatNormals, repeatSampler, c1.zw, 3) * 2.0 - 1.0;
  let blend = textureSample(blendNormals, mapSampler, mapUv(in.uv, ground.flips.y));
  let spec = textureSample(specularTex, mapSampler, mapUv(in.uv, ground.specularTex.y));

  if (outsideHas(OUTSIDE_VOID_WATER) && height < 0.0) { discard; } // the engine's SMF_VOID_WATER
  if (frame.mode.x == 1u) { return classColour(CLASS_TERRAIN, 0u); }
  let bare = groundColour(in, height, surface, minimap, footprint, tile, cofac, n0, n1, n2, n3, blend, spec);
  let slope = length(surface.xz) / max(surface.y, 0.05);
  let colour = fogged(inWater(bare, in.world, -height, slope, cloudLight(vec3f(in.world.x, height, in.world.y))), in.world);
  let seen = hazed(select(groundTone(colour), colour, height < 0.0 && frame.water.w > 0.5), vec3f(in.world.x, height, in.world.y));
  return vec4f(underWater(seen, in, -height, cover, footprint), 1.0);
}

// The water over the ground where the grid is above the surface and the heightmap
// below it: there the ground hides the water's plane (drawn later, depth tested), so
// the water is drawn here, as the plane would draw it.
fn underWater(seen: vec3f, in: Out, depth: f32, cover: f32, footprint: f32) -> vec3f {
  if (frame.water.w < 0.5 || in.height <= 0.0 || cover <= 0.0) { return seen; }
  let water = waterAt(in.world, depth, cover, footprint);
  return seen * (1.0 - water.a) + water.rgb;
}

fn groundColour(in: Out, height: f32, surface: vec3f, minimap: vec3f, footprint: f32, tile: vec3f, cofac: vec4f, n0: vec4f, n1: vec4f, n2: vec4f, n3: vec4f, blend: vec4f, spec: vec4f) -> vec3f {
  if (frame.mode.y == 0u) {
    let low = vec3f(0.42, 0.40, 0.33);
    let high = vec3f(0.62, 0.62, 0.60);
    let range = max(frame.terrainScale.z, 1.0);
    let colour = mix(low, high, clamp(height / range, 0.0, 1.0));
    return lit(colour, surface, 0.35);
  }
  let place = vec3f(in.world.x, height, in.world.y);
  let sunlight = sunlightAt(place, surface);
  if (ground.flags.x == 0u) {
    // The minimap alone: it has the map's own lighting baked in; add only a little relief.
    let d = max(dot(surface, frame.sun.xyz), 0.0) * sunlight;
    return minimap * seaFloor(0.6 * ambientTint() + 0.4 * d * sunTint(sunlight), d, height) + skySheen(max(d, f32(height < 0.0))) + lightsAt(place, surface, minimap);
  }
  let cliff = cliffAt(surface);
  let at = Place(place, vec3f(dpdx(in.world.x), dpdx(height), dpdx(in.world.y)), vec3f(dpdy(in.world.x), dpdy(height), dpdy(in.world.y)));
  let near = 1.0 - smoothstep(TILE_FADE.x, TILE_FADE.y, log2(max(footprint, 1e-6)));
  var diffuse = mix(minimap, tile, near);
  if (cliff > 0.0) { diffuse = mix(diffuse, mix(minimap, softTile(in.world), near), cliff); }
  if (look(LOOK_VARIETY)) { diffuse *= variety(in.uv, in.world); }
  var normal = surface;
  if (ground.flags.z == 1u) {
    normal = normalize(mix(normal, stn(surface, blend.xyz * 2.0 - 1.0), blend.a));
  }
  var detail = 0.0;
  var sky = 1.0;
  if (ground.flags.y == 1u) {
    let strength = min(1.0, dot(cofac, vec4f(1.0)));
    var splat = n0 * cofac.r + n1 * cofac.g + n2 * cofac.b + n3 * cofac.a;
    if (look(LOOK_RELIEF)) { splat = vec4f(splat.xy * 1.8, splat.zw * vec2f(1.0, 1.5)); }
    splat.y = max(splat.y, 0.01);
    if (ground.flags.w == 1u) { detail = clamp(splat.a, -1.0, 1.0); }
    normal = normalize(mix(normal, normalize(stn(surface, splat.xyz)), strength));
    if (cliff > 0.0) {
      let side = cliffDetail(at, surface, cofac);
      normal = normalize(mix(normal, side.xyz, cliff));
      sky = cliffSky(side.xyz, surface, cliff);
      if (ground.flags.w == 1u) { detail = mix(detail, side.w, cliff); }
    }
  }
  if (look(LOOK_RELIEF)) { normal = normalize(mix(relief(normal, in.world, footprint), normal, cliff)); }
  if (matterShown(height, cliff)) {
    let matter = matterAt(at, in.uv, surface, footprint);
    let shown = (1.0 - cliff) * smoothstep(MATTER_DEPTH, 0.0, height);
    normal = normalize(normal - vec3f(matter.bend.x, 0.0, matter.bend.y) * shown);
    diffuse *= 1.0 + matter.shade * shown;
  }
  let form = formLight(in.world);
  let light = max(dot(normal, frame.sun.xyz), 0.0) * sunlight;
  let shade = (ground.ambient.rgb * ambientTint() * form.x * sky + ground.diffuse.rgb * sunTint(sunlight) * light * form.y) * SMF_INTENSITY_MULT;
  return (diffuse + detail) * seaFloor(shade, light, height) + skySheen(max(light, f32(height < 0.0))) + sunlight * groundSpecular(in, height, normal, spec) + lightsAt(place, normal, diffuse);
}

// The sun's highlight on the ground, on the detail normals, as the engine's
// SMF shader draws it: with the map's specular texture its colour (rgb) and
// exponent (a × 16), else the map's ground specular colour and its exponent
// (the lighting record's, in frame.modelAmbient.w).
fn groundSpecular(in: Out, height: f32, normal: vec3f, spec: vec4f) -> vec3f {
  if (!effect(FX_GROUND_SPECULAR)) { return vec3f(0.0); }
  let v = normalize(frame.eye.xyz - vec3f(in.world.x, height, in.world.y));
  let h = normalize(frame.sun.xyz + v);
  let mapped = ground.specularTex.x == 1u;
  let colour = select(ground.specular.rgb, spec.rgb, mapped);
  let exponent = select(frame.modelAmbient.w, spec.a * 16.0, mapped);
  return colour * pow(clamp(dot(normal, h), 0.001, 1.0), exponent);
}
