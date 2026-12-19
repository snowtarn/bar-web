// Generated from the shader files in this folder; do not edit.
// After changing a shader file: npm --prefix renderer/ts/shader-gen run generate

/** include/frame.wgsl */
export const FRAME_WGSL = `struct Frame {
viewProjection: mat4x4f,
sun: vec4f,
terrain: vec4u,
terrainScale: vec4f,
viewport: vec4f,
water: vec4f,
mode: vec4u,
eye: vec4f,
modelAmbient: vec4f,
modelDiffuse: vec4f,
modelSpecular: vec4f,
pieces: vec4f,
shots: vec4f,
view: vec4f,
quality: vec4u,
haze: vec4f,
fog: vec4f,
waterAbsorb: vec4f,
waterBase: vec4f,
waterMin: vec4f,
waterSpecular: vec4f,
waterFresnel: vec4f,
outside: vec4f,
ui: vec4f,
sky: vec4f,
}
@group(0) @binding(0) var<uniform> frame: Frame;
const FX_SKY_LIGHT = 2u;
const FX_HAZE = 4u;
const FX_WATER_SKY = 8u;
const FX_WATER_WAVES = 256u;
const FX_WATER_REFRACTION = 512u;
const FX_EXPLOSION_SHAPES = 16u;
const FX_GROUND_SPECULAR = 32u;
const FX_NORMAL_MAPS = 64u;
const FX_GROUND_NORMALS = 128u;
const OUTSIDE_ENDLESS_OCEAN = 1u;
const OUTSIDE_VOID_WATER = 2u;
const HAZE_COLOUR = vec3f(0.62, 0.68, 0.76);
const SKY = vec3f(SCENE_SKY_R, SCENE_SKY_G, SCENE_SKY_B);
const LUMA = vec3f(0.2126, 0.7152, 0.0722);
const SKY_ABOVE = vec3f(1.12, 1.16, 1.26);
const GROUND_BELOW = vec3f(0.66, 0.62, 0.56);
fn effect(bit: u32) -> bool {
return (frame.quality.x & bit) != 0u;
}
fn skyLight(n: vec3f) -> vec3f {
if (!effect(FX_SKY_LIGHT)) { return vec3f(1.0); }
return mix(GROUND_BELOW, SKY_ABOVE, clamp(n.y * 0.5 + 0.5, 0.0, 1.0));
}
fn hazeAt(p: vec3f) -> f32 {
if (!effect(FX_HAZE)) { return 0.0; }
return clamp((distance(frame.eye.xyz, p) - frame.haze.x) * frame.haze.y, 0.0, 1.0) * frame.haze.z;
}
fn hazed(colour: vec3f, p: vec3f) -> vec3f {
return mix(colour, HAZE_COLOUR, hazeAt(p));
}
const CLASS_TERRAIN = 1u;
const CLASS_WATER = 2u;
const CLASS_UNIT = 3u;
const CLASS_MARKER = 4u;
const CLASS_MODEL = 5u;
const CLASS_SHOT = 6u;
const CLASS_EFFECT = 7u;
const CLASS_BAR = 8u;
const CLASS_FEATURE = 9u;
const CLASS_ICON = 10u;
const CLASS_BUILD = 11u;
const CLASS_SELECTION = 12u;
const CLASS_ORDER = 13u;
fn rotateBy(q: vec4f, v: vec3f) -> vec3f {
return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}
fn classColour(kind: u32, team: u32) -> vec4f {
return vec4f(f32(kind) / 255.0, f32(team) / 255.0, 0.0, 1.0);
}
fn dither(pixel: vec2f) -> f32 {
let bayer = array(0u, 8u, 2u, 10u, 12u, 4u, 14u, 6u, 3u, 11u, 1u, 9u, 15u, 7u, 13u, 5u);
let p = vec2u(pixel) % 4u;
return (f32(bayer[p.y * 4u + p.x]) + 0.5) / 16.0;
}
fn lit(colour: vec3f, normal: vec3f, ambient: f32) -> vec3f {
let diffuse = max(dot(normalize(normal), frame.sun.xyz), 0.0);
return colour * (ambient + (1.0 - ambient) * diffuse);
}
fn outsideHas(bit: u32) -> bool {
return (frame.terrain.z & bit) != 0u;
}
fn skyAt(d: vec3f) -> vec3f {
let share = (1.0 - smoothstep(f32(SCENE_PLANE_FULL), f32(SCENE_PLANE_NONE), d.y)) * frame.outside.w;
return mix(mix(SKY, frame.sky.rgb, frame.sky.w), frame.outside.rgb, share);
}
fn mapSize() -> vec2f {
return vec2f(f32(frame.terrain.x - 1u), f32(frame.terrain.y - 1u)) * frame.terrainScale.x;
}
`;

/** include/heights.wgsl */
export const HEIGHTS_WGSL = `@group(0) @binding(1) var<storage, read> heights: array<f32>;
fn heightAt(x: i32, z: i32) -> f32 {
let w = i32(frame.terrain.x);
let h = i32(frame.terrain.y);
return heights[clamp(z, 0, h - 1) * w + clamp(x, 0, w - 1)];
}
`;

/** include/terrain-at.wgsl */
export const TERRAIN_AT_WGSL = `fn terrainAt(x: f32, z: f32) -> f32 {
let s = frame.terrainScale.x;
let gx = x / s;
let gz = z / s;
let i = i32(floor(gx));
let j = i32(floor(gz));
let fx = gx - floor(gx);
let fz = gz - floor(gz);
return mix(mix(heightAt(i, j), heightAt(i + 1, j), fx), mix(heightAt(i, j + 1), heightAt(i + 1, j + 1), fx), fz);
}
`;

/** include/ground-at.wgsl */
export const GROUND_AT_WGSL = `${TERRAIN_AT_WGSL}
fn groundAt(x: f32, z: f32) -> f32 {
let h = terrainAt(x, z);
return select(h, max(h, 0.0), frame.water.w > 0.5);
}
`;

/** blob-shadow.wgsl */
export const BLOB_SHADOW_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${GROUND_AT_WGSL}
@group(0) @binding(2) var<storage, read> blobs: array<vec4f>;
const DARKEST = 0.45;
const SIZE = 0.8;
const LIFT = 1.0;
struct Out {
@builtin(position) position: vec4f,
@location(0) local: vec2f,
@location(1) @interpolate(flat) strength: f32,
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let blob = blobs[instance];
let corners = array(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, 1));
let c = corners[index];
let sun = frame.sun.xyz;
let above = max(blob.y - groundAt(blob.x, blob.z), 0.0);
let centre = vec2f(blob.x, blob.z) - sun.xz / max(sun.y, 0.2) * above;
let r = blob.w * SIZE;
let p = centre + c * r;
var out: Out;
out.position = frame.viewProjection * vec4f(p.x, groundAt(p.x, p.y) + LIFT, p.y, 1.0);
out.local = c;
out.strength = DARKEST * clamp(1.0 - above / (6.0 * r), 0.2, 1.0);
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { discard; }
let d = dot(in.local, in.local);
if (d > 1.0) { discard; }
return vec4f(0.0, 0.0, 0.0, in.strength * (1.0 - d) * (1.0 - d));
}
`;

/** include/shot-common.wgsl */
export const SHOT_COMMON_WGSL = `${FRAME_WGSL}
@group(0) @binding(1) var<storage, read> weapons: array<vec4f>;
struct Out {
@builtin(position) position: vec4f,
@location(0) colour: vec4f,
@location(1) local: vec2f,
@location(2) @interpolate(flat) pixelClass: u32,
@location(3) @interpolate(flat) round: u32,
}
const HIDDEN = vec4f(0.0, 0.0, -1.0, 1.0);
fn visibleWidth(width: f32, p: vec3f, minPixels: f32) -> f32 {
return max(width, minPixels * length(frame.eye.xyz - p) / frame.viewport.w);
}
fn segmentCorner(a: vec3f, b: vec3f, w: f32, c: u32, out: ptr<function, Out>) {
let along = select(0.0, 1.0, c == 1u || c == 2u || c == 4u);
let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
let mid = (a + b) * 0.5;
var dir = b - a;
if (dot(dir, dir) < 1e-6) { dir = vec3f(0.0, 1.0, 0.0); }
let toEye = frame.eye.xyz - mid;
var across = cross(dir, toEye);
if (dot(across, across) < 1e-6) { across = vec3f(1.0, 0.0, 0.0); }
let ends = normalize(dir) * w * 0.5 * (along * 2.0 - 1.0);
let world = mix(a, b, along) + ends + normalize(across) * side * w * 0.5;
(*out).position = frame.viewProjection * vec4f(world, 1.0);
(*out).local = vec2f(side, along);
}
fn discCorner(p: vec3f, size: f32, c: u32, out: ptr<function, Out>) {
let sx = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
let sy = select(-1.0, 1.0, c == 1u || c == 2u || c == 4u);
let toEye = normalize(frame.eye.xyz - p);
var right = cross(vec3f(0.0, 1.0, 0.0), toEye);
if (dot(right, right) < 1e-6) { right = vec3f(1.0, 0.0, 0.0); }
right = normalize(right);
let up = cross(toEye, right);
let world = p + (right * sx + up * sy) * size * 0.5;
(*out).position = frame.viewProjection * vec4f(world, 1.0);
(*out).local = vec2f(sx, (sy + 1.0) * 0.5);
}
fn weaponHarmless(weapon: u32) -> bool {
return weapon < arrayLength(&weapons) / 4u && weapons[weapon * 4u + 1u].w > 0.5;
}
fn weaponColour(weapon: u32, kind: u32) -> vec3f {
if (weapon < arrayLength(&weapons) / 4u) {
let c = weapons[weapon * 4u].rgb;
if (dot(c, c) > 0.01) { return c; }
}
return kindColour(kind);
}
fn kindColour(kind: u32) -> vec3f {
switch kind {
case 1u, 2u: { return vec3f(1.0, 0.85, 0.5); }
case 3u, 4u: { return vec3f(1.0, 0.3, 0.2); }
case 5u, 6u, 7u: { return vec3f(0.9, 0.9, 1.0); }
case 8u, 9u: { return vec3f(1.0, 0.55, 0.1); }
case 10u, 11u: { return vec3f(0.5, 0.8, 1.0); }
default: { return vec3f(0.7, 0.6, 0.5); }
}
}
fn weaponFlame(weapon: u32) -> vec4f {
if (weapon < arrayLength(&weapons) / 4u) { return weapons[weapon * 4u + 2u]; }
return vec4f(0.0);
}
fn weaponSmoke(weapon: u32) -> vec4f {
if (weapon < arrayLength(&weapons) / 4u) { return weapons[weapon * 4u + 3u]; }
return vec4f(0.0);
}
fn weaponSize(weapon: u32) -> vec4f {
if (weapon < arrayLength(&weapons) / 4u) { return vec4f(weapons[weapon * 4u].w, weapons[weapon * 4u + 1u].xyz); }
return vec4f(2.0, 1.0, 8.0, 0.0);
}
const ROUND = 1u;
const SHAPED = 2u;
const FLAME = 3u;
const GLOW = 4u;
const SMOKE = 5u;
const BUBBLE = 6u;
const FLAME_ROOT = vec3f(1.0, 0.7, 0.4);
const FLAME_TAIL = vec3f(1.0, 0.4, 0.1);
fn flameGlow(local: vec2f) -> vec3f {
let t = 1.0 - local.y;
let d = abs(local.x) / mix(1.0, 0.25, t);
if (d > 1.0) { return vec3f(0.0); }
let colour = mix(FLAME_ROOT, FLAME_TAIL, smoothstep(0.0, 0.7, t));
let blob = (1.0 - d * d) * pow(1.0 - t, 1.5);
return colour * 2.0 * blob * (1.0 - smoothstep(0.6, 1.0, t));
}
const GLOW_COLOUR = vec3f(0.1, 0.06, 0.012) * 1.1 * 0.3;
fn thrusterGlow(d: f32) -> vec3f {
let g = 1.0 - d;
return GLOW_COLOUR * g * g;
}
fn smokeColour(local: vec2f, colour: vec4f) -> vec4f {
let d = abs(local.x);
let a = colour.a * (1.0 - smoothstep(0.2, 1.0, d));
return vec4f(colour.rgb * a, a);
}
fn bubbleColour(d: f32, alpha: f32) -> vec4f {
let rim = smoothstep(0.65, 0.9, d) * (1.0 - smoothstep(0.9, 1.0, d));
let a = alpha * (0.25 * rim + 0.08);
return vec4f(vec3f(0.8, 0.9, 1.0) * a * 1.2, a);
}
fn shapedGlow(d: f32, colour: vec3f, fade: f32) -> vec3f {
let core = pow(max(1.0 - d / max(fade, 0.15), 0.0), 2.0);
let ring = smoothstep(0.55, 0.85, d) * (1.0 - smoothstep(0.85, 1.0, d));
let fill = (1.0 - d * d) * 0.35;
return (vec3f(1.0, 0.95, 0.85) * core + colour * (ring * 0.9 + fill)) * fade;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
var d = abs(in.local.x);
let disc = in.round == ROUND || in.round == SHAPED || in.round == GLOW || in.round == BUBBLE;
if (disc) { d = length(vec2f(in.local.x, in.local.y * 2.0 - 1.0)); }
if (d > 1.0) { discard; }
let glow = (1.0 - d * d) * in.colour.a;
let trail = in.round == SMOKE || in.round == BUBBLE || in.round == GLOW;
if (frame.mode.x == 1u) {
if (glow < 0.25 || trail) { discard; }
return vec4f(f32(in.pixelClass) / 255.0, 0.0, 0.0, 1.0);
}
if (in.round == SMOKE) { return smokeColour(in.local, in.colour); }
if (in.round == BUBBLE) { return bubbleColour(d, in.colour.a); }
if (in.round == SHAPED) { return vec4f(shapedGlow(d, in.colour.rgb, in.colour.a), 0.0); }
if (in.round == FLAME) { return vec4f(flameGlow(in.local), 0.0); }
if (in.round == GLOW) { return vec4f(thrusterGlow(d), 0.0); }
return vec4f(in.colour.rgb * glow, 0.0);
}
`;

/** build.wgsl */
export const BUILD_WGSL = `${SHOT_COMMON_WGSL}
@group(0) @binding(2) var<storage, read> streams: array<vec4f>;
@group(0) @binding(3) var<storage, read> teams: array<vec4f>;
const PARTICLES = u32(SCENE_STREAM_PARTICLES);
const PERIOD = 24.0;
const RECLAIM = 3u;
fn hash(n: u32) -> f32 {
var x = n * 747796405u + 2891336453u;
x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
return f32((x >> 22u) ^ x) / 4294967295.0;
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
var out: Out;
if (!(frame.shots.x > -1e30)) { out.position = HIDDEN; return out; }
let builder = instance / PARTICLES;
let k = instance % PARTICLES;
let origin = streams[builder * 3u];
let goal = streams[builder * 3u + 1u];
let radius = streams[builder * 3u + 2u].x;
let action = u32(goal.w);
var a = origin.xyz;
var b = goal.xyz;
if (action == RECLAIM) { a = goal.xyz; b = origin.xyz; }
let seed = builder * 7919u + k;
let phase = fract(frame.shots.x / PERIOD + hash(seed));
let spread = normalize(vec3f(hash(seed + 1u) - 0.5, hash(seed + 2u) - 0.5, hash(seed + 3u) - 0.5) + vec3f(1e-4));
let open = select(phase, 1.0 - phase, action == RECLAIM);
let p = mix(a, b, phase) + spread * radius * 0.5 * open;
discCorner(p, visibleWidth(3.0, p, 3.0), index % 6u, &out);
out.round = 1u;
out.pixelClass = CLASS_BUILD;
out.colour = vec4f(teams[u32(origin.w) % 256u].rgb, 0.9 * sin(3.14159 * phase));
return out;
}
`;

/** cloud.wgsl */
export const CLOUD_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${GROUND_AT_WGSL}
struct Particle {
position: vec3f,
size: f32,
colour: vec4f,
shape: u32,
seed: f32,
unused: vec2f,
}
@group(0) @binding(2) var<storage, read> particles: array<Particle>;
struct Out {
@builtin(position) position: vec4f,
@location(0) colour: vec4f,
@location(1) local: vec2f,
@location(2) @interpolate(flat) shape: u32,
@location(3) @interpolate(flat) seed: f32,
}
const SHAPE_SMOKE = 0u;
const SHAPE_PUFF = 1u;
const SHAPE_FIRE = 2u;
const SHAPE_GLOW = 3u;
const SHAPE_FLASH = 4u;
const SHAPE_SOFT = 5u;
const SHAPE_FLARE = 6u;
const SHAPE_RING = 7u;
const SHAPE_FLAT = 0x100u;
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let p = particles[instance];
let c = index % 6u;
let sx = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
let sy = select(-1.0, 1.0, c == 1u || c == 2u || c == 4u);
var right = vec3f(1.0, 0.0, 0.0);
var up = vec3f(0.0, 0.0, 1.0);
if ((p.shape & SHAPE_FLAT) == 0u) {
let toEye = normalize(frame.eye.xyz - p.position);
right = cross(vec3f(0.0, 1.0, 0.0), toEye);
right = select(vec3f(1.0, 0.0, 0.0), normalize(right), dot(right, right) > 1e-6);
up = cross(toEye, right);
}
var out: Out;
out.position = frame.viewProjection * vec4f(p.position + (right * sx + up * sy) * p.size, 1.0);
out.colour = p.colour;
out.local = vec2f(sx, sy);
out.shape = p.shape & 0xffu;
out.seed = p.seed;
return out;
}
const GROUND_CELLS = u32(SCENE_GROUND_CELLS);
const GROUND_LIFT = 2.0;
@vertex fn vsGround(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let p = particles[instance];
let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(1, 1), vec2u(0, 0), vec2u(1, 1), vec2u(0, 1));
let k = index / 6u;
let c = corners[index % 6u] + vec2u(k % GROUND_CELLS, k / GROUND_CELLS);
let local = vec2f(c) / f32(GROUND_CELLS) * 2.0 - 1.0;
let x = p.position.x + local.x * p.size;
let z = p.position.z + local.y * p.size;
var out: Out;
out.position = frame.viewProjection * vec4f(x, groundAt(x, z) + GROUND_LIFT, z, 1.0);
out.colour = p.colour;
out.local = local;
out.shape = p.shape & 0xffu;
out.seed = p.seed;
return out;
}
fn cell(i: vec2f) -> f32 {
return fract(sin(dot(i, vec2f(127.1, 311.7))) * 43758.5453);
}
fn noise(p: vec2f) -> f32 {
let i = floor(p);
let f = fract(p);
let u = f * f * (3.0 - 2.0 * f);
let a = mix(cell(i), cell(i + vec2f(1.0, 0.0)), u.x);
let b = mix(cell(i + vec2f(0.0, 1.0)), cell(i + vec2f(1.0, 1.0)), u.x);
return mix(a, b, u.y);
}
fn uneven(shape: u32) -> bool {
return shape == SHAPE_SMOKE || shape == SHAPE_PUFF || shape == SHAPE_FIRE || shape == SHAPE_SOFT;
}
fn texel(shape: u32, r: f32, n: f32) -> vec2f {
let uneven = 0.6 + 0.8 * n;
switch shape {
case SHAPE_SMOKE: { let a = (1.0 - smoothstep(0.35, 1.0, r)) * uneven; return vec2f(0.3 * a, a); }
case SHAPE_PUFF: { let a = 0.6 * (1.0 - smoothstep(0.0, 0.45, r)) * uneven; return vec2f(a, a); }
case SHAPE_FIRE: { return vec2f(0.95 * (1.0 - smoothstep(0.1, 0.75, r)) * uneven, 1.0 - smoothstep(0.55, 1.0, r)); }
case SHAPE_GLOW: { return vec2f(0.85 * exp(-3.2 * r), 1.0 - smoothstep(0.7, 1.0, r)); }
case SHAPE_FLASH: { return vec2f(1.0 - smoothstep(0.35, 0.92, r), 1.0); }
case SHAPE_FLARE: { return vec2f(0.95 * (1.0 - r), 0.7 * smoothstep(0.0, 0.2, r) * (1.0 - r) / 0.8); }
case SHAPE_SOFT: { return vec2f(0.55 * (1.0 - smoothstep(0.1, 0.75, r)), 0.95 * (1.0 - smoothstep(0.3, 0.8, r)) * uneven); }
default: { let e = smoothstep(0.75, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r)); return vec2f(e, e); }
}
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let r = length(in.local);
if (r >= 1.0) { discard; }
var n = 0.5;
if (uneven(in.shape)) { n = noise(in.local * 2.5 + in.seed * 97.0) * 0.6 + noise(in.local * 5.0 + in.seed * 41.0) * 0.4; }
let t = texel(in.shape, r, n);
let a = in.colour.a * t.y;
if (a <= 0.002 && max(in.colour.r, in.colour.g) * t.x <= 0.002) { discard; }
if (frame.mode.x == 1u) {
if (t.y < 0.25 || in.shape == SHAPE_SMOKE || in.shape == SHAPE_PUFF || in.shape == SHAPE_SOFT) { discard; }
return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
}
return vec4f(in.colour.rgb * t.x, a);
}
`;

/** crater.wgsl */
export const CRATER_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${GROUND_AT_WGSL}
@group(0) @binding(2) var<storage, read> craters: array<vec4f>;
@group(0) @binding(3) var atlas: texture_2d<f32>;
@group(0) @binding(4) var normals: texture_2d<f32>;
@group(0) @binding(5) var atlasSampler: sampler;
const GRID = 8u;
const LIFT = 1.5;
const MODULATION = 1.6;
struct Out {
@builtin(position) position: vec4f,
@location(0) uv: vec2f,
@location(1) @interpolate(flat) alphaHeat: vec2f,
@location(2) @interpolate(flat) glowAdd: f32,
}
fn gridCorner(index: u32) -> vec2f {
let cell = index / 6u;
let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
let c = vec2u(cell % GRID, cell / GRID) + corners[index % 6u];
return vec2f(c) / f32(GRID) * 2.0 - 1.0;
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let shape = craters[instance * 5u];
let rect = craters[instance * 5u + 1u];
let fade = craters[instance * 5u + 2u];
let heat = craters[instance * 5u + 3u];
let fadeIn = craters[instance * 5u + 4u].x;
let c = gridCorner(index);
let turn = vec2f(cos(shape.w), sin(shape.w));
let p = shape.xy + vec2f(c.x * turn.x - c.y * turn.y, c.x * turn.y + c.y * turn.x) * shape.z * 0.5;
let life = frame.shots.x - fade.x;
let alpha = clamp(min(1.0, life / fadeIn) * fade.y - life * fade.z, 0.0, fade.w);
let hot = heat.x * exp(-0.033 * max(life - heat.z, 0.0) * heat.y);
var out: Out;
out.position = frame.viewProjection * vec4f(p.x, groundAt(p.x, p.y) + LIFT, p.y, 1.0);
out.uv = mix(rect.xz, rect.yw, c * 0.5 + 0.5);
out.alphaHeat = select(vec2f(alpha, hot), vec2f(0.0), life < 0.0);
out.glowAdd = heat.w;
return out;
}
fn temperature(kelvin: f32) -> vec3f {
let t = clamp(kelvin, 1000.0, 40000.0) / 100.0;
var c: vec3f;
if (t <= 66.0) {
c = vec3f(1.0, 0.39008157 * log(t) - 0.63184144, 0.0);
} else {
c = vec3f(1.29293619 * pow(t - 60.0, -0.13320476), 1.12989086 * pow(t - 60.0, -0.07551485), 1.0);
}
if (t > 19.0 && t < 66.0) { c.z = 0.54320679 * log(t - 10.0) - 1.19625409; }
return clamp(c, vec3f(0.0), vec3f(1.0)) * clamp((kelvin - 300.0) * 0.0005, 0.0, 1.0);
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { discard; }
let tex = textureSample(atlas, atlasSampler, in.uv);
let a = tex.a * tex.a * in.alphaHeat.x;
if (a < 0.003 && in.alphaHeat.y < 300.0) { discard; }
let brightness = dot(tex.rgb, vec3f(0.299, 0.587, 0.114));
let glowChannel = textureSample(normals, atlasSampler, in.uv).a * tex.a;
let hot = temperature(in.alphaHeat.y * glowChannel);
let glow = hot * glowChannel * 12.0 * in.alphaHeat.x + in.glowAdd * dot(hot, vec3f(1.0)) * hot * in.alphaHeat.x;
return vec4f(glow, 1.0 - a + a * MODULATION * brightness);
}
`;

/** include/edge-at.wgsl */
export const EDGE_AT_WGSL = `fn mirroredOnMap(world: vec2f) -> vec2f {
let size = mapSize();
return size - abs(size - abs(world));
}
fn outsideMap(world: vec2f) -> vec2f {
return max(max(-world, world - mapSize()), vec2f(0.0));
}
fn extendedHeight(world: vec2f) -> f32 {
let s = mirroredOnMap(world);
let bend = outsideMap(world) / f32(SCENE_EDGE_BEND);
return terrainAt(s.x, s.y) - dot(bend, bend);
}
fn edgeAlpha(world: vec2f) -> f32 {
let r = outsideMap(world) / mapSize();
return clamp(1.0 + 6.0 * (0.18 - dot(r, r)), 0.0, 1.0);
}
`;

/** edge.wgsl */
export const EDGE_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${TERRAIN_AT_WGSL}
${EDGE_AT_WGSL}
@group(0) @binding(2) var mapTexture: texture_2d<f32>;
@group(0) @binding(3) var mapSampler: sampler;
@group(0) @binding(4) var groundNormals: texture_2d<f32>;
struct Out {
@builtin(position) position: vec4f,
@location(0) world: vec2f,
@location(1) height: f32,
}
fn copyOffset(k: u32) -> vec2i {
let i = select(k, k + 1u, k >= 4u);
return vec2i(i32(i % 3u), i32(i / 3u)) - 1;
}
fn copyAxis(t: f32, offset: i32, size: f32) -> f32 {
let out = t * size * f32(SCENE_EDGE_BAND);
if (offset < 0) { return -out; }
if (offset > 0) { return size + out; }
return t * size;
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) copy: u32) -> Out {
let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
let n = u32(SCENE_EDGE_CELLS);
let quad = index / 6u;
let t = vec2f(vec2u(quad % n, quad / n) + corners[index % 6u]) / f32(n);
let offset = copyOffset(copy);
let size = mapSize();
let world = vec2f(copyAxis(t.x, offset.x, size.x), copyAxis(t.y, offset.y, size.y));
var out: Out;
out.height = extendedHeight(world);
out.position = frame.viewProjection * vec4f(world.x, out.height, world.y, 1.0);
out.world = world;
return out;
}
fn edgeNormal(world: vec2f) -> vec3f {
let size = vec2f(textureDimensions(groundNormals));
let s = mirroredOnMap(world);
let xz = textureSample(groundNormals, mapSampler, (s / frame.terrainScale.x + 0.5) / size).xy;
let flip = select(vec2f(1.0), vec2f(-1.0), outsideMap(world) > vec2f(0.0));
let n = xz * flip;
return vec3f(n.x, sqrt(max(1.0 - dot(n, n), 0.0)), n.y);
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let minimap = textureSample(mapTexture, mapSampler, mirroredOnMap(in.world) / mapSize()).rgb;
let normal = edgeNormal(in.world);
let alpha = edgeAlpha(in.world);
if (frame.mode.x == 1u || alpha <= 0.0) { discard; }
let luma = dot(minimap, LUMA);
let dimmed = minimap - (luma - min(1.0, luma * f32(SCENE_EDGE_BRIGHTNESS)));
let lit = clamp(dimmed * (dot(normal, frame.sun.xyz) * 0.5 + 1.0), vec3f(0.0), vec3f(1.0));
let p = vec3f(in.world.x, in.height, in.world.y);
let seen = hazed(lit, p);
return vec4f(mix(skyAt(normalize(p - frame.eye.xyz)), seen, alpha), 1.0);
}
`;

/** include/view-grid.wgsl */
export const VIEW_GRID_WGSL = `const GRID_LOS = 1u;
const GRID_AIR_LOS = 2u;
const GRID_RADAR = 4u;
const GRID_SONAR = 8u;
fn gridCell(i: i32, j: i32) -> u32 {
let w = i32(frame.view.y);
let h = i32(frame.view.z);
if (i < 0 || j < 0 || i >= w || j >= h) { return 0u; }
let n = u32(j * w + i);
return (viewGrid[n / 4u] >> ((n % 4u) * 8u)) & 0xffu;
}
fn inSight(p: vec3f) -> bool {
if (frame.view.x == 0.0) { return true; }
let c = vec2i(floor(p.xz / frame.view.w));
return (gridCell(c.x, c.y) & (GRID_LOS | GRID_AIR_LOS)) != 0u;
}
`;

/** effect.wgsl */
export const EFFECT_WGSL = `${SHOT_COMMON_WGSL}
struct Effect {
position: vec3f,
frame: f32,
end: vec3f,
radius: f32,
type_: u32,
kind: u32,
weapon: u32,
duration: f32,
}
@group(0) @binding(2) var<storage, read> events: array<Effect>;
@group(0) @binding(3) var<storage, read> viewGrid: array<u32>;
${VIEW_GRID_WGSL}
const EXPLOSION = 1u;
const FIRED = 2u;
const BEAM = 3u;
fn lifetime(type_: u32, radius: f32, duration: f32) -> f32 {
if (type_ == EXPLOSION) { return clamp(8.0 + radius / 12.0, 8.0, 30.0); }
if (type_ == BEAM) { return duration + 6.0; }
return 3.0;
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let e = events[instance];
let type_ = e.type_;
let kind = e.kind;
let weapon = e.weapon;
let radius = e.radius;
let duration = e.duration;
let age = frame.shots.x - e.frame;
let life = lifetime(type_, radius, duration);
var out: Out;
out.pixelClass = CLASS_EFFECT;
out.round = 0u;
let flash = type_ == EXPLOSION || type_ == FIRED;
if (type_ == 0u || age < 0.0 || age > life || (flash && weaponHarmless(weapon))) {
out.position = HIDDEN;
return out;
}
let p = e.position;
if (!inSight(p)) {
out.position = HIDDEN;
return out;
}
let fade = 1.0 - age / life;
if (type_ == BEAM) {
let width = visibleWidth(clamp(radius, 1.0, 8.0) * 2.0, p, 1.5);
segmentCorner(p, e.end, width, index, &out);
out.colour = vec4f(weaponColour(weapon, kind), fade);
return out;
}
var size = 6.0;
var colour = vec3f(1.0, 0.9, 0.6);
if (type_ == EXPLOSION) {
size = max(radius, 6.0) * (0.35 + 0.65 * sqrt(age / life)) * 2.0;
colour = mix(vec3f(1.0, 0.5, 0.15), vec3f(1.0, 0.95, 0.8), fade);
}
discCorner(p, visibleWidth(size, p, select(3.0, 5.0, type_ == EXPLOSION)), index, &out);
out.round = select(ROUND, SHAPED, type_ == EXPLOSION && effect(FX_EXPLOSION_SHAPES));
out.colour = vec4f(colour, fade);
return out;
}
`;

/** fog-fold.wgsl */
export const FOG_FOLD_WGSL = `struct Fold {
carried: f32,
width: f32,
height: f32,
unused: f32,
}
@group(0) @binding(0) var<uniform> fold: Fold;
@group(0) @binding(1) var grid: texture_2d<u32>;
@group(0) @binding(2) var<storage, read> shown: array<u32>;
@group(0) @binding(3) var<storage, read_write> next: array<u32>;
const PER_CELL = f32(SCENE_FOG_TEXELS_PER_CELL);
const GRID_LOS = 1u;
const GRID_RADAR_OR_SONAR = 12u;
fn cell(c: vec2i) -> vec2f {
let size = vec2i(textureDimensions(grid));
let bits = textureLoad(grid, clamp(c, vec2i(0), size - 1), 0).r;
return vec2f(select(0.0, 1.0, (bits & GRID_LOS) != 0u), select(0.0, 1.0, (bits & GRID_RADAR_OR_SONAR) != 0u));
}
fn bspline(f: f32) -> vec4f {
let g = 1.0 - f;
return vec4f(g * g * g, 3.0 * f * f * f - 6.0 * f * f + 4.0, -3.0 * f * f * f + 3.0 * f * f + 3.0 * f + 1.0, f * f * f) / 6.0;
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
let width = u32(fold.width);
if (id.x >= width || id.y >= u32(fold.height)) { return; }
let n = id.y * width + id.x;
let before = unpack4x8unorm(shown[n]);
let s = (vec2f(id.xy) + 0.5) / PER_CELL - 0.5;
let first = vec2i(floor(s)) - 1;
let wx = bspline(fract(s.x));
let wy = bspline(fract(s.y));
var sum = vec2f(0.0);
for (var j = 0; j < 4; j++) {
for (var i = 0; i < 4; i++) {
sum += wx[i] * wy[j] * cell(first + vec2i(i, j));
}
}
next[n] = pack4x8unorm(vec4f(mix(before.rg, before.ba, fold.carried), sum));
}
`;

/** health-bar.wgsl */
export const HEALTH_BAR_WGSL = `${FRAME_WGSL}
@group(0) @binding(1) var<storage, read> bars: array<vec4f>;
struct Out {
@builtin(position) position: vec4f,
@location(0) colour: vec3f,
@location(1) @interpolate(flat) team: u32,
@location(2) uv: vec2f,
@location(3) @interpolate(flat) glyph: u32,
}
const ORDER = array(0u, 1u, 2u, 0u, 2u, 3u);
const MIN_PIXELS = 16.0;
const MAX_PIXELS = 80.0;
const GLYPH_HEIGHT = 2.6;
const GLYPH_MIN_BAR = 40.0;
const FONT = array<u32, 11>(
0x7B6Fu, 0x2C97u, 0x73E7u, 0x73CFu, 0x5BC9u, 0x79CFu, 0x79EFu, 0x7249u, 0x7BEFu, 0x7BCFu, 0x54A5u,
);
fn glyphOf(slot: u32, percent: u32) -> u32 {
if (slot == 0u) { return FONT[10]; }
if (slot == 1u) { return FONT[percent % 10u]; }
return select(0u, FONT[percent / 10u], percent >= 10u);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let bar = bars[instance * 2u];
let extra = bars[instance * 2u + 1u];
let centre = frame.viewProjection * vec4f(bar.xyz, 1.0);
let pixels = clamp(extra.x * frame.viewport.w / max(centre.w, 1e-3), MIN_PIXELS, MAX_PIXELS) * frame.ui.x;
let high = max(3.0, frame.viewport.z * 0.6) * frame.ui.x * frame.ui.y;
let value = clamp(bar.w, 0.0, 1.0);
let isBuild = extra.w > 0.5;
let isGlyph = index >= 12u;
let fill = index >= 6u && !isGlyph;
let c = ORDER[index % 6u];
let u = select(0.0, 1.0, c == 1u || c == 2u);
let vUp = select(0.0, 1.0, c >= 2u);
let down = -extra.z * (high + 2.0);
let inset = select(0.0, 1.0, fill);
var x = -0.5 * pixels + inset + u * select(pixels, (pixels - 2.0) * value, fill);
var y = (vUp - 0.5) * (high - 2.0 * inset) + down;
var glyph = 0u;
if (isGlyph) {
let slot = (index - 12u) / 6u;
let tall = high * GLYPH_HEIGHT;
let wide = tall * 0.62;
x = -0.5 * pixels - 3.0 - wide * f32(slot + 1u) + u * wide * 0.8;
y = (vUp - 0.5) * tall + down;
if (isBuild && pixels >= GLYPH_MIN_BAR) { glyph = glyphOf(slot, u32(value * 100.0)); }
}
let offset = vec2f(x, y) * 2.0 / frame.viewport.xy;
var out: Out;
out.position = vec4f(centre.xy + offset * centre.w, 0.0, centre.w);
if (centre.w <= 0.0 || (isGlyph && glyph == 0u)) { out.position = vec4f(0.0, 0.0, -1.0, 1.0); }
let warm = mix(vec3f(0.9, 0.1, 0.05), vec3f(0.95, 0.85, 0.1), clamp(value * 2.0, 0.0, 1.0));
var colour = mix(warm, vec3f(0.15, 0.85, 0.2), clamp(value * 2.0 - 1.0, 0.0, 1.0));
if (isBuild) { colour = vec3f(1.0); }
out.colour = select(vec3f(0.05), colour, fill || isGlyph);
out.team = u32(extra.y) % 256u;
out.uv = vec2f(u, 1.0 - vUp);
out.glyph = glyph;
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (in.glyph != 0u) {
let cell = vec2u(min(vec2f(2.0, 4.0), floor(in.uv * vec2f(3.0, 5.0))));
if (((in.glyph >> (14u - (cell.y * 3u + cell.x))) & 1u) == 0u) { discard; }
}
if (frame.mode.x == 1u) { return classColour(CLASS_BAR, in.team); }
return vec4f(in.colour, 1.0);
}
`;

/** icon.wgsl */
export const ICON_WGSL = `${FRAME_WGSL}
@group(0) @binding(1) var<storage, read> icons: array<vec4f>;
@group(0) @binding(2) var<storage, read> teams: array<vec4f>;
@group(0) @binding(3) var atlas: texture_2d<f32>;
@group(0) @binding(4) var atlasSampler: sampler;
const ATLAS_CELLS = f32(SCENE_ATLAS_CELLS);
const SELECTED_WHITE = 0.8;
struct Out {
@builtin(position) position: vec4f,
@location(0) uv: vec2f,
@location(1) colour: vec4f,
@location(2) @interpolate(flat) team: u32,
}
const CORNERS = array(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let place = icons[instance * 2u];
let look = icons[instance * 2u + 1u];
let centre = frame.viewProjection * vec4f(place.xyz, 1.0);
let corner = CORNERS[index];
let offset = corner * look.x * 2.0 / frame.viewport.xy;
let team = u32(place.w) % 256u;
let cell = vec2f(f32(u32(look.z) % u32(ATLAS_CELLS)), f32(u32(look.z) / u32(ATLAS_CELLS)));
var out: Out;
out.position = vec4f(centre.xy + offset * centre.w, 0.0, centre.w);
if (centre.w <= 0.0) { out.position = vec4f(0.0, 0.0, -1.0, 1.0); }
out.uv = (cell + vec2f(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5)) / ATLAS_CELLS;
out.colour = vec4f(mix(teams[team].rgb, vec3f(1.0), select(0.0, SELECTED_WHITE, look.w > 0.5)), look.y);
out.team = team;
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let texel = textureSample(atlas, atlasSampler, in.uv);
if (texel.a <= 0.05) { discard; }
if (frame.mode.x == 1u) {
if (texel.a < 0.5) { discard; }
return classColour(CLASS_ICON, in.team);
}
return vec4f(texel.rgb * in.colour.rgb, texel.a * in.colour.a);
}
`;

/** include/fog-shade.wgsl */
export const FOG_SHADE_WGSL = `const FOG_DARK_AT_DEFAULT = 0.45;
const FOG_RADAR_AT_DEFAULT = 0.65;
const COVERAGE_SIGHT = vec3f(0.25, 1.0, 0.35);
const COVERAGE_RADAR = vec3f(0.3, 0.55, 1.0);
const FOG_PER_CELL = SCENE_FOG_TEXELS_PER_CELL;
fn fogTexel(i: vec2i) -> vec4f {
let size = vec2i(frame.view.yz) * FOG_PER_CELL;
let c = clamp(i, vec2i(0), size - 1);
return unpack4x8unorm(fogField[u32(c.y * size.x + c.x)]);
}
fn fogLevels(world: vec2f) -> vec2f {
let c = world / frame.view.w * f32(FOG_PER_CELL) - 0.5;
let i = vec2i(floor(c));
let f = c - floor(c);
let v = mix(
mix(fogTexel(i), fogTexel(i + vec2i(1, 0)), f.x),
mix(fogTexel(i + vec2i(0, 1)), fogTexel(i + vec2i(1, 1)), f.x),
f.y,
);
return vec2f(mix(v.r, v.b, frame.fog.x), mix(v.g, v.a, frame.fog.x));
}
fn fogDark() -> f32 { return 1.0 - (1.0 - FOG_DARK_AT_DEFAULT) * frame.ui.w; }
fn fogRadar() -> f32 { return 1.0 - (1.0 - FOG_RADAR_AT_DEFAULT) * frame.ui.w; }
fn fogShade(world: vec2f) -> f32 {
if (frame.view.x == 0.0) { return 1.0; }
let levels = fogLevels(world);
return mix(mix(fogDark(), fogRadar(), levels.y), 1.0, levels.x);
}
fn coverageShade(colour: vec3f, levels: vec2f) -> vec3f {
let dim = colour * fogDark();
let tint = mix(COVERAGE_RADAR, COVERAGE_SIGHT, levels.x);
let lit = colour * 0.55 + tint * 0.45;
return mix(dim, lit, max(levels.x, levels.y));
}
fn fogged(colour: vec3f, world: vec2f) -> vec3f {
if (frame.view.x == 0.0) { return colour; }
if (frame.fog.y == 0.0) { return colour * fogShade(world); }
return coverageShade(colour, fogLevels(world));
}
`;

/** include/sea-floor.wgsl */
export const SEA_FLOOR_WGSL = `const SMF_INTENSITY_MULT = 210.0 / 256.0 + 1.0 / 256.0 - 1.0 / 2048.0 - 1.0 / 4096.0;
const SHALLOW_DEPTH = 10.0;
fn seaFloor(shade: vec3f, light: f32, y: f32) -> vec3f {
if (frame.water.w < 0.5 || y >= 0.0) { return shade; }
let depth = -y;
let water = max(frame.waterMin.rgb, frame.waterBase.rgb - frame.waterAbsorb.rgb * min(depth, 1023.0));
let sun = min(light * 2.0 + 0.4, 1.0);
return mix(shade, water * SMF_INTENSITY_MULT * sun, min(depth / SHALLOW_DEPTH, 1.0));
}
`;

/** include/water-over.wgsl */
export const WATER_OVER_WGSL = `fn shoreCover(depth: f32, change: f32) -> f32 {
return clamp(depth / max(change, 1e-4) + 0.5, 0.0, 1.0);
}
fn shallowScale(depth: f32, v: vec3f) -> f32 {
return clamp(depth / max(v.y, 0.05) / SHORE_DEPTH, 0.0, 1.0);
}
const SHORE_DEPTH = 3.0;
const WAVE_SIZE = 256.0;
const WAVE_AMPLITUDE = 0.9;
const WAVE_DRIFT = 0.001;
fn waveNormal(world: vec2f, footprint: f32) -> vec3f {
if (!effect(FX_WATER_WAVES)) { return vec3f(0.0, 1.0, 0.0); }
let drift = frame.waterFresnel.z * WAVE_DRIFT;
var sum = vec3f(0.0);
var scale = 1.0 / 1024.0;
var strength = WAVE_AMPLITUDE;
for (var i = 0; i < 4; i++) {
let uv = world * scale + vec2f(select(drift, -drift, i == 1));
let level = max(log2(footprint * scale * WAVE_SIZE), 0.0);
sum += (textureSampleLevel(waveTexture, waveSampler, uv, level).rgb * 2.0 - 1.0) * strength;
scale *= 3.0;
strength *= WAVE_AMPLITUDE;
}
return normalize(sum).xzy;
}
const WATER_SKY = vec3f(0.55, 0.66, 0.80);
fn waterOver(v: vec3f, n: vec3f, shallow: f32) -> vec4f {
let cosine = max(dot(v, n), 0.0);
let angle = 1.0 - cosine;
let ambient = smoothstep(-1.3, 0.0, -cosine) * frame.waterBase.w;
let share = 0.1 + 0.1 * frame.waterAbsorb.w * shallow;
var colour = (frame.water.rgb * 0.4 + vec3f(ambient)) * share;
var below = 1.0 - share;
if (effect(FX_WATER_SKY)) {
let fresnel = clamp((frame.waterSpecular.w + frame.waterFresnel.x * pow(angle, frame.waterFresnel.y)) * shallow, 0.0, 1.0);
colour = mix(colour, WATER_SKY, fresnel);
below *= 1.0 - fresnel;
let mirrored = reflect(-frame.sun.xyz, n);
let highlight = angle * pow(max(dot(mirrored, v), 0.0), frame.waterMin.w) * shallow;
colour += frame.waterSpecular.rgb * highlight;
}
return vec4f(colour, 1.0 - below);
}
fn waterAt(world: vec2f, depth: f32, cover: f32, footprint: f32) -> vec4f {
return waterWith(world, waveNormal(world, footprint), depth, cover);
}
fn waterWith(world: vec2f, n: vec3f, depth: f32, cover: f32) -> vec4f {
let p = vec3f(world.x, 0.0, world.y);
let v = normalize(frame.eye.xyz - p);
let c = waterOver(v, n, shallowScale(depth, v)) * cover;
return vec4f(mix(c.rgb, HAZE_COLOUR * c.a, hazeAt(p)), c.a);
}
`;

/** minimap.wgsl */
export const MINIMAP_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${TERRAIN_AT_WGSL}
${SEA_FLOOR_WGSL}
struct Minimap {
rect: vec4f,
map: vec4f,
corners: array<vec4f, 2>,
}
@group(0) @binding(9) var<uniform> minimap: Minimap;
@group(0) @binding(2) var<storage, read> dots: array<vec4f>;
@group(0) @binding(3) var<storage, read> teams: array<vec4f>;
@group(0) @binding(4) var mapTexture: texture_2d<f32>;
@group(0) @binding(5) var mapSampler: sampler;
@group(0) @binding(6) var<storage, read> fogField: array<u32>;
@group(0) @binding(7) var<storage, read> orders: array<vec4f>;
@group(0) @binding(8) var<storage, read> shapes: array<vec4f>;
${FOG_SHADE_WGSL}
const DOT_UNIT = 0u;
const DOT_RADAR = 1u;
const DOT_GHOST = 2u;
const DOT_SELECTED = 3u;
const RADAR_COLOUR = vec3f(0.75, 0.75, 0.75);
const OUTLINE = vec4f(1.0, 1.0, 1.0, 0.85);
const QUAD = array(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1));
fn clipOf(p: vec2f) -> vec4f {
let px = minimap.rect.xy + p;
return vec4f(px.x / frame.viewport.x * 2.0 - 1.0, 1.0 - px.y / frame.viewport.y * 2.0, 0.0, 1.0);
}
fn toMinimap(world: vec2f) -> vec2f {
return world / minimap.map.xy * minimap.rect.zw;
}
struct MapOut {
@builtin(position) position: vec4f,
@location(0) uv: vec2f,
}
@vertex fn vsMap(@builtin(vertex_index) index: u32) -> MapOut {
var out: MapOut;
out.uv = QUAD[index];
out.position = clipOf(out.uv * minimap.rect.zw);
return out;
}
@fragment fn fsMap(in: MapOut) -> @location(0) vec4f {
let world = in.uv * minimap.map.xy;
let picture = textureSample(mapTexture, mapSampler, in.uv).rgb;
let colour = picture * seaFloor(vec3f(1.0), 1.0, terrainAt(world.x, world.y));
return vec4f(fogged(colour, world), 1.0);
}
struct DotOut {
@builtin(position) position: vec4f,
@location(0) local: vec2f,
@location(1) @interpolate(flat) colour: vec3f,
@location(2) @interpolate(flat) hollow: f32,
@location(3) @interpolate(flat) half: f32,
}
@vertex fn vsDot(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> DotOut {
let dot = dots[instance];
let code = u32(dot.w);
let kind = code / 256u;
let ratio = minimap.map.z;
let perElmo = minimap.rect.z / minimap.map.x;
var size = clamp(dot.z * 2.0 * perElmo, 2.0 * ratio, 9.0 * ratio);
if (kind == DOT_RADAR) { size = 2.0 * ratio; }
let corner = QUAD[index] * 2.0 - 1.0;
var out: DotOut;
out.half = size * 0.5;
out.local = corner * out.half;
out.position = clipOf(toMinimap(dot.xy) + out.local);
out.colour = teams[code % 256u].rgb;
if (kind == DOT_RADAR) { out.colour = RADAR_COLOUR; }
if (kind == DOT_SELECTED) { out.colour = vec3f(1.0); }
out.hollow = select(0.0, ratio, kind == DOT_GHOST);
return out;
}
@fragment fn fsDot(in: DotOut) -> @location(0) vec4f {
let inside = in.half - max(abs(in.local.x), abs(in.local.y));
if (in.hollow > 0.0 && inside > in.hollow) { discard; }
return vec4f(in.colour, 1.0);
}
struct ShapeOut {
@builtin(position) position: vec4f,
@location(0) local: vec2f,
@location(1) @interpolate(flat) half: vec2f,
@location(2) @interpolate(flat) fill: vec4f,
@location(3) @interpolate(flat) line: vec4f,
@location(4) @interpolate(flat) params: vec2f,
}
@vertex fn vsShape(@builtin(vertex_index) index: u32, @builtin(instance_index) i: u32) -> ShapeOut {
let geometry = shapes[i * 4u];
let params = shapes[i * 4u + 3u];
let half = geometry.zw * minimap.rect.zw / minimap.map.xy;
let width = params.y * minimap.map.z;
let local = (QUAD[index] * 2.0 - 1.0) * (half + width);
var out: ShapeOut;
out.position = clipOf(toMinimap(geometry.xy) + local);
out.local = local;
out.half = half;
out.fill = shapes[i * 4u + 1u];
out.line = shapes[i * 4u + 2u];
out.params = vec2f(params.x, width);
return out;
}
fn outside(in: ShapeOut) -> f32 {
if (in.params.x == 1.0) {
let q = abs(in.local) - in.half;
return max(q.x, q.y);
}
return (length(in.local / in.half) - 1.0) * min(in.half.x, in.half.y);
}
@fragment fn fsShape(in: ShapeOut) -> @location(0) vec4f {
let d = outside(in);
if (d > 0.0) { discard; }
return select(in.fill, in.line, d > -in.params.y);
}
fn lineCorner(a: vec2f, b: vec2f, index: u32) -> vec4f {
let along = b - a;
let span = max(length(along), 1e-6);
let normal = vec2f(-along.y, along.x) / span;
let q = QUAD[index];
return clipOf(a + along * q.x + normal * (q.y - 0.5) * minimap.map.z);
}
struct OrderOut {
@builtin(position) position: vec4f,
@location(0) colour: vec4f,
}
@vertex fn vsOrder(@builtin(vertex_index) index: u32, @builtin(instance_index) i: u32) -> OrderOut {
var out: OrderOut;
out.position = lineCorner(toMinimap(orders[i * 3u].xz), toMinimap(orders[i * 3u + 1u].xz), index);
out.colour = vec4f(orders[i * 3u + 2u].rgb, 0.9);
return out;
}
@fragment fn fsOrder(in: OrderOut) -> @location(0) vec4f {
return in.colour;
}
fn corner(k: u32) -> vec2f {
let pair = minimap.corners[(k % 4u) / 2u];
return select(pair.xy, pair.zw, k % 2u == 1u);
}
@vertex fn vsLine(@builtin(vertex_index) index: u32, @builtin(instance_index) side: u32) -> @builtin(position) vec4f {
let a = toMinimap(corner(side));
let b = toMinimap(corner(side + 1u));
let along = b - a;
let span = max(length(along), 1e-6);
let normal = vec2f(-along.y, along.x) / span;
let q = QUAD[index];
return clipOf(a + along * q.x + normal * (q.y - 0.5) * minimap.map.z);
}
@fragment fn fsLine() -> @location(0) vec4f {
return OUTLINE;
}
`;

/** model.wgsl */
export const MODEL_WGSL = `${FRAME_WGSL}
override FEATURES: bool = false;
override GHOST: bool = false;
const GHOST_FREE = vec4f(0.7, 1.0, 1.0, 0.4);
const GHOST_BLOCKED = vec4f(1.0, 0.5, 0.5, 0.4);
const GHOST_QUEUED = vec4f(0.9, 0.9, 0.9, 0.3);
@group(0) @binding(1) var<storage, read> units: array<vec4f>;
@group(0) @binding(2) var<storage, read> teams: array<vec4f>;
@group(0) @binding(3) var<storage, read> pieces: array<vec4f>;
@group(1) @binding(0) var tex1: texture_2d<f32>;
@group(1) @binding(1) var tex2: texture_2d<f32>;
@group(1) @binding(2) var modelSampler: sampler;
@group(1) @binding(3) var normalTex: texture_2d<f32>;
@group(1) @binding(4) var<uniform> surface: vec4f;
fn mappedNormal(n: vec3f, dp: mat2x3f, duv: mat2x2f, texel: vec3f) -> vec3f {
let dp2perp = cross(dp[1], n);
let dp1perp = cross(n, dp[0]);
let t = dp2perp * duv[0].x + dp1perp * duv[1].x;
let b = dp2perp * duv[0].y + dp1perp * duv[1].y;
let scale = inverseSqrt(max(max(dot(t, t), dot(b, b)), 1e-20));
let local = texel * 2.0 - 1.0;
return normalize(t * scale * local.x + b * scale * local.y + n * local.z);
}
const MIN_ROUGHNESS = 0.04;
const ENV_AMBIENT = 0.23;
const BRIGHTNESS = 1.5;
const FEATURE_BRIGHTNESS = 1.3;
const ENV_ZENITH = vec3f(0.70, 0.66, 0.58);
const ENV_HORIZON = vec3f(0.62, 0.58, 0.50);
const ENV_GROUND = vec3f(0.30, 0.27, 0.22);
fn environment(r: vec3f, roughness: f32) -> vec3f {
let sharp = select(mix(ENV_HORIZON, ENV_GROUND, smoothstep(0.0, 0.4, -r.y)), mix(ENV_HORIZON, ENV_ZENITH, smoothstep(0.0, 0.8, r.y)), r.y >= 0.0);
return mix(sharp, (ENV_ZENITH + ENV_HORIZON + ENV_GROUND) / 3.0, roughness);
}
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
let shadow = smoothstep(0.0, 0.35, nDotLu);
let f0 = mix(vec3f(0.04), albedo, metal);
let f90 = vec3f(clamp(max(f0.r, max(f0.g, f0.b)) * 50.0, 0.0, 1.0));
let brdf = envBrdf(nDotV, roughness);
let compensation = clamp(1.0 + f0 * (1.0 / max(brdf.x, 1e-4) - 1.0), vec3f(1.0), vec3f(2.0));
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
@location(6) @interpolate(flat) drawHeight: f32,
@location(7) height: f32,
@location(8) @interpolate(flat) built: f32,
}
const NANO_LINE = 100.0;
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
out.position = vec4f(0.0, 0.0, -1.0, 1.0);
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
fn modelScale(id: f32) -> f32 {
if (!FEATURES || surface.w < 0.5) { return 1.0; }
return fract(id * 0.01) * 0.2 + 0.9;
}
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
`;

/** order.wgsl */
export const ORDER_WGSL = `${FRAME_WGSL}
@group(0) @binding(1) var<storage, read> segments: array<vec4f>;
const NEAR = 1e-3;
const DASH = 16.0;
const GAP = 0.25;
const CORNERS = array(vec2f(0, -1), vec2f(1, -1), vec2f(1, 1), vec2f(0, -1), vec2f(1, 1), vec2f(0, 1));
struct Out {
@builtin(position) position: vec4f,
@location(0) colour: vec4f,
@location(1) along: f32,
@location(2) @interpolate(flat) dashed: f32,
}
fn inFront(p: vec4f, q: vec4f) -> vec4f {
if (p.w >= NEAR) { return p; }
return mix(p, q, (NEAR - p.w) / (q.w - p.w));
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) i: u32) -> Out {
let a = segments[i * 3u];
let b = segments[i * 3u + 1u];
var out: Out;
out.colour = segments[i * 3u + 2u];
out.dashed = b.w;
let ca = frame.viewProjection * vec4f(a.xyz, 1.0);
let cb = frame.viewProjection * vec4f(b.xyz, 1.0);
if (ca.w < NEAR && cb.w < NEAR) { out.position = vec4f(0.0, 0.0, -1.0, 1.0); return out; }
let pa = inFront(ca, cb);
let pb = inFront(cb, ca);
let half = frame.viewport.xy * 0.5;
let sa = pa.xy / pa.w * half;
let sb = pb.xy / pb.w * half;
let length_ = length(sb - sa);
let dir = select(vec2f(1.0, 0.0), (sb - sa) / length_, length_ > 1e-4);
let normal = vec2f(-dir.y, dir.x);
let c = CORNERS[index];
let end = select(pa, pb, c.x > 0.5);
let s = select(sa, sb, c.x > 0.5) + (normal * c.y + dir * (c.x * 2.0 - 1.0)) * a.w * 0.5;
out.position = vec4f(s / half * end.w, end.z, end.w);
out.along = c.x * length_;
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (in.dashed > 0.5) {
let time = select(0.0, frame.shots.x, frame.shots.x > -1e30);
if (fract((in.along - time) / DASH) < GAP) { discard; }
}
if (frame.mode.x == 1u) { return classColour(CLASS_ORDER, 0u); }
return in.colour;
}
`;

/** projectile.wgsl */
export const PROJECTILE_WGSL = `${SHOT_COMMON_WGSL}
struct Projectile {
position: vec3f,
frame: f32,
velocity: vec3f,
born: f32,
acceleration: vec3f,
kindWeapon: u32,
}
@group(0) @binding(2) var<storage, read> slots: array<Projectile>;
@group(0) @binding(3) var<storage, read> viewGrid: array<u32>;
${VIEW_GRID_WGSL}
fn predicted(p: Projectile, k: f32) -> vec3f {
return p.position + k * p.velocity + (k * (k + 1.0) * 0.5) * p.acceleration;
}
fn trail(kind: u32) -> f32 {
switch kind {
case 3u, 4u: { return 2.5; }
case 7u: { return 8.0; }
case 12u: { return 0.5; }
default: { return 1.5; }
}
}
fn isRocket(kind: u32) -> bool {
return kind == 5u || kind == 6u;
}
const TORPEDO = 7u;
const TORPEDO_WAKE = vec3f(0.35, 0.65, 0.9);
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) slot: u32) -> Out {
let p = slots[slot];
let kind = p.kindWeapon & 0xffffu;
let weapon = p.kindWeapon >> 16u;
let now = frame.shots.x;
let k = now - p.frame;
var out: Out;
out.pixelClass = CLASS_SHOT;
out.round = 0u;
out.position = HIDDEN;
if (kind == 0u || now < p.born) { return out; }
let head = predicted(p, k);
if (!inSight(head)) { return out; }
let corner = index % 6u;
if (isRocket(kind)) {
let flame = weaponFlame(weapon);
let motion = p.velocity + (k + 0.5) * p.acceleration;
let along = select(vec3f(0.0, 1.0, 0.0), normalize(motion), dot(motion, motion) > 1e-8);
if (index >= 6u) {
if (flame.z <= 0.0) { return out; }
discCorner(head - along * flame.x * 0.4, flame.z * 2.2, corner, &out);
out.round = GLOW;
return out;
}
let width = visibleWidth(flame.y * 2.0, head, 2.0);
segmentCorner(head - along * flame.x, head, width, corner, &out);
out.round = FLAME;
out.colour = vec4f(1.0);
return out;
}
if (index >= 6u) { return out; }
let size = weaponSize(weapon);
var width = clamp(size.x, 1.5, 6.0) * 1.5;
var colour = weaponColour(weapon, kind);
if (kind == TORPEDO) {
width = 1.5;
colour = TORPEDO_WAKE;
}
segmentCorner(predicted(p, k - trail(kind)), head, visibleWidth(width, head, 2.0), corner, &out);
out.colour = vec4f(colour, 1.0);
return out;
}
`;

/** range-ring.wgsl */
export const RANGE_RING_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${GROUND_AT_WGSL}
@group(0) @binding(2) var<storage, read> rings: array<vec4f>;
const SEGMENTS = u32(SCENE_RANGE_SEGMENTS);
const LIFT = f32(SCENE_RANGE_LIFT);
const LIFT_PER_DISTANCE = f32(SCENE_RANGE_LIFT_PER_DISTANCE);
struct Out {
@builtin(position) position: vec4f,
@location(0) colour: vec4f,
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let ring = rings[instance * 3u];
let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
let c = corners[index % 6u];
let segment = index / 6u + c.x;
let arc = rings[instance * 3u + 2u];
let angle = mix(arc.x, arc.y, f32(segment) / f32(SEGMENTS));
let direction = vec2f(cos(angle), sin(angle));
let middle = vec2f(ring.x, ring.y) + direction * ring.z;
let ground = groundAt(middle.x, middle.y);
let away = distance(frame.eye.xyz, vec3f(middle.x, ground, middle.y));
let height = ground + LIFT + away * LIFT_PER_DISTANCE;
let reach = 0.5 * ring.w * away / frame.viewport.w;
let p = middle + direction * reach * select(-1.0, 1.0, c.y == 1u);
var out: Out;
out.position = frame.viewProjection * vec4f(p.x, height, p.y, 1.0);
var colour = rings[instance * 3u + 1u];
if (arc.w > 0.0) {
let centre = distance(frame.eye.xyz, vec3f(ring.x, groundAt(ring.x, ring.y), ring.y));
colour.a *= clamp((arc.w - centre) / max(arc.w - arc.z, 1.0), 0.0, 1.0);
}
out.colour = colour;
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { return classColour(CLASS_SELECTION, 0u); }
return in.colour;
}
`;

/** selection.wgsl */
export const SELECTION_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${GROUND_AT_WGSL}
@group(0) @binding(2) var<storage, read> rings: array<vec4f>;
@group(0) @binding(3) var<storage, read> teams: array<vec4f>;
const SEGMENTS = u32(SCENE_RING_SEGMENTS);
const INNER = SCENE_RING_INNER;
const LIFT = f32(SCENE_RING_LIFT);
struct Out {
@builtin(position) position: vec4f,
@location(0) colour: vec4f,
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let ring = rings[instance];
let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
let c = corners[index % 6u];
let segment = index / 6u + c.x;
let angle = f32(segment % SEGMENTS) / f32(SEGMENTS) * 6.2831853;
let r = ring.z * select(INNER, 1.0, c.y == 1u);
let x = ring.x + cos(angle) * r;
let z = ring.y + sin(angle) * r;
var out: Out;
out.position = frame.viewProjection * vec4f(x, groundAt(x, z) + LIFT, z, 1.0);
out.colour = vec4f(teams[u32(ring.w) % 256u].rgb, frame.ui.z);
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { return classColour(CLASS_SELECTION, 0u); }
return in.colour;
}
`;

/** sky.wgsl */
export const SKY_WGSL = `${FRAME_WGSL}
struct Out {
@builtin(position) position: vec4f,
@location(0) direction: vec3f,
}
const FACES = array(0u, 1u, 3u, 0u, 3u, 2u, 4u, 6u, 7u, 4u, 7u, 5u, 0u, 4u, 5u, 0u, 5u, 1u, 2u, 3u, 7u, 2u, 7u, 6u, 0u, 2u, 6u, 0u, 6u, 4u, 1u, 5u, 7u, 1u, 7u, 3u);
@vertex fn vs(@builtin(vertex_index) index: u32) -> Out {
let c = FACES[index];
let corner = vec3f(f32(c & 1u), f32((c >> 1u) & 1u), f32((c >> 2u) & 1u)) * 2.0 - 1.0;
let clip = frame.viewProjection * vec4f(frame.eye.xyz + corner * 16.0, 1.0);
var out: Out;
out.position = clip.xyww;
out.direction = corner;
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { discard; }
return vec4f(skyAt(normalize(in.direction)), 1.0);
}
`;

/** terrain.wgsl */
export const TERRAIN_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${TERRAIN_AT_WGSL}
@group(0) @binding(2) var mapTexture: texture_2d<f32>;
@group(0) @binding(3) var mapSampler: sampler;
struct Ground {
flags: vec4u,
flips: vec4u,
pages: vec4f,
splatScales: vec4f,
splatMults: vec4f,
ambient: vec4f,
diffuse: vec4f,
specular: vec4f,
specularTex: vec4u,
}
@group(0) @binding(4) var<uniform> ground: Ground;
@group(0) @binding(5) var tiles: texture_2d_array<f32>;
@group(0) @binding(6) var distribution: texture_2d<f32>;
@group(0) @binding(7) var splatNormals: texture_2d_array<f32>;
@group(0) @binding(8) var blendNormals: texture_2d<f32>;
@group(0) @binding(9) var repeatSampler: sampler;
@group(0) @binding(10) var<storage, read> fogField: array<u32>;
@group(0) @binding(14) var waveTexture: texture_2d<f32>;
@group(0) @binding(15) var waveSampler: sampler;
@group(0) @binding(11) var groundNormals: texture_2d<f32>;
@group(0) @binding(12) var specularTex: texture_2d<f32>;
@group(0) @binding(13) var<storage, read> drawnTiles: array<vec4u>;
${FOG_SHADE_WGSL}
${WATER_OVER_WGSL}
${SEA_FLOOR_WGSL}
const TILE_FADE = vec2f(2.5, 3.5);
struct Out {
@builtin(position) position: vec4f,
@location(0) height: f32,
@location(1) uv: vec2f,
@location(2) world: vec2f,
@location(3) normal: vec3f,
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
fn sideStep(tile: vec4u, side: u32, on: bool) -> u32 {
let neighbour = (tile.w >> (8u * side)) & 0xffu;
return select(tile.z, max(tile.z, neighbour), on);
}
fn snapped(v: u32, e: u32) -> u32 {
return (v + e / 2u) / e * e;
}
fn mapUv(uv: vec2f, flipped: u32) -> vec2f {
return select(uv, vec2f(uv.x, 1.0 - uv.y), flipped == 1u);
}
fn tileColour(world: vec2f, dx: vec2f, dy: vec2f) -> vec3f {
let p = world / ground.pages.z;
let page = clamp(floor(p), vec2f(0.0), ground.pages.xy - 1.0);
let layer = i32(page.y * ground.pages.x + page.x);
return textureSampleGrad(tiles, mapSampler, p - page, layer, dx, dy).rgb;
}
fn stn(n: vec3f, t: vec3f) -> vec3f {
let tTangent = normalize(cross(n, vec3f(-1.0, 0.0, 0.0)));
let sTangent = cross(n, tTangent);
return sTangent * t.x + tTangent * t.y + n * t.z;
}
fn gridNormal(x: i32, z: i32, d: i32) -> vec3f {
let s = frame.terrainScale.x;
return vec3f(heightAt(x - d, z) - heightAt(x + d, z), 2.0 * f32(d) * s, heightAt(x, z - d) - heightAt(x, z + d));
}
fn groundNormal(in: Out) -> vec3f {
if (effect(FX_GROUND_NORMALS)) { return surfaceNormal(in.world); }
return normalize(in.normal);
}
fn surfaceNormal(world: vec2f) -> vec3f {
let size = vec2f(textureDimensions(groundNormals));
let xz = textureSample(groundNormals, mapSampler, (world / frame.terrainScale.x + 0.5) / size).xy;
return vec3f(xz.x, sqrt(max(1.0 - dot(xz, xz), 0.0)), xz.y);
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let surface = groundNormal(in);
let height = terrainAt(in.world.x, in.world.y);
let cover = shoreCover(-height, fwidth(height));
let minimap = textureSample(mapTexture, mapSampler, in.uv).rgb;
let pageDx = dpdx(in.world) / ground.pages.z;
let pageDy = dpdy(in.world) / ground.pages.z;
let footprint = max(length(dpdx(in.world)), length(dpdy(in.world)));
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
if (outsideHas(OUTSIDE_VOID_WATER) && height < 0.0) { discard; }
if (frame.mode.x == 1u) { return classColour(CLASS_TERRAIN, 0u); }
let colour = fogged(groundColour(in, height, surface, minimap, footprint, tile, cofac, n0, n1, n2, n3, blend, spec), in.world);
let seen = hazed(colour, vec3f(in.world.x, height, in.world.y));
return vec4f(underWater(seen, in, -height, cover, footprint), 1.0);
}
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
if (ground.flags.x == 0u) {
let d = max(dot(surface, frame.sun.xyz), 0.0);
return minimap * seaFloor(vec3f(0.6 + 0.4 * d), d, height);
}
let near = 1.0 - smoothstep(TILE_FADE.x, TILE_FADE.y, log2(max(footprint, 1e-6)));
let diffuse = mix(minimap, tile, near);
var normal = surface;
if (ground.flags.z == 1u) {
normal = normalize(mix(normal, stn(surface, blend.xyz * 2.0 - 1.0), blend.a));
}
var detail = 0.0;
if (ground.flags.y == 1u) {
let strength = min(1.0, dot(cofac, vec4f(1.0)));
var splat = n0 * cofac.r + n1 * cofac.g + n2 * cofac.b + n3 * cofac.a;
splat.y = max(splat.y, 0.01);
if (ground.flags.w == 1u) { detail = clamp(splat.a, -1.0, 1.0); }
normal = normalize(mix(normal, normalize(stn(surface, splat.xyz)), strength));
}
let light = max(dot(normal, frame.sun.xyz), 0.0);
let shade = (ground.ambient.rgb + ground.diffuse.rgb * light) * SMF_INTENSITY_MULT;
return (diffuse + detail) * seaFloor(shade, light, height) + groundSpecular(in, height, normal, spec);
}
fn groundSpecular(in: Out, height: f32, normal: vec3f, spec: vec4f) -> vec3f {
if (!effect(FX_GROUND_SPECULAR)) { return vec3f(0.0); }
let v = normalize(frame.eye.xyz - vec3f(in.world.x, height, in.world.y));
let h = normalize(frame.sun.xyz + v);
let mapped = ground.specularTex.x == 1u;
let colour = select(ground.specular.rgb, spec.rgb, mapped);
let exponent = select(frame.modelAmbient.w, spec.a * 16.0, mapped);
return colour * pow(clamp(dot(normal, h), 0.001, 1.0), exponent);
}
`;

/** trail.wgsl */
export const TRAIL_WGSL = `${SHOT_COMMON_WGSL}
struct Piece {
tail: vec3f,
frame: f32,
head: vec3f,
word: u32,
}
@group(0) @binding(2) var<storage, read> pieces: array<Piece>;
@group(0) @binding(3) var<storage, read> viewGrid: array<u32>;
${VIEW_GRID_WGSL}
const FIRST_PIECE = 1u;
const BUBBLE_PIECE = 2u;
fn smokeFade(t: f32, e: vec3f, dir: vec3f) -> f32 {
return clamp((1.0 - t) * (0.7 + abs(dot(e, dir))), 0.0, 1.0);
}
fn bubbleCorner(p: Piece, age: f32, c: u32, out: ptr<function, Out>) {
let life = p.head.x;
let at = p.tail + vec3f(0.0, 0.2 * age, 0.0);
if (age > life || at.y > 0.0) { return; }
let size = p.head.y * (1.0 - 0.6 * pow(0.8, age)) + 0.01 * age;
discCorner(at, visibleWidth(size * 2.0, at, 1.0), c, out);
(*out).round = BUBBLE;
(*out).colour = vec4f(1.0, 1.0, 1.0, p.head.z);
}
fn smokeCorner(p: Piece, weapon: u32, age: f32, c: u32, out: ptr<function, Out>) {
let smoke = weaponSmoke(weapon);
let life = max(smoke.x, 1.0);
if (age > life + 1.0 || !inSight(p.head)) { return; }
let newer = c == 1u || c == 2u || c == 4u;
let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
let end = select(p.tail, p.head, newer);
let t = select(age + 1.0, age, newer) / life;
var dir = p.head - p.tail;
dir = select(vec3f(0.0, 1.0, 0.0), normalize(dir), dot(dir, dir) > 1e-8);
let e = normalize(end - frame.eye.xyz);
var across = cross(e, dir);
across = select(vec3f(1.0, 0.0, 0.0), normalize(across), dot(across, across) > 1e-8);
let half = visibleWidth((1.0 + t * smoke.y) * 2.0, end, 1.0) * 0.5;
(*out).position = frame.viewProjection * vec4f(end + across * side * half, 1.0);
(*out).local = vec2f(side, select(0.0, 1.0, newer));
var fade = smokeFade(t, e, dir) * smoke.w;
if (!newer && (p.word & FIRST_PIECE) != 0u) { fade = 0.0; }
(*out).colour = vec4f(vec3f(smoke.z), fade);
(*out).round = SMOKE;
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let p = pieces[instance];
let weapon = p.word >> 16u;
let age = frame.shots.x - p.frame;
var out: Out;
out.pixelClass = CLASS_EFFECT;
out.round = 0u;
out.position = HIDDEN;
if (age < 0.0) { return out; }
if ((p.word & BUBBLE_PIECE) != 0u) { bubbleCorner(p, age, index, &out); }
else { smokeCorner(p, weapon, age, index, &out); }
return out;
}
`;

/** unit.wgsl */
export const UNIT_WGSL = `${FRAME_WGSL}
override FEATURES: bool = false;
@group(0) @binding(1) var<storage, read> units: array<vec4f>;
@group(0) @binding(2) var<storage, read> defs: array<vec4f>;
@group(0) @binding(3) var<storage, read> teams: array<vec4f>;
struct Out {
@builtin(position) position: vec4f,
@location(0) normal: vec3f,
@location(1) @interpolate(flat) team: u32,
@location(2) @interpolate(flat) marker: u32,
@location(3) local: vec2f,
@location(4) @interpolate(flat) fade: f32,
@location(5) @interpolate(flat) shape: u32,
@location(6) world: vec3f,
}
const NORMALS = array(vec3f(1, 0, 0), vec3f(-1, 0, 0), vec3f(0, 1, 0), vec3f(0, -1, 0), vec3f(0, 0, 1), vec3f(0, 0, -1));
const ORDER = array(0u, 1u, 2u, 0u, 2u, 3u);
const TREE = 1u;
fn square(c: u32) -> vec2f {
return vec2f(select(-1.0, 1.0, c == 1u || c == 2u), select(-1.0, 1.0, c >= 2u));
}
fn corner(f: u32, c: u32) -> vec3f {
let n = NORMALS[f];
var u = vec3f(0, 1, 0);
if (f == 2u || f == 3u) { u = vec3f(0, 0, 1); }
let v = cross(n, u);
let q = square(c);
return n + u * q.x + v * q.y;
}
fn markerVertex(index: u32, centre: vec4f) -> vec4f {
if (index >= 6u) { return vec4f(0.0, 0.0, -2.0, 1.0); }
let offset = square(ORDER[index]) * frame.viewport.z / frame.viewport.xy;
return vec4f(centre.xy + offset * centre.w, centre.z - 0.002 * centre.w, centre.w);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let place = units[instance * 3u];
let q = units[instance * 3u + 1u];
let extra = units[instance * 3u + 2u];
let team = u32(place.w);
let def = defs[u32(extra.x)];
let size = def.xyz;
let centre = frame.viewProjection * vec4f(place.xyz + rotateBy(q, vec3f(0.0, size.y * 0.5, 0.0)), 1.0);
let extent = max(max(size.x, size.z), size.y * 0.5);
let pixels = extent * frame.viewport.w / max(centre.w, 1e-3);
var out: Out;
out.team = team % 256u;
out.fade = extra.z;
out.shape = u32(def.w);
if (!FEATURES && (extra.y == 1.0 || (frame.mode.z == 1u && pixels < frame.viewport.z * 0.5))) {
out.position = markerVertex(index, centre);
out.normal = vec3f(0, 1, 0);
out.marker = 1u;
out.local = square(ORDER[index % 6u]);
out.world = place.xyz;
return out;
}
let face = index / 6u;
var local = corner(face, ORDER[index % 6u]);
if (out.shape == TREE && local.y > 0.0) { local = vec3f(0.0, local.y, 0.0); }
let scaled = vec3f(size.x, size.y * 0.5, size.z) * local + vec3f(0.0, size.y * 0.5, 0.0);
out.world = place.xyz + rotateBy(q, scaled);
out.position = frame.viewProjection * vec4f(out.world, 1.0);
out.normal = rotateBy(q, NORMALS[face]);
out.marker = 0u;
out.local = vec2f(0.0);
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (in.marker == 1u && dither(in.position.xy) < in.fade) { discard; }
if (frame.mode.x == 1u) {
let kind = select(select(CLASS_UNIT, CLASS_MARKER, in.marker == 1u), CLASS_FEATURE, FEATURES);
return classColour(kind, in.team);
}
if (FEATURES) {
let colour = select(vec3f(0.42, 0.36, 0.28), vec3f(0.18, 0.42, 0.16), in.shape == TREE);
return vec4f(hazed(lit(colour, in.normal, 0.45), in.world), 1.0);
}
let colour = teams[in.team].rgb;
if (in.marker == 1u) {
let rim = max(abs(in.local.x), abs(in.local.y)) > 0.7;
return vec4f(select(colour, colour * 0.25, rim), 1.0);
}
return vec4f(hazed(lit(colour, in.normal, 0.45), in.world), 1.0);
}
`;

/** water.wgsl */
export const WATER_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${TERRAIN_AT_WGSL}
${EDGE_AT_WGSL}
${WATER_OVER_WGSL}
@group(0) @binding(2) var refraction: texture_2d<f32>;
@group(0) @binding(3) var refractionSampler: sampler;
@group(0) @binding(4) var waveTexture: texture_2d<f32>;
@group(0) @binding(5) var waveSampler: sampler;
struct Out {
@builtin(position) position: vec4f,
@location(0) world: vec2f,
}
fn ocean() -> vec3f {
let size = mapSize();
return vec3f(size * 0.5, f32(SCENE_OCEAN_RADIUS) * min(size.x, size.y));
}
@vertex fn vs(@builtin(vertex_index) index: u32) -> Out {
let corners = array(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1), vec2f(0, 1));
let disc = ocean();
var world = corners[index] * mapSize();
if (outsideHas(OUTSIDE_ENDLESS_OCEAN)) { world = disc.xy + (corners[index] * 2.0 - 1.0) * disc.z; }
var out: Out;
out.position = frame.viewProjection * vec4f(world.x, 0.0, world.y, 1.0);
out.world = world;
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let footprint = max(length(dpdx(in.world)), length(dpdy(in.world)));
let onMap = all(outsideMap(in.world) == vec2f(0.0));
let depth = select(-extendedHeight(in.world), -terrainAt(in.world.x, in.world.y), onMap);
let cover = shoreCover(depth, fwidth(depth));
let disc = ocean();
if (cover <= 0.0 || distance(in.world, disc.xy) > disc.z) { discard; }
if (frame.mode.x == 1u) {
if (!onMap) { discard; }
return classColour(CLASS_WATER, 0u);
}
let n = waveNormal(in.world, footprint);
let water = waterWith(in.world, n, depth, cover);
if (!effect(FX_WATER_REFRACTION)) { return water; }
let v = normalize(frame.eye.xyz - vec3f(in.world.x, 0.0, in.world.y));
let size = vec2f(textureDimensions(refraction));
let pixels = 60.0 * size.y / 1080.0 * (1.0 - pow(in.position.z, 80.0)) * shallowScale(depth, v);
let uv = (in.position.xy + n.xz * pixels) / size;
let below = textureSampleLevel(refraction, refractionSampler, uv, 0.0).rgb;
return vec4f(water.rgb + below * (cover - water.a), cover);
}
`;
