// Generated from the shader files in this folder; do not edit.
// After changing a shader file: npm --prefix renderer/ts/shader-gen run generate

/** include/looks.wgsl */
export const LOOKS_WGSL = `const LOOK_LIGHT = 16u;
const LOOK_TONE = 32u;
const LOOK_UNITS = 64u;
const LOOK_SHADOWS = 128u;
const WARM = vec3f(1.13, 1.01, 0.80);
const COOL = vec3f(0.85, 0.99, 1.24);
const SUN_GAIN = 1.07;
const SHEEN = 0.055;
const CONTRAST = 1.2;
fn skyTint() -> vec3f {
let own = frame.sky.rgb / max(dot(frame.sky.rgb, LUMA), 0.05);
return mix(COOL, clamp(own, vec3f(0.6), vec3f(1.6)), 0.3 * frame.sky.w);
}
fn sunTint(sunlight: f32) -> vec3f {
if (!look(LOOK_LIGHT)) { return vec3f(1.0); }
return mix(skyTint(), WARM * SUN_GAIN, sunlight);
}
fn ambientTint() -> vec3f {
if (!look(LOOK_LIGHT)) { return vec3f(1.0); }
return skyTint();
}
fn skySheen(light: f32) -> vec3f {
if (!look(LOOK_LIGHT)) { return vec3f(0.0); }
return skyTint() * SHEEN * (1.0 - clamp(light, 0.0, 1.0));
}
fn toned(colour: vec3f) -> vec3f {
if (!look(LOOK_TONE) || frame.pieces.y == 0.0) { return colour; }
let peak = mix(dot(colour, LUMA), max(colour.r, max(colour.g, colour.b)), 0.5);
if (peak <= 1e-4 || peak >= 1.0) { return colour; }
let lifted = 1.0 - pow(1.0 - peak, frame.pieces.y);
let away = lifted - frame.pieces.z;
let steep = lifted + frame.pieces.w * away * select(1.0, 0.45, away < 0.0) * 4.0 * lifted * (1.0 - lifted);
return colour * clamp(steep, 0.3 * peak, 1.0) / peak;
}
const DARKER = vec3f(0.91, 1.0, 1.13);
const BRIGHTER = vec3f(1.05, 1.0, 0.92);
fn groundTone(lit: vec3f) -> vec3f {
if (!look(LOOK_TONE)) { return lit; }
let colour = lit * frame.haze.w;
let top = max(colour.r, max(colour.g, colour.b));
let saturation = (top - min(colour.r, min(colour.g, colour.b))) / max(top, 1e-3);
let calm = mix(vec3f(dot(colour, LUMA)), colour, 1.2 - 0.38 * smoothstep(0.3, 0.95, saturation));
let middle = 1.0 - pow(1.0 - frame.pieces.z, 1.0 / max(frame.pieces.y, 1.0));
let bright = smoothstep(middle * 0.6, middle * 1.4, dot(colour, LUMA));
return calm * mix(DARKER, BRIGHTER, bright);
}
const GLEAM_OWN = 0.7;
const GLEAM_MOST = 0.22;
fn calmGleam(gleam: vec3f, ground: vec3f) -> vec3f {
if (!look(LOOK_TONE)) { return gleam; }
let own = gleam * mix(vec3f(1.0), ground / max(dot(ground, LUMA), 0.05), GLEAM_OWN);
return own / (1.0 + max(own.r, max(own.g, own.b)) / GLEAM_MOST);
}
`;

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
shadow: mat4x4f,
shadowLook: vec4f,
lights: vec4f,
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
const FX_UNIT_STATE_NOISE = 1024u;
const FX_FINE_FIRE = 2048u;
const OUTSIDE_ENDLESS_OCEAN = 1u;
const OUTSIDE_VOID_WATER = 2u;
const HAZE_COLOUR = vec3f(0.62, 0.68, 0.76);
const SKY = vec3f(SCENE_SKY_R, SCENE_SKY_G, SCENE_SKY_B);
const LUMA = vec3f(0.2126, 0.7152, 0.0722);
const SKY_ABOVE = vec3f(1.12, 1.16, 1.26);
const GROUND_BELOW = vec3f(0.66, 0.62, 0.56);
const LOOK_BEYOND = 256u;
const LOOK_CLOUDS = 512u;
const LOOK_WATER = 1024u;
const LOOK_AIR = 2048u;
const LOOK_BLASTS = 4096u;
const LOOK_SHOTS = 8192u;
const LOOK_GLOW = 16384u;
const LOOK_SMOKE = 32768u;
fn look(bit: u32) -> bool {
return (frame.quality.y & bit) != 0u;
}
${LOOKS_WGSL}
fn effect(bit: u32) -> bool {
return (frame.quality.x & bit) != 0u;
}
fn skyLight(n: vec3f) -> vec3f {
if (!effect(FX_SKY_LIGHT)) { return vec3f(1.0); }
return mix(GROUND_BELOW, SKY_ABOVE, clamp(n.y * 0.5 + 0.5, 0.0, 1.0));
}
fn hazeAt(p: vec3f) -> f32 {
if (look(LOOK_AIR)) { return airAt(p); }
if (!effect(FX_HAZE)) { return 0.0; }
return clamp((distance(frame.eye.xyz, p) - frame.haze.x) * frame.haze.y, 0.0, 1.0) * frame.haze.z;
}
fn hazed(colour: vec3f, p: vec3f) -> vec3f {
return mix(toned(colour), hazeColour(), hazeAt(p));
}
fn hazeColour() -> vec3f {
return select(HAZE_COLOUR, airColour(), look(LOOK_AIR));
}
fn airColour() -> vec3f {
let sky = mix(HAZE_COLOUR, frame.sky.rgb, frame.sky.w);
return sky * clamp(0.55 / max(dot(sky, LUMA), 0.05), 0.6, 1.6);
}
fn airAt(p: vec3f) -> f32 {
let above = max(frame.eye.y - p.y, 1.0);
let slant = distance(frame.eye.xyz, p) / above - 1.2;
let far = 1.0 - exp(-1.1 * max(slant, 0.0));
let low = exp(-max(p.y, 0.0) / AIR_HEIGHT);
return AIR_MOST * far * mix(0.55, 1.0, low);
}
const AIR_HEIGHT = 300.0;
const AIR_MOST = 0.5;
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

/** beam.wgsl */
export const BEAM_WGSL = `${FRAME_WGSL}
struct Beam {
start: vec3f,
width: f32,
end: vec3f,
strength: f32,
colour: vec3f,
falloff: f32,
flare: f32,
phase: f32,
hit: f32,
unused: f32,
}
@group(0) @binding(1) var<storage, read> beams: array<Beam>;
struct Out {
@builtin(position) position: vec4f,
@location(0) place: vec2f,
@location(1) @interpolate(flat) colour: vec3f,
@location(2) @interpolate(flat) size: vec4f,
@location(3) @interpolate(flat) light: vec4f,
}
const HIDDEN = vec4f(0.0, 0.0, -1.0, 1.0);
const LEAST_WIDTH = 0.0018;
const GLOW_WIDTH = 8.0;
const WIDE_GLOW = 13.0;
const WIDER = 1.35;
const COVERING = 0.75;
const PULSE_WIDTH = 2.0;
const FLARE = -1.0;
const HIT = -2.0;
fn squareTo(x: vec3f, otherwise: vec3f) -> vec3f {
return select(otherwise, normalize(x), dot(x, x) > 1e-6);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let b = beams[instance];
let c = index % 6u;
let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
let along = select(-1.0, 1.0, c == 1u || c == 2u || c == 4u);
let len = distance(b.start, b.end);
var out: Out;
out.colour = b.colour;
out.position = HIDDEN;
if (len < 0.01) { return out; }
if (index >= 6u) {
let hit = index >= 12u;
let half = select(b.flare, b.hit, hit);
if (half <= 0.0) { return out; }
let at = select(b.start, b.end, hit);
let toEye = normalize(frame.eye.xyz - at);
let right = squareTo(cross(vec3f(0.0, 1.0, 0.0), toEye), vec3f(1.0, 0.0, 0.0));
let world = at + (right * side + cross(toEye, right) * along + toEye * select(0.0, 0.5, hit)) * half;
out.position = frame.viewProjection * vec4f(world, 1.0);
out.place = vec2f(side, along);
out.size = vec4f(select(FLARE, HIT, hit), 0.0, 0.0, distance(frame.eye.xyz, at) / frame.viewport.w / half);
out.light = vec4f(b.strength);
return out;
}
let forward = (b.end - b.start) / len;
let toEye = frame.eye.xyz - (b.start + b.end) * 0.5;
let away = length(toEye);
let pixel = away / frame.viewport.w;
let width = b.width * b.strength;
var least = max(LEAST_WIDTH * away, pixel);
var across = max(width * GLOW_WIDTH, max(width, least) * PULSE_WIDTH);
var y = select(-width * GLOW_WIDTH, len + width * GLOW_WIDTH, along > 0.0);
if (look(LOOK_SHOTS)) {
least *= WIDER;
across = max(width * WIDE_GLOW, max(width, least) * PULSE_WIDTH);
y = select(-width * WIDE_GLOW, len + width * WIDE_GLOW, along > 0.0);
}
let right = squareTo(cross(forward, toEye), vec3f(1.0, 0.0, 0.0));
out.position = frame.viewProjection * vec4f(b.start + forward * y + right * side * across, 1.0);
out.place = vec2f(side * across, y);
out.size = vec4f(len, width, least, pixel);
out.light = vec4f(b.strength, b.falloff, mix(0.2, 1.0, smoothstep(0.6, 1.2, b.width)), b.phase);
return out;
}
fn hot(colour: vec3f, d: f32, pixel: f32) -> vec3f {
let core = 1.0 - smoothstep(0.02 - pixel * 0.5, max(0.44, 0.02 + pixel), d);
return mix(colour, min(colour + 0.5, vec3f(1.0)), core) * 1.5 * (1.0 + 1.1 * core);
}
fn flareShape(p: vec2f, pixel: f32) -> f32 {
let disc = 1.0 - smoothstep(0.09, 0.24, length(p));
let thin = max(0.04, pixel);
let streak = (1.0 - abs(p.x)) * (1.0 - smoothstep(0.0, thin, abs(p.y))) * 0.04 / thin;
return max(disc, streak);
}
fn hitShape(r: f32) -> f32 {
let soft = max(1.0 - r, 0.0);
return pow(soft, 3.0) * 0.45 + (1.0 - smoothstep(0.05, 0.25, r)) * 0.55;
}
const PULSE_SPEED = 950.0;
const PULSE_SPACING = 200.0;
const PULSE_LENGTH = 35.0;
fn pulsesAt(y: f32, len: f32, phase: f32, seconds: f32) -> f32 {
let at = (y - seconds * PULSE_SPEED) / PULSE_SPACING - phase;
let uneven = (fract(floor(at + 0.5) * 0.618 + phase) - 0.5) * 0.3;
let away = (fract(at + uneven + 0.5) - 0.5) * PULSE_SPACING / PULSE_LENGTH;
return exp(-0.5 * away * away) * (1.0 - smoothstep(len - 2.0 * PULSE_LENGTH, len, y));
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let classes = frame.mode.x == 1u;
let pixel = in.size.w;
let len = in.size.x;
if (len < 0.0) {
let r = length(in.place);
let shape = select(flareShape(in.place, pixel), hitShape(r) * in.light.x, len == HIT);
if (classes) {
if (shape < 0.5) { discard; }
return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
}
return vec4f(hot(in.colour, r, pixel) * shape, 0.0);
}
let x = abs(in.place.x);
let y = in.place.y;
let share = clamp(y / len, 0.0, 1.0);
let seconds = frame.shots.x / 30.0;
let shimmer = sin(seconds * 40.0 + (in.light.w + share) * 6.28);
let width = in.size.y * (1.0 - 0.3 * share) * (1.0 + 0.13 * shimmer);
let body = max(width, in.size.z);
let coverage = min(width * select(1.0, WIDER, look(LOOK_SHOTS)) / body, 1.0);
let d = x / body;
let inside = y >= 0.0 && y <= len;
if (classes) {
if (!inside || d > 0.7 || in.light.x < 0.25) { discard; }
return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
}
var light = vec3f(0.0);
var cover = 0.0;
if (inside) {
let edge = max(1.0 - d * d, 0.0);
let strip = 0.83 * edge * edge * edge * (1.0 - smoothstep(0.93, 1.0, share));
light = hot(in.colour, d, pixel / body) * strip * sqrt(coverage);
cover = select(0.0, COVERING, look(LOOK_SHOTS)) * strip;
let across = x / (body * mix(0.3, PULSE_WIDTH, coverage));
let pulse = pulsesAt(y, len, in.light.w, seconds) * (1.0 - smoothstep(0.3, 1.0, across));
light += in.colour * pulse * 3.3 * coverage * in.light.x;
}
let past = y - clamp(y, 0.0, len);
if (look(LOOK_SHOTS)) {
let wide = max(1.0 - length(vec2f(x, past)) / (in.size.y * WIDE_GLOW), 0.0);
light += in.colour * pow(wide, 1.8) * 0.4 * in.light.z;
} else {
let glow = max(1.0 - length(vec2f(x, past)) / (in.size.y * GLOW_WIDTH), 0.0);
light += in.colour * pow(glow, 1.8) * 0.17 * in.light.z;
}
return vec4f(light, cover) * in.light.x * (1.0 - in.light.y * share);
}
`;

/** include/noise.wgsl */
export const NOISE_WGSL = `fn cell(i: vec2f) -> f32 {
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
`;

/** include/shot-common.wgsl */
export const SHOT_COMMON_WGSL = `${FRAME_WGSL}
${NOISE_WGSL}
@group(0) @binding(1) var<storage, read> weapons: array<vec4f>;
const WEAPON_TEXELS = 7u;
struct Out {
@builtin(position) position: vec4f,
@location(0) colour: vec4f,
@location(1) local: vec2f,
@location(2) @interpolate(flat) pixelClass: u32,
@location(3) @interpolate(flat) round: u32,
@location(4) place: vec3f,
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
fn cometCorner(tail: vec3f, head: vec3f, w: f32, c: u32, out: ptr<function, Out>) {
let along = c == 1u || c == 2u || c == 4u;
let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
let toEye = normalize(frame.eye.xyz - head);
let behind = tail - head;
let across = cross(toEye, behind);
let seen = length(across);
let right = select(normalize(cross(toEye, vec3f(0.6, 0.0, 0.8))), across / max(seen, 1e-3), seen > 1e-3);
let back = cross(right, toEye);
let half = w * 0.5;
let end = tail + back * max(half - seen, 0.0);
let world = select(end, head - back * half, along) + right * side * half;
let tailLength = max(seen / half, 1.0);
(*out).position = frame.viewProjection * vec4f(world, 1.0);
(*out).local = vec2f(side, select(-tailLength, 1.0, along));
(*out).colour.a = 1.0 / tailLength;
}
const SHELL_AHEAD = 0.55;
const SHELL_BEHIND = 1.0;
fn shellCorner(at: vec3f, forward: vec3f, half: f32, longer: f32, trail: f32, c: u32, out: ptr<function, Out>) {
let toEye = normalize(frame.eye.xyz - at);
let across = cross(toEye, forward);
let seen = length(across);
let right = select(normalize(cross(toEye, vec3f(0.6, 0.0, 0.8))), across / max(seen, 1e-3), seen > 1e-3);
let ahead = cross(right, toEye);
let halfLength = half * length(vec2f(longer * seen, sqrt(max(1.0 - seen * seen, 0.0))));
let trailLength = trail * seen / halfLength;
let corner = squareCorner(c);
let along = select(-max(SHELL_BEHIND, trailLength), SHELL_AHEAD, corner.y > 0.0);
(*out).position = frame.viewProjection * vec4f(at + right * corner.x * half + ahead * along * halfLength, 1.0);
(*out).local = vec2f(corner.x, along);
(*out).place = vec3f(trailLength, 0.0, 0.0);
}
const WAKE_FRAMES = 5.5;
const WAKE_DEPTH = 90.0;
fn wakeCorner(tail: vec3f, head: vec3f, ages: vec2f, half: f32, seed: f32, c: u32, out: ptr<function, Out>) {
let newer = c == 1u || c == 2u || c == 4u;
let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
let end = select(tail, head, newer);
var across = cross(head - tail, frame.eye.xyz - end);
across = select(vec3f(1.0, 0.0, 0.0), normalize(across), dot(across, across) > 1e-8);
let reach = 0.5 * visibleWidth(2.0 * half, end, 2.5);
(*out).position = frame.viewProjection * vec4f(end + across * side * reach, 1.0);
(*out).local = vec2f(side, 1.0 - select(ages.x, ages.y, newer) / WAKE_FRAMES);
(*out).round = WAKE;
(*out).colour = vec4f(seed * 7.3 + (frame.shots.x % 512.0) * 0.7, exp(min(end.y, 0.0) / WAKE_DEPTH), 0.0, 1.0);
}
fn shellGrain(half: f32, at: vec3f) -> f32 {
let pixels = half * frame.viewport.w / length(frame.eye.xyz - at);
return smoothstep(2.0, 14.0, pixels);
}
const LIGHTNING_REACH = 36.0;
fn lightningCorner(a: vec3f, b: vec3f, seed: u32, colour: vec3f, c: u32, out: ptr<function, Out>) {
let reach = visibleWidth(LIGHTNING_REACH, a, 12.0);
let away = b - a;
let inset = away * 0.5 * min(reach / max(length(away), 1e-3), 0.98);
segmentCorner(a + inset, b - inset, reach, c, out);
(*out).local.y = f32(seed % 64u) + 0.001 + 0.998 * (*out).local.y;
(*out).round = LIGHTNING;
(*out).colour = vec4f(colour, visibleWidth(1.0, a, 1.5) / reach);
}
fn tongueCorner(p: vec3f, way: vec3f, size: f32, stretch: f32, c: u32, out: ptr<function, Out>) {
let toEye = normalize(frame.eye.xyz - p);
var right = cross(way, toEye);
if (dot(right, right) < 1e-6) { right = cross(vec3f(0.6, 0.0, 0.8), toEye); }
right = normalize(right);
let corner = squareCorner(c);
let world = p + (right * corner.x + cross(toEye, right) * corner.y * stretch) * size * 0.44;
(*out).position = frame.viewProjection * vec4f(world, 1.0);
(*out).local = vec2f(corner.x, (corner.y + 1.0) * 0.5);
}
fn squareCorner(c: u32) -> vec2f {
return vec2f(select(-1.0, 1.0, c == 2u || c == 4u || c == 5u), select(-1.0, 1.0, c == 1u || c == 2u || c == 4u));
}
fn facingCorner(p: vec3f, size: f32, corner: vec2f) -> vec3f {
let toEye = normalize(frame.eye.xyz - p);
var right = cross(vec3f(0.0, 1.0, 0.0), toEye);
if (dot(right, right) < 1e-6) { right = vec3f(1.0, 0.0, 0.0); }
right = normalize(right);
let up = cross(toEye, right);
return p + (right * corner.x + up * corner.y) * size * 0.5;
}
fn discCorner(p: vec3f, size: f32, c: u32, out: ptr<function, Out>) {
let corner = squareCorner(c);
(*out).position = frame.viewProjection * vec4f(facingCorner(p, size, corner), 1.0);
(*out).local = vec2f(corner.x, (corner.y + 1.0) * 0.5);
}
fn weaponHarmless(weapon: u32) -> bool {
return weapon < arrayLength(&weapons) / WEAPON_TEXELS && weapons[weapon * WEAPON_TEXELS + 1u].w > 0.5;
}
fn weaponColour(weapon: u32, kind: u32) -> vec3f {
if (weapon < arrayLength(&weapons) / WEAPON_TEXELS) {
let c = weapons[weapon * WEAPON_TEXELS].rgb;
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
if (weapon < arrayLength(&weapons) / WEAPON_TEXELS) { return weapons[weapon * WEAPON_TEXELS + 2u]; }
return vec4f(0.0);
}
fn weaponSmoke(weapon: u32) -> vec4f {
if (weapon < arrayLength(&weapons) / WEAPON_TEXELS) { return weapons[weapon * WEAPON_TEXELS + 3u]; }
return vec4f(0.0);
}
fn weaponFlameColour(weapon: u32, which: u32) -> vec3f {
if (weapon < arrayLength(&weapons) / WEAPON_TEXELS) { return weapons[weapon * WEAPON_TEXELS + 4u + which].rgb; }
return vec3f(0.0);
}
fn weaponSize(weapon: u32) -> vec4f {
if (weapon < arrayLength(&weapons) / WEAPON_TEXELS) { return vec4f(weapons[weapon * WEAPON_TEXELS].w, weapons[weapon * WEAPON_TEXELS + 1u].xyz); }
return vec4f(2.0, 1.0, 8.0, 0.0);
}
const ROUND = 1u;
const SHAPED = 2u;
const FLAME = 3u;
const GLOW = 4u;
const SMOKE = 5u;
const BUBBLE = 6u;
const HALO = 8u;
const BLAZE = 9u;
const COMET = 10u;
const STREAK = 12u;
const SHELL = 13u;
const SHELL_GLOW = 14u;
const WAKE = 15u;
const LIGHTNING = 11u;
fn flameGlow(local: vec2f, root: vec3f, tail: vec3f) -> vec3f {
let t = 1.0 - local.y;
let d = min(abs(local.x) / (mix(1.0, 0.35, smoothstep(0.15, 0.8, t)) * smoothstep(-0.15, 0.15, t)), 1.0);
let colour = mix(root, tail, smoothstep(0.0, 0.7, t));
let blob = (1.0 - d * d) * (1.0 - d * d) * smoothstep(-0.03, 0.15, t);
return colour * 2.0 * blob * (1.0 - smoothstep(0.55, 1.0, t));
}
const WAKE_ROOT = vec3f(0.70, 0.95, 1.25);
const WAKE_TAIL = vec3f(0.16, 0.34, 0.68);
fn wakeGlow(local: vec2f, seed: f32) -> vec3f {
let t = 1.0 - local.y;
let uneven = noise(vec2f(14.0 * t + seed, 1.3 * local.x + seed)) - 0.5;
let d = min(abs(local.x + 0.5 * uneven) / mix(0.9, 0.35, t), 1.0);
let blob = (1.0 - d * d) * (1.0 - d * d) * (1.0 + uneven);
return mix(WAKE_ROOT, WAKE_TAIL, smoothstep(0.0, 0.8, t)) * blob * (1.0 - smoothstep(0.35, 1.0, t)) * smoothstep(0.0, 0.08, t);
}
fn thrusterGlow(d: f32, light: vec3f) -> vec3f {
let g = 1.0 - d;
return light * 1.1 * 0.3 * g * g;
}
fn smokeColour(local: vec2f, colour: vec4f) -> vec4f {
let d = abs(local.x);
let a = colour.a * (1.0 - smoothstep(0.2, 1.0, d));
return vec4f(colour.rgb * a, a);
}
fn trailSmoke(in: Out) -> vec4f {
let at = in.place / 9.0;
let n = noise(at.xz + at.y * 0.7) * 0.6 + noise(at.xz * 2.3 - at.y * 1.6) * 0.4;
let d = abs(in.local.x) + 0.7 * (n - 0.5);
let thick = 1.0 - smoothstep(0.2, 0.9, d);
let round = 0.55 + 0.45 * n - 0.35 * in.local.x * sign(frame.sun.x);
let tone = mix(0.22, 0.8, in.colour.r) * (frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(round, 0.0));
let a = in.colour.a * thick;
return vec4f(tone * a, a);
}
fn cometDistance(local: vec2f, perTail: f32) -> f32 {
let behind = max(-local.y * perTail, 0.0);
return length(vec2f(local.x * (1.0 + behind * (1.0 - perTail)), max(local.y, behind)));
}
fn cometColour(d: f32, colour: vec3f) -> vec4f {
let edge = 1.0 - d * d;
let core = 1.0 - smoothstep(0.0, 0.5, d);
return vec4f(mix(colour * 1.2, vec3f(1.6), core * 0.8), 0.6) * edge * edge;
}
fn streakColour(d: f32, colour: vec3f) -> vec3f {
let near = 1.0 - d;
return colour * near * near * (0.4 + 0.5 * near * near);
}
const SHELL_REACH = 1.11;
fn shellColour(in: Out) -> vec4f {
let at = in.local;
let trail = shellTrail(at, in.place);
let away = length(vec2f(at.x * (1.0 + 0.3 * max(-at.y, 0.0)), at.y * (1.0 + 2.0 * max(at.y, 0.0))));
if (away > SHELL_REACH) { return trail; }
let seed = in.colour.a * 97.0;
let run = (frame.shots.x % 64.0) * 1.7;
let grain = 0.5 * noise(at * vec2f(9.0, 8.0) + vec2f(seed, run)) + 0.5 * noise(at * vec2f(23.0, 17.0) + vec2f(-seed, 2.3 * run));
let d = away + mix(0.3, 0.85, in.place.z) * (grain - 0.5);
let body = 1.0 - smoothstep(0.33, 0.68, d);
let core = 1.0 - smoothstep(0.1, 0.52, d);
let hot = min(in.colour.rgb + 0.4, vec3f(1.0)) * 2.0;
return vec4f(mix(in.colour.rgb * 1.3, hot, core) * body + trail.rgb, max(0.85 * body, trail.a));
}
fn shellTrail(at: vec2f, place: vec3f) -> vec4f {
if (place.x <= 0.0) { return vec4f(0.0); }
let t = clamp(-at.y / place.x, 0.0, 1.0);
let across = max(1.0 - length(vec2f(at.x / (place.y * (1.0 - 0.8 * t)), 4.0 * max(at.y, 0.0))), 0.0);
let glow = smoothstep(0.0, 0.5, across) * (1.0 - t * t);
let heat = smoothstep(0.1, 0.55, across * (1.0 - t));
return vec4f(mix(vec3f(1.1, 0.42, 0.1), vec3f(1.8, 1.45, 0.7), heat) * glow, 0.85 * glow);
}
fn hashOf(x: f32) -> f32 {
return fract(sin(x * 12.9898) * 43758.5453);
}
fn jagged(y: f32) -> f32 {
return mix(hashOf(floor(y)), hashOf(floor(y) + 1.0), fract(y)) * 2.0 - 1.0;
}
fn lightningColour(local: vec2f, colour: vec4f) -> vec3f {
let along = fract(local.y);
let place = floor(local.y) * 61.0;
let ends = min(8.0 * min(along, 1.0 - along), 1.0);
let bend = 0.4 * jagged(place + along * 13.0) + 0.2 * jagged(place + 5000.0 + along * 37.0);
let away = abs(local.x - bend * ends);
let body = 1.0 - smoothstep(0.3 * colour.a, 1.6 * colour.a, away);
let glow = max(1.0 - 2.6 * away, 0.0);
let core = 1.0 - smoothstep(0.0, 0.9 * colour.a, away);
let hottest = max(colour.r, max(colour.g, colour.b));
return colour.rgb * body + vec3f(0.6 * hottest * core) + colour.rgb * 0.35 * glow * glow * ends;
}
fn fireColour(heat: f32) -> vec3f {
return vec3f(1.4 * smoothstep(0.0, 0.5, heat), 1.1 * smoothstep(0.0, 0.9, heat), 0.03 + 0.8 * smoothstep(0.7, 1.3, heat));
}
fn threads(at: vec2f, run: vec2f, seed: f32) -> f32 {
if (!effect(FX_FINE_FIRE)) { return 0.25 + 0.5 * noise(at * vec2f(4.6, 2.7) - 1.4 * run + seed * 97.0); }
return 0.6 * noise(at * vec2f(3.2, 1.9) - run + seed * 97.0) + 0.4 * noise(at * vec2f(8.5, 4.8) - 2.4 * run + seed * 31.0);
}
const LOW_BLAZE_END = 0.88;
const SOOT = vec3f(0.045, 0.04, 0.038);
fn blazeColour(at: vec2f, t: f32, seed: f32) -> vec4f {
let n = threads(at, vec2f(0.0, 5.0 * t), seed);
let narrow = 1.0 + 0.7 * t * max(at.y, 0.0);
let away = length(vec2f(at.x * narrow, at.y)) + mix(0.5, 1.5, min(2.0 * t, 1.0)) * (n - 0.5);
let thick = (1.0 - smoothstep(0.2, 0.85, away)) * (1.0 - smoothstep(0.65, 0.88, length(at)));
let heat = (0.35 + 0.65 * thick) * mix(1.5, 0.22, t * (2.2 - 1.2 * t));
let smoky = smoothstep(0.42, 0.75, t + 0.5 * (n - 0.5));
let end = select(LOW_BLAZE_END, 1.0, effect(FX_FINE_FIRE));
let cover = thick * mix(0.82, 0.5, smoky) * (1.0 - smoothstep(0.7, end, t));
return vec4f(mix(fireColour(heat), SOOT, smoky) * cover, cover);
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
let disc = in.round == ROUND || in.round == SHAPED || in.round == GLOW || in.round == BUBBLE || in.round == HALO || in.round == BLAZE || in.round == SHELL_GLOW;
if (disc) { d = length(vec2f(in.local.x, in.local.y * 2.0 - 1.0)); }
let comet = in.round == COMET || in.round == STREAK;
if (comet) { d = cometDistance(in.local, in.colour.a); }
let shell = in.round == SHELL;
if (shell) { d = 1.4 * length(vec2f(in.local.x, in.local.y * select(1.0, 1.8, in.local.y > 0.0))); }
if (d > 1.0 && !shell) { discard; }
let glow = (1.0 - d * d) * select(in.colour.a, 1.0, comet || shell);
let trail = in.round == SMOKE || in.round == BUBBLE || in.round == GLOW || in.round == HALO || in.round == STREAK || in.round == SHELL_GLOW;
if (frame.mode.x == 1u) {
if (glow < 0.25 || trail) { discard; }
return vec4f(f32(in.pixelClass) / 255.0, 0.0, 0.0, 1.0);
}
if (in.round == LIGHTNING) { return vec4f(lightningColour(in.local, in.colour), 0.0); }
if (in.round == STREAK) { return vec4f(streakColour(d, in.colour.rgb), 0.0); }
if (in.round == COMET) { return cometColour(d, in.colour.rgb); }
if (shell) { return shellColour(in); }
if (in.round == SHELL_GLOW) { return vec4f(in.colour.rgb * (1.0 - d) * (1.0 - d), 0.0); }
if (in.round == SMOKE && look(LOOK_SMOKE)) { return trailSmoke(in); }
if (in.round == SMOKE) { return smokeColour(in.local, in.colour); }
if (in.round == BUBBLE) { return bubbleColour(d, in.colour.a); }
if (in.round == SHAPED) { return vec4f(shapedGlow(d, in.colour.rgb, in.colour.a), 0.0); }
if (in.round == WAKE) { return vec4f(wakeGlow(in.local, in.colour.x) * in.colour.y, 0.0); }
if (in.round == FLAME) { return vec4f(flameGlow(in.local, in.colour.rgb, in.place), 0.0); }
if (in.round == GLOW) { return vec4f(thrusterGlow(d, in.colour.rgb), 0.0); }
if (in.round == HALO) { return vec4f(in.colour.rgb * (in.colour.a * pow(1.0 - d, 2.2)), 0.0); }
if (in.round == BLAZE) { return blazeColour(0.88 * (in.local * vec2f(1.0, 2.0) - vec2f(0.0, 1.0)), in.colour.x, in.colour.y); }
return vec4f(in.colour.rgb * glow, 0.0);
}
`;

/** build.wgsl */
export const BUILD_WGSL = `${SHOT_COMMON_WGSL}
@group(0) @binding(2) var<storage, read> streams: array<vec4f>;
@group(0) @binding(3) var<storage, read> teams: array<vec4f>;
const PARTICLES = u32(SCENE_STREAM_PARTICLES);
const SLOTS = PARTICLES - 2u;
const PERIOD = 60.0;
const SPEED = 3.0;
const SHORTEST = 6.0;
const RECLAIM = 3u;
fn hash(n: u32) -> f32 {
var x = n * 747796405u + 2891336453u;
x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
return f32((x >> 22u) ^ x) / 4294967295.0;
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
var out: Out;
if (!(frame.shots.x > -1e30)) { out.position = HIDDEN; return out; }
let stream = instance / PARTICLES;
let k = instance % PARTICLES;
let origin = streams[stream * 3u];
let goal = streams[stream * 3u + 1u];
let extra = streams[stream * 3u + 2u];
let action = u32(goal.w);
var a = origin.xyz;
var b = goal.xyz;
if (action == RECLAIM) { a = goal.xyz; b = origin.xyz; }
let team = teams[u32(origin.w) % 256u].rgb;
if (k >= SLOTS) {
let nozzle = k == SLOTS;
let centre = select(goal.xyz, origin.xyz, nozzle);
discCorner(centre, select(24.0, 18.0, nozzle), index % 6u, &out);
out.round = HALO;
out.pixelClass = CLASS_BUILD;
out.colour = vec4f(team, select(0.32, 0.45, nozzle) / extra.w);
return out;
}
let duration = max(distance(a, b) / SPEED, SHORTEST);
let period = PERIOD * ceil(duration / PERIOD);
let launch = (f32(k) + hash(u32(extra.y))) * (period / f32(SLOTS));
let cycle = floor((frame.shots.x - launch) / period);
let age = frame.shots.x - (cycle * period + launch);
if (cycle < 0.0 || age >= duration || k % u32(extra.w) != u32(extra.z)) { out.position = HIDDEN; return out; }
let seed = u32(extra.y) * 7919u + u32(cycle) * SLOTS + k;
let phase = age / duration;
let spread = normalize(vec3f(hash(seed + 1u) - 0.5, hash(seed + 2u) - 0.5, hash(seed + 3u) - 0.5) + vec3f(1e-4));
let open = select(phase, 1.0 - phase, action == RECLAIM);
let p = mix(a, b, phase) + spread * extra.x * 0.5 * open;
discCorner(p, visibleWidth(3.0, p, 3.0), index % 6u, &out);
out.round = 1u;
out.pixelClass = CLASS_BUILD;
out.colour = vec4f(team, 0.9 * sin(3.14159 * phase));
return out;
}
`;

/** include/heights.wgsl */
export const HEIGHTS_WGSL = `@group(0) @binding(1) var<storage, read> heights: array<f32>;
fn heightAt(x: i32, z: i32) -> f32 {
let w = i32(frame.terrain.x);
let h = i32(frame.terrain.y);
return heights[clamp(z, 0, h - 1) * w + clamp(x, 0, w - 1)];
}
fn gridNormal(x: i32, z: i32, d: i32) -> vec3f {
let s = frame.terrainScale.x;
return vec3f(heightAt(x - d, z) - heightAt(x + d, z), 2.0 * f32(d) * s, heightAt(x, z - d) - heightAt(x, z + d));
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

/** include/nearer.wgsl */
export const NEARER_WGSL = `const NEARER_MOST = 3.0;
const NEARER_SLOPE = 0.25;
fn clipNearer(p: vec3f, by: f32) -> vec4f {
let clip = frame.viewProjection * vec4f(p, 1.0);
let toEye = frame.eye.xyz - p;
let share = min(by / length(toEye), 0.5);
let near = frame.viewProjection * vec4f(p + toEye * share, 1.0);
return vec4f(clip.xy, near.z / near.w * clip.w, clip.w);
}
fn clearOfGround(side: f32, halfWidth: f32, above: f32, rise: f32) -> f32 {
let under = max(halfWidth * sqrt(1.0 - min(rise * rise, 1.0)) - above, 0.0);
let nearer = min(under / max(rise, 0.01), NEARER_MOST * halfWidth);
return select(0.0, nearer, side < 0.0) + NEARER_SLOPE * halfWidth;
}
`;

/** cloud.wgsl */
export const CLOUD_WGSL = `${FRAME_WGSL}
${NOISE_WGSL}
${HEIGHTS_WGSL}
${GROUND_AT_WGSL}
${EDGE_AT_WGSL}
${NEARER_WGSL}
struct Particle {
position: vec3f,
size: f32,
colour: vec4f,
shape: u32,
seed: f32,
streak: vec2f,
}
@group(0) @binding(2) var<storage, read> particles: array<Particle>;
@group(0) @binding(3) var mapTexture: texture_2d<f32>;
@group(0) @binding(4) var mapSampler: sampler;
struct Out {
@builtin(position) position: vec4f,
@location(0) colour: vec4f,
@location(1) local: vec2f,
@location(2) @interpolate(flat) shape: u32,
@location(3) @interpolate(flat) seed: f32,
@location(4) world: vec3f,
@location(5) @interpolate(flat) sun: vec3f,
@location(6) @interpolate(flat) ground: vec3f,
}
const SHAPE_SMOKE = 0u;
const SHAPE_PUFF = 1u;
const SHAPE_FIRE = 2u;
const SHAPE_GLOW = 3u;
const SHAPE_FLASH = 4u;
const SHAPE_SOFT = 5u;
const SHAPE_FLARE = 6u;
const SHAPE_RING = 7u;
const SHAPE_SPARK = 8u;
const SHAPE_BILLOW = 9u;
const SHAPE_DUST = 10u;
const SHAPE_EARTH = 11u;
const SHAPE_JET = 12u;
const SHAPE_CLOD = 13u;
const SHAPE_CHIP = 14u;
const SHAPE_WAVE = 15u;
const SHAPE_FLAT = 0x100u;
fn groundPicture(p: vec3f) -> vec3f {
return textureSampleLevel(mapTexture, mapSampler, clamp(p.xz / mapSize(), vec2f(0.0), vec2f(1.0)), 2.0).rgb;
}
fn sparkCorner(p: Particle, sx: f32, sy: f32) -> vec3f {
let streak = vec3f(p.seed, p.streak);
let toEye = frame.eye.xyz - p.position;
let across = cross(streak, toEye);
let half = max(min(p.size, 1.4), 0.8 * length(toEye) / frame.viewport.w);
let side = select(vec3f(1.0, 0.0, 0.0), normalize(across), dot(across, across) > 1e-6);
return p.position - streak * (0.5 - 0.5 * sy) + side * sx * half;
}
fn jetCorner(p: Particle, sx: f32, sy: f32) -> vec3f {
let way = vec3f(p.seed, p.streak) + vec3f(0.0, 0.1, 0.0);
let across = cross(way, frame.eye.xyz - p.position);
let side = select(vec3f(1.0, 0.0, 0.0), normalize(across), dot(across, across) > 1e-6);
let end = p.position + normalize(way) * p.size * 0.6;
return end - (way + normalize(way) * p.size) * (0.5 - 0.5 * sy) + side * sx * p.size;
}
fn lumpSize(p: Particle) -> f32 {
return max(p.size, 1.1 * distance(frame.eye.xyz, p.position) / frame.viewport.w);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let p = particles[instance];
let c = index % 6u;
let sx = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
let sy = select(-1.0, 1.0, c == 1u || c == 2u || c == 4u);
let toEye = normalize(frame.eye.xyz - p.position);
var right = cross(vec3f(0.0, 1.0, 0.0), toEye);
right = select(vec3f(1.0, 0.0, 0.0), normalize(right), dot(right, right) > 1e-6);
let up = cross(toEye, right);
let above = p.position.y - groundAt(p.position.x, p.position.z);
var out: Out;
out.sun = vec3f(dot(frame.sun.xyz, right), dot(frame.sun.xyz, up), dot(frame.sun.xyz, toEye));
out.ground = groundPicture(p.position);
if (p.shape == SHAPE_SPARK) {
out.world = sparkCorner(p, sx, sy);
out.position = clipNearer(out.world, p.size);
} else if (p.shape == SHAPE_JET) {
out.world = jetCorner(p, sx, sy);
out.position = clipNearer(out.world, p.size);
} else if (p.shape == SHAPE_CLOD || p.shape == SHAPE_CHIP) {
out.world = p.position + (right * sx + up * sy) * lumpSize(p);
out.position = frame.viewProjection * vec4f(out.world, 1.0);
} else if ((p.shape & SHAPE_FLAT) != 0u) {
out.world = p.position + vec3f(sx, 0.0, sy) * p.size;
out.position = frame.viewProjection * vec4f(out.world, 1.0);
} else {
out.world = p.position + (right * sx + up * sy) * p.size;
out.position = clipNearer(out.world, clearOfGround(sy, p.size, above, toEye.y));
}
out.colour = p.colour;
out.local = vec2f(sx, sy);
out.shape = p.shape;
out.seed = select(p.seed, p.colour.b, p.shape == SHAPE_JET);
return out;
}
const GROUND_CELLS = u32(SCENE_GROUND_CELLS);
const SMALL_GROUND_CELLS = u32(SCENE_SMALL_GROUND_CELLS);
const GROUND_LIFT = 2.0;
const GROUND_NEARER = 0.35;
const CLIMB = 0.08;
const CLIMB_LEAST = 20.0;
@vertex fn vsGround(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let p = particles[instance];
let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(1, 1), vec2u(0, 0), vec2u(1, 1), vec2u(0, 1));
let cells = select(GROUND_CELLS, SMALL_GROUND_CELLS, p.size <= f32(SCENE_SMALL_ON_GROUND));
let k = index / 6u;
let c = corners[index % 6u] + vec2u(k % cells, k / cells);
let local = vec2f(c) / f32(cells) * 2.0 - 1.0;
let x = p.position.x + local.x * p.size;
let z = p.position.z + local.y * p.size;
let ground = groundAt(x, z) + GROUND_LIFT;
let climb = CLIMB_LEAST + CLIMB * p.size;
let middle = groundAt(p.position.x, p.position.z) + GROUND_LIFT;
let above = select(0.0, max(p.position.y - middle, 0.0), (p.shape & SHAPE_FLAT) != 0u);
var out: Out;
out.sun = frame.sun.xyz;
out.ground = groundPicture(p.position);
out.world = vec3f(x, ground + above, z);
out.position = clipNearer(out.world, GROUND_NEARER * p.size * 2.0 / f32(cells));
out.colour = p.colour * (1.0 - smoothstep(climb, 2.0 * climb, abs(ground - middle)));
out.local = local;
out.shape = p.shape & 0xffu;
out.seed = p.seed;
return out;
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
const FLAT_SOFT = 100.0;
fn overGround(world: vec3f) -> f32 {
let place = mirroredOnMap(world.xz);
return smoothstep(0.0, FLAT_SOFT, world.y - groundAt(place.x, place.y));
}
const SMOKE_TONE = vec3f(0.2, 0.19, 0.185);
const DUST_TONE = 1.15;
fn lump(at: vec2f, seed: f32) -> f32 {
let coarse = noise(at * 1.7 + seed * 97.0);
let fine = noise(at * 4.3 + seed * 41.0 + coarse);
let ragged = length(at) + 0.75 * (coarse - 0.5) + 0.35 * (fine - 0.5);
return 1.0 - smoothstep(0.15, 0.85, ragged);
}
fn lumpLight(at: vec2f, thick: f32, seed: f32, sun: vec3f) -> vec3f {
let step = 0.12;
let slope = vec2f(thick - lump(at + vec2f(step, 0.0), seed), thick - lump(at + vec2f(0.0, step), seed));
let round = vec3f(at * 0.9 + slope * 1.6, sqrt(max(1.0 - dot(at, at), 0.0)) * 0.8 + 0.2);
let facing = dot(normalize(round), sun) * 0.65 + 0.35;
return frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(facing, 0.0) * 1.25;
}
const SOIL = vec3f(1.2, 0.97, 0.74);
fn earthTone(in: Out) -> vec3f {
let brightness = dot(in.ground, vec3f(0.3, 0.5, 0.2));
let soil = mix(in.ground, brightness * SOIL, 0.65);
return mix(soil, vec3f(brightness * 0.5 + 0.3), in.colour.g) * in.colour.r;
}
fn earthColour(in: Out) -> vec4f {
let thick = lump(in.local, in.seed);
let a = in.colour.a * thick;
return vec4f(earthTone(in) * lumpLight(in.local, thick, in.seed, in.sun) * a, a);
}
fn jetColour(in: Out) -> vec4f {
let along = in.local.y * 0.5 + 0.5;
let clumps = noise(vec2f(in.local.x * 2.2, along * 6.0) + in.seed * 97.0);
let grains = noise(vec2f(in.local.x * 7.0, along * 26.0) + in.seed * 41.0 + clumps);
let width = mix(0.22, 1.0, along) * (1.0 - smoothstep(0.6, 1.0, along));
let inside = width + 0.9 * (clumps - 0.5) + 0.9 * (grains - 0.5) * (0.4 + along) - abs(in.local.x);
let edges = smoothstep(0.0, 0.12, along) * smoothstep(1.0, 0.85, abs(in.local.x));
let a = in.colour.a * smoothstep(0.0, 0.2, inside) * edges * (0.65 + 0.35 * clumps);
let facing = clamp(0.5 + 0.5 * in.local.x * in.sun.x + 1.3 * (grains - 0.5), 0.0, 1.4);
let light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * facing;
return vec4f(earthTone(in) * light * a, a);
}
fn tumbling(in: Out, shape: u32) -> vec4f {
let turn = (in.seed + in.colour.g * (2.0 + 3.0 * in.seed)) * 6.283;
let c = cos(turn);
let s = sin(turn);
let at = vec2f(c * in.local.x - s * in.local.y, s * in.local.x + c * in.local.y);
let slim = select(1.2, 2.0, shape == SHAPE_CHIP);
if (abs(at.x + 0.35 * at.y) + abs(at.y) * slim + 0.4 * max(at.x, 0.0) > 0.95) { discard; }
let facing = 0.5 + 0.5 * sin(turn * 3.0 + in.seed * 40.0);
let light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * facing;
if (shape == SHAPE_CLOD) { return vec4f(in.ground * SOIL * in.colour.r * light, 1.0); }
let steel = vec3f(0.17, 0.175, 0.19) * light + frame.modelDiffuse.rgb * pow(facing, 24.0) * 0.4;
return vec4f(mix(steel, vec3f(2.2, 1.0, 0.25), in.colour.r), 1.0);
}
fn waveColour(in: Out) -> vec4f {
let r = length(in.local);
let way = in.local / max(r, 0.01);
let torn = noise(way * 3.5 + in.seed * 97.0) * 0.6 + noise(way * 11.0 + in.seed * 41.0) * 0.4;
let front = 0.88 + 0.2 * (torn - 0.5);
let ring = smoothstep(front - 0.2, front - 0.02, r) * (1.0 - smoothstep(front, front + 0.04, r));
let a = in.colour.a * ring * smoothstep(0.2, 0.75, torn);
let light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * 0.9;
return vec4f(earthTone(in) * light, 1.0) * min(a, 1.0);
}
fn sparkGlow(local: vec2f, colour: vec3f) -> vec4f {
let across = 1.0 - abs(local.x);
return vec4f(colour * across * (0.5 + 0.5 * local.y), 0.0);
}
fn burning(heat: f32) -> vec3f {
let h = clamp(heat, 0.0, 1.2);
return vec3f(1.35 * smoothstep(0.08, 0.6, h), 1.0 * smoothstep(0.22, 0.95, h), 0.75 * smoothstep(0.6, 1.1, h));
}
fn lumpColour(in: Out, shape: u32) -> vec4f {
let seed = in.seed;
let thick = lump(in.local, seed);
let a = in.colour.a * thick;
let light = lumpLight(in.local, thick, seed, in.sun);
let tone = select(SMOKE_TONE, in.ground * DUST_TONE, shape == SHAPE_DUST);
let billows = noise(in.local * 2.6 + seed * 13.0);
let veins = 0.6 * billows + 0.4 * noise(in.local * 6.3 + seed * 53.0 + billows);
let heat = in.colour.r * thick * (0.6 + 0.65 * veins);
return vec4f(tone * light * a + burning(heat) * a, a);
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (in.shape == SHAPE_SPARK) {
if (frame.mode.x == 1u) { discard; }
return sparkGlow(in.local, in.colour.rgb);
}
let shape = in.shape & 0xffu;
if (shape == SHAPE_JET || shape == SHAPE_CLOD || shape == SHAPE_CHIP) {
if (frame.mode.x == 1u) { discard; }
if (shape == SHAPE_JET) { return jetColour(in); }
return tumbling(in, shape);
}
let r = length(in.local);
if (r >= 1.0) { discard; }
if (shape == SHAPE_EARTH || shape == SHAPE_WAVE) {
if (frame.mode.x == 1u) { discard; }
if (shape == SHAPE_WAVE) { return waveColour(in); }
return earthColour(in);
}
if (shape == SHAPE_BILLOW || shape == SHAPE_DUST) {
if (frame.mode.x == 1u) { discard; }
return lumpColour(in, shape);
}
var n = 0.5;
if (uneven(shape)) { n = noise(in.local * 2.5 + in.seed * 97.0) * 0.6 + noise(in.local * 5.0 + in.seed * 41.0) * 0.4; }
var t = texel(shape, r, n);
if ((in.shape & SHAPE_FLAT) != 0u) { t *= overGround(in.world); }
let a = in.colour.a * t.y;
if (a <= 0.002 && max(in.colour.r, in.colour.g) * t.x <= 0.002) { discard; }
if (frame.mode.x == 1u) {
if (t.y < 0.25 || shape == SHAPE_SMOKE || shape == SHAPE_PUFF || shape == SHAPE_SOFT) { discard; }
return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
}
var colour = in.colour.rgb * t.x;
if (look(LOOK_SMOKE) && a > 0.0 && uneven(shape) && shape != SHAPE_FIRE) { colour = litSmoke(in, colour, a); }
return vec4f(colour, a);
}
fn litSmoke(in: Out, colour: vec3f, a: f32) -> vec3f {
let light = lumpLight(in.local, lump(in.local, in.seed), in.seed, in.sun);
return max(colour, SMOKE_TONE * a) * light;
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
const CROWDING = 0.3;
struct Out {
@builtin(position) position: vec4f,
@location(0) uv: vec2f,
@location(1) @interpolate(flat) alphaHeat: vec3f,
@location(2) @interpolate(flat) glowAdd: f32,
@location(3) sunward: vec3f,
}
fn gridCorner(index: u32) -> vec2f {
let cell = index / 6u;
let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
let c = vec2u(cell % GRID, cell / GRID) + corners[index % 6u];
return vec2f(c) / f32(GRID) * 2.0 - 1.0;
}
fn sunward(n: vec3f, turn: vec2f) -> vec3f {
let sun = frame.sun.xyz;
let t = vec3f(n.x, n.y + 1.0, n.z);
let lean = t.xz * (dot(sun, t) / t.y) - sun.xz;
return vec3f(-dot(turn, lean), dot(vec2f(-turn.y, turn.x), lean), dot(sun, n)) * 2.0 * frame.terrainScale.w;
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let shape = craters[instance * 5u];
let rect = craters[instance * 5u + 1u];
let fade = craters[instance * 5u + 2u];
let heat = craters[instance * 5u + 3u];
let more = craters[instance * 5u + 4u];
let c = gridCorner(index);
let turn = vec2f(cos(shape.w), sin(shape.w));
let p = shape.xy + vec2f(c.x * turn.x - c.y * turn.y, c.x * turn.y + c.y * turn.x) * shape.z * 0.5;
let life = frame.shots.x - fade.x;
let strength = min(1.0, life / more.x) * fade.y - life * fade.z;
let alpha = clamp(strength, 0.0, fade.w);
let crowd = mix(more.y, more.z, saturate((frame.shots.x - more.w) / more.x));
let thinned = clamp(strength * (1.0 + crowd), 0.0, fade.w) / (1.0 + CROWDING * crowd);
let hot = heat.x * exp(-0.033 * max(life - heat.z, 0.0) * heat.y);
var out: Out;
out.position = frame.viewProjection * vec4f(p.x, groundAt(p.x, p.y) + LIFT, p.y, 1.0);
out.uv = mix(rect.xz, rect.yw, c * 0.5 + 0.5);
out.alphaHeat = select(vec3f(thinned, hot, alpha), vec3f(0.0), life < 0.0);
out.glowAdd = heat.w;
let vertex = vec2i(round(p / frame.terrainScale.x));
out.sunward = sunward(normalize(gridNormal(vertex.x, vertex.y, 1)), turn);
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
fn relief(packed: vec3f, sunward: vec3f) -> f32 {
let normal = select(packed * 2.0 - 1.0, vec3f(0.0, 0.0, 1.0), dot(packed, vec3f(1.0)) < 0.001);
return max(1.0 + dot(normal, sunward), 0.0) / (1.0 + max(sunward.z, 0.0));
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { discard; }
let tex = textureSample(atlas, atlasSampler, in.uv);
let a = tex.a * tex.a * in.alphaHeat.x;
if (a < 0.003 && in.alphaHeat.y < 300.0) { discard; }
let scar = textureSample(normals, atlasSampler, in.uv);
let brightness = dot(tex.rgb, vec3f(0.299, 0.587, 0.114)) * relief(scar.rgb, in.sunward);
let glowChannel = scar.a * tex.a;
let hot = temperature(in.alphaHeat.y * glowChannel);
let glow = hot * glowChannel * 12.0 * in.alphaHeat.z + in.glowAdd * dot(hot, vec3f(1.0)) * hot * in.alphaHeat.z;
return vec4f(glow, 1.0 - a + a * MODULATION * brightness);
}
`;

/** include/clouds.wgsl */
export const CLOUDS_WGSL = `const CLOUD_DARK = 0.5;
const CLOUD_GAP = 1.12;
const CLOUD_DRIFT = vec2f(1.3, 0.5);
fn cloudCell(i: vec2f) -> f32 {
let q = fract(i * vec2f(0.1031, 0.1137));
let r = q + dot(q, q.yx + 33.33);
return fract((r.x + r.y) * r.x * 7.13);
}
fn cloudNoise(p: vec2f) -> f32 {
let i = floor(p);
let f = p - i;
let u = f * f * (3.0 - 2.0 * f);
let a = mix(cloudCell(i), cloudCell(i + vec2f(1.0, 0.0)), u.x);
let b = mix(cloudCell(i + vec2f(0.0, 1.0)), cloudCell(i + vec2f(1.0, 1.0)), u.x);
return mix(a, b, u.y);
}
fn cloudLight(p: vec3f) -> f32 {
if (!look(LOOK_CLOUDS)) { return 1.0; }
let size = mapSize();
let width = clamp(min(size.x, size.y) / 8.0, 900.0, 1600.0);
let above = p.xz - frame.sun.xz / max(frame.sun.y, 0.2) * p.y;
let q = (above - CLOUD_DRIFT * frame.waterFresnel.z) / width;
let turned = mat2x2f(0.8, 0.6, -0.6, 0.8) * q;
let n = 0.62 * cloudNoise(q) + 0.26 * cloudNoise(turned * 2.3 + 17.0) + 0.12 * cloudNoise(q * 5.1 + 5.0);
return mix(CLOUD_GAP, 1.0 - CLOUD_DARK, smoothstep(0.44, 0.64, n));
}
`;

/** include/water-depth.wgsl */
export const WATER_DEPTH_WGSL = `const SHALLOW_WATER = 22.0;
const DEEP_WATER = 45.0;
const FOAM_WIDTH = 46.0;
fn waterHue(light: f32) -> vec3f {
let base = frame.waterBase.rgb + 0.05;
return base * light / max(dot(base, LUMA), 0.05);
}
fn waterBody(ground: vec3f, depth: f32, sunlight: f32) -> vec3f {
let shallow = waterHue(0.38);
let deep = mix(waterHue(0.11), vec3f(0.02, 0.10, 0.20) * dot(airColour(), LUMA) * 1.8, 0.55);
let body = mix(deep, shallow, exp(-depth / DEEP_WATER)) * (0.55 + 0.45 * sunlight);
return mix(ground, body, 0.72 * (1.0 - exp(-depth / SHALLOW_WATER)));
}
fn foamAt(world: vec2f, shore: f32, footprint: f32) -> f32 {
if (shore < 0.0 || shore > FOAM_WIDTH) { return 0.0; }
let t = frame.waterFresnel.z;
let broad = cloudNoise(world / 85.0 + 7.0);
let middle = cloudNoise(world / 23.0 + vec2f(t * 0.004, 0.0));
let turned = vec2f(dot(world, vec2f(0.8, 0.6)), dot(world, vec2f(-0.6, 0.8)));
let fine = cloudNoise(turned / 9.0 - vec2f(0.0, t * 0.01));
let finest = cloudNoise(turned.yx / 3.7 + vec2f(t * 0.006, 0.0));
let edge = 1.0 - smoothstep(0.0, 2.0 + 12.0 * broad, shore + 5.0 - 5.0 * (middle + finest));
let phase = shore / 20.0 + t * 0.02 + broad * 1.4 + middle * 0.5;
let out = 1.0 - shore / FOAM_WIDTH;
let roll = 0.5 * pow(0.5 + 0.5 * cos(phase * 6.2832 * 0.8), 5.0) * out * out;
let torn = smoothstep(0.36, 0.62, 0.4 * middle + 0.35 * fine + 0.25 * finest);
return clamp(max(edge, roll) * torn, 0.0, 1.0) * mix(1.0, 0.7, smoothstep(1.0, 4.0, footprint));
}
fn inWater(ground: vec3f, world: vec2f, depth: f32, slope: f32, sunlight: f32, footprint: f32) -> vec3f {
if (!look(LOOK_WATER) || frame.water.w < 0.5 || depth <= 0.0) { return ground; }
let body = waterBody(ground, depth, sunlight);
let foam = foamAt(world, depth / max(slope, 0.02), footprint);
return mix(body, vec3f(0.80, 0.84, 0.86) * (0.6 + 0.4 * sunlight), 0.75 * foam);
}
`;

/** edge.wgsl */
export const EDGE_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${TERRAIN_AT_WGSL}
${EDGE_AT_WGSL}
${CLOUDS_WGSL}
${WATER_DEPTH_WGSL}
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
fn copyVertex(copy: u32, quad: u32, corner: vec2u) -> vec3f {
let n = u32(SCENE_EDGE_CELLS);
let cell = vec2u(quad % n, quad / n);
let offset = copyOffset(copy);
let seam = (offset.y == 0 && cell.x == 0u) || (offset.x == 0 && cell.y == 0u);
let t = vec2f(cell + select(corner, vec2u(0u), seam)) / f32(n);
let size = mapSize();
let world = vec2f(copyAxis(t.x, offset.x, size.x), copyAxis(t.y, offset.y, size.y));
return vec3f(world.x, extendedHeight(world), world.y);
}
fn alongEdge(p: f32, across: f32, alongX: bool) -> vec2f {
return select(vec2f(across, p), vec2f(p, across), alongX);
}
fn gridHeight(p: f32, size: vec2f, deep: f32, v: f32, far: bool, alongX: bool) -> f32 {
let cell = size.x / f32(SCENE_EDGE_CELLS);
let start = floor(p / cell) * cell;
let u = (p - start) / cell;
let near = select(-deep, size.y + deep, far);
let next = select(-2.0 * deep, size.y + 2.0 * deep, far);
let h10 = extendedHeight(alongEdge(start + cell, near, alongX));
let h01 = extendedHeight(alongEdge(start, next, alongX));
if (u + v < 1.0) {
let h00 = extendedHeight(alongEdge(start, near, alongX));
return h00 + u * (h10 - h00) + v * (h01 - h00);
}
let h11 = extendedHeight(alongEdge(start + cell, next, alongX));
return h11 + (1.0 - u) * (h01 - h11) + (1.0 - v) * (h10 - h11);
}
fn seamVertex(quad: u32, corner: vec2u) -> vec3f {
let squares = frame.terrain.xy - 1u;
let alongX = quad / 2u < 2u * squares.x;
let square = select(quad / 2u - 2u * squares.x, quad / 2u, alongX);
let count = select(squares.y, squares.x, alongX);
let size = select(mapSize().yx, mapSize(), vec2<bool>(alongX));
let far = square / count == 1u;
let s = frame.terrainScale.x;
let step = square % count + corner.x;
let p = f32(step) * s;
let row = quad % 2u + corner.y;
if (row == 2u) {
let deep = size.y * f32(SCENE_EDGE_BAND) / f32(SCENE_EDGE_CELLS);
let overlap = select(f32(SCENE_SEAM_OVERLAP), 0.0, step == 0u || step == count);
let world = alongEdge(p, select(-deep - overlap, size.y + deep + overlap, far), alongX);
return vec3f(world.x, gridHeight(p, size, deep, overlap / deep, far, alongX) - overlap / 8.0, world.y);
}
let under = select(0.0, s, row == 0u);
let world = alongEdge(p, select(under, size.y - under, far), alongX);
return vec3f(world.x, terrainAt(world.x, world.y) - 0.5 * under, world.y);
}
@vertex fn vs(@builtin(vertex_index) index: u32) -> Out {
let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
let corner = corners[index % 6u];
let quad = index / 6u;
let cells = u32(SCENE_EDGE_CELLS) * u32(SCENE_EDGE_CELLS);
let copies = u32(SCENE_EDGE_COPIES) * cells;
var p: vec3f;
if (quad < copies) { p = copyVertex(quad / cells, quad % cells, corner); }
else { p = seamVertex(quad - copies, corner); }
var out: Out;
out.height = p.y;
out.position = frame.viewProjection * vec4f(p, 1.0);
out.world = p.xz;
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
let soft = textureSampleBias(mapTexture, mapSampler, mirroredOnMap(in.world) / mapSize(), 4.0).rgb;
let normal = edgeNormal(in.world);
let alpha = edgeAlpha(in.world);
if (frame.mode.x == 1u || alpha <= 0.0) { discard; }
let around = skyAt(normalize(vec3f(in.world.x, in.height, in.world.y) - frame.eye.xyz));
if (look(LOOK_BEYOND)) { return vec4f(mix(around, beyond(minimap, soft, normal, around, in), alpha), 1.0); }
let luma = dot(minimap, LUMA);
let dimmed = minimap - (luma - min(1.0, luma * f32(SCENE_EDGE_BRIGHTNESS)));
let lit = clamp(dimmed * (dot(normal, frame.sun.xyz) * 0.5 + 1.0), vec3f(0.0), vec3f(1.0));
let p = vec3f(in.world.x, in.height, in.world.y);
let seen = hazed(groundTone(lit), p);
return vec4f(mix(around, seen, alpha), 1.0);
}
fn beyond(minimap: vec3f, soft: vec3f, normal: vec3f, around: vec3f, in: Out) -> vec3f {
let out = length(outsideMap(in.world));
let far = 1.0 - exp(-out / BEYOND_FADE);
let ground = mix(minimap, soft, smoothstep(0.0, 0.5, far));
let grey = mix(vec3f(dot(ground, LUMA)), ground, 0.75 - 0.35 * far);
let light = clamp(dot(normal, frame.sun.xyz), 0.0, 1.0) * cloudLight(vec3f(in.world.x, in.height, in.world.y));
let lit = grey * (0.35 + 0.65 * light);
let border = mix(1.0, BEYOND_DARK, smoothstep(0.0, BEYOND_BORDER, out));
let p = vec3f(in.world.x, in.height, in.world.y);
let end = mix(airColour() * BEYOND_AIR, around, frame.outside.w);
return hazed(mix(underSea(lit * border, -in.height, light), end, far), p);
}
fn underSea(ground: vec3f, depth: f32, light: f32) -> vec3f {
if (!look(LOOK_WATER) || frame.water.w < 0.5 || depth <= 0.0) { return ground; }
return waterBody(ground, depth, light);
}
const BEYOND_FADE = 1500.0;
const BEYOND_BORDER = 40.0;
const BEYOND_DARK = 0.55;
const BEYOND_AIR = 0.34;
`;

/** include/view-grid.wgsl */
export const VIEW_GRID_WGSL = `const GRID_LOS = 1u;
const GRID_AIR_LOS = 2u;
const GRID_RADAR = 4u;
const GRID_SONAR = 8u;
fn gridCell(i: i32, j: i32) -> u32 {
let w = i32(frame.view.y);
let h = i32(frame.view.z);
let n = u32(clamp(j, 0, h - 1) * w + clamp(i, 0, w - 1));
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
${NEARER_WGSL}
const EXPLOSION = 1u;
const FIRED = 2u;
const BEAM = 3u;
fn lifetime(type_: u32, radius: f32, duration: f32) -> f32 {
if (type_ == EXPLOSION) { return clamp(8.0 + radius / 12.0, 8.0, 30.0); }
if (type_ == BEAM) { return duration + 3.0; }
return 3.0;
}
fn flashCorner(p: vec3f, size: f32, c: u32, out: ptr<function, Out>) {
discCorner(p, size, c, out);
let corner = squareCorner(c);
let nearer = clearOfGround(corner.y, size * 0.5, 0.0, normalize(frame.eye.xyz - p).y);
(*out).position = clipNearer(facingCorner(p, size, corner), nearer);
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
if (type_ == EXPLOSION && look(LOOK_BLASTS)) { out.position = HIDDEN; return out; }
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
lightningCorner(p, e.end, instance, weaponColour(weapon, kind) * fade * fade, index, &out);
return out;
}
var size = 6.0;
var colour = vec3f(1.0, 0.9, 0.6);
if (type_ == EXPLOSION) {
size = max(radius, 6.0) * (0.35 + 0.65 * sqrt(age / life)) * 2.0;
colour = mix(vec3f(1.0, 0.5, 0.15), vec3f(1.0, 0.95, 0.8), fade);
}
flashCorner(p, visibleWidth(size, p, select(3.0, 5.0, type_ == EXPLOSION)), index, &out);
out.round = select(ROUND, SHAPED, type_ == EXPLOSION && effect(FX_EXPLOSION_SHAPES));
out.colour = vec4f(colour, fade);
if (type_ == FIRED && look(LOOK_SHOTS)) {
let shot = weaponSize(weapon);
flashCorner(p, visibleWidth(24.0 + 14.0 * min(shot.x, 6.0), p, 11.0), index, &out);
out.round = HALO;
out.colour = vec4f(vec3f(2.4, 1.8, 1.0), fade);
}
return out;
}
`;

/** fire.wgsl */
export const FIRE_WGSL = `${FRAME_WGSL}
${NOISE_WGSL}
struct Particle {
position: vec3f,
born: f32,
velocity: vec3f,
life: f32,
size: f32,
kind: f32,
seed: f32,
fogged: f32,
colour: vec4f,
}
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> viewGrid: array<u32>;
${VIEW_GRID_WGSL}
struct Out {
@builtin(position) position: vec4f,
@location(0) @interpolate(flat) colour: vec4f,
@location(1) local: vec2f,
@location(2) @interpolate(flat) look: vec3f,
}
const SMOKE = 0.0;
const FLAME = 1.0;
const EMBER = 2.0;
const TRAIL = 3.0;
const FLAME_REACH = 0.45;
fn placeAt(p: Particle, age: f32, t: f32) -> vec3f {
var at = p.position + p.velocity * (1.0 - exp(-0.1 * age)) * 10.0;
var sway = 3.5 * t;
var pace = 0.11;
if (p.kind == FLAME) { at.y += 8.5 * t * t; sway = mix(0.5, 2.5, t); }
else if (p.kind == SMOKE) { at.y += 0.02 * age * age; }
else if (p.kind >= TRAIL) { at.y += 0.004 * age * age; }
else { at.y += 0.004 * age * age; sway = 1.6; pace = 0.3; }
let phase = p.seed * 6.283185;
return at + sway * vec3f(
sin(age * pace + phase * 2.7),
0.35 * sin(age * pace * 0.65 + phase * 1.7),
cos(age * pace * 0.85 + phase * 3.8),
);
}
fn sizeAt(p: Particle, t: f32) -> f32 {
if (p.kind == EMBER) { return p.size * (1.0 - 0.45 * t); }
if (p.kind > TRAIL) { return p.size * FLAME_REACH; }
if (p.kind == TRAIL) { return p.size * (1.0 + 1.05 * t * (1.0 + t)) + 0.11 * t * p.life; }
let size = p.size * (1.0 + 4.0 * t * (1.0 + 0.6 * t));
return select(size, size * FLAME_REACH, p.kind == FLAME);
}
fn alphaAt(p: Particle, age: f32, t: f32) -> f32 {
if (p.kind >= TRAIL) { return p.colour.a * (1.0 - smoothstep(0.0, 1.0, t)); }
let a = p.colour.a * min(t * 8.0, 1.0) * (1.0 - smoothstep(0.6, 1.0, t));
if (p.kind != EMBER) { return a; }
return a * (0.55 + 0.45 * sin(age * 0.9 + p.seed * 31.4159));
}
fn colourAt(p: Particle, t: f32) -> vec3f {
if (p.kind <= TRAIL) { return p.colour.rgb; }
let cooled = min(t * 4.0, 1.0);
return p.colour.rgb * (1.0 - t) * (1.0 - t) * mix(vec3f(1.0), vec3f(1.0, 0.5, 0.6), cooled);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let p = particles[instance];
let age = frame.shots.x - p.born;
var out: Out;
out.position = vec4f(0.0, 0.0, -1.0, 1.0);
if (age < 0.0 || age >= p.life) { return out; }
if (p.fogged == 1.0 && !inSight(p.position)) { return out; }
let t = age / p.life;
let at = placeAt(p, age, t);
let sx = select(-1.0, 1.0, index == 2u || index == 4u || index == 5u);
let sy = select(-1.0, 1.0, index == 1u || index == 2u || index == 4u);
let toEye = normalize(frame.eye.xyz - at);
var right = cross(vec3f(0.0, 1.0, 0.0), toEye);
right = select(vec3f(1.0, 0.0, 0.0), normalize(right), dot(right, right) > 1e-6);
let up = cross(toEye, right);
let turn = fract(p.seed * 61.7) * 6.283185 + age * (p.seed - 0.5) * 0.016;
let c = cos(turn);
let s = sin(turn);
let off = right * (sx * c - sy * s) + up * (sx * s + sy * c);
out.position = frame.viewProjection * vec4f(at + off * sizeAt(p, t), 1.0);
out.colour = vec4f(colourAt(p, t), alphaAt(p, age, t));
out.local = vec2f(sx, sy);
out.look = vec3f(select(p.kind, p.kind - TRAIL, p.kind >= TRAIL), p.seed, t);
return out;
}
fn flame(local: vec2f, seed: f32, t: f32) -> vec2f {
let stage = floor(seed * 6.0) + t;
let grown = smoothstep(0.0, 1.0, stage) * (1.0 - smoothstep(4.0, 5.6, stage));
let place = local * 2.2 + seed * 97.0 + t;
let billow = noise(place);
let ragged = length(local) + 0.9 * (billow - 0.5);
let ball = 1.0 - smoothstep(0.3 * grown, 0.15 + 0.5 * grown, ragged);
let thread = 1.0 - abs(2.0 * noise(place * 2.8 + 1.6 * billow) - 1.0);
let bright = thread * thread;
return vec2f(0.35 + 0.45 * bright, ball * (0.3 + 0.35 * bright));
}
fn smoke(local: vec2f, seed: f32) -> f32 {
let r = length(local);
let mottle = noise(local * 3.0 + seed * 97.0);
return 0.47 * (1.0 - smoothstep(0.35, 0.95, r)) * (0.5 + mottle);
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let kind = in.look.x;
var colour = in.colour.rgb;
var a = in.colour.a;
if (kind == EMBER) {
let r2 = dot(in.local, in.local);
let core = exp(-4.0 * r2);
colour = mix(colour, vec3f(1.0, 0.95, 0.7), core * 0.5);
a *= core + 0.4 * exp(-1.6 * r2);
} else if (kind == FLAME) {
let texel = flame(in.local, in.look.y, in.look.z);
a *= texel.y;
colour *= texel.x * vec3f(1.0, 0.93, 0.79) + 0.6 * texel.x * texel.x;
} else {
a *= smoke(in.local, in.look.y);
colour *= 0.56;
}
if (a < 0.004) { discard; }
if (frame.mode.x == 1u) {
if (kind == SMOKE || a < 0.25) { discard; }
return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
}
return vec4f(colour * a, a);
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

/** include/plate-at.wgsl */
export const PLATE_AT_WGSL = `const PLATE_LIFT = 1.0;
fn plateCorner(index: u32, cells: u32) -> vec2f {
let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
let cell = index / 6u;
let at = vec2u(cell % cells, cell / cells) + corners[index % 6u];
return vec2f(at) / f32(cells) * 2.0 - 1.0;
}
fn plateAt(place: vec3f, sides: vec4f, corner: vec2f) -> vec4f {
let offset = corner * sides.zw;
let p = place.xz + sides.xy * offset.x + vec2f(-sides.y, sides.x) * offset.y;
let height = max(terrainAt(p.x, p.y), min(place.y, 0.0));
return frame.viewProjection * vec4f(p.x, height + PLATE_LIFT, p.y, 1.0);
}
`;

/** ground-blob.wgsl */
export const GROUND_BLOB_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${TERRAIN_AT_WGSL}
${PLATE_AT_WGSL}
struct Blob {
place: vec4f,
sides: vec4f,
shape: vec4f,
}
@group(0) @binding(2) var<storage, read> blobs: array<Blob>;
struct Out {
@builtin(position) position: vec4f,
@location(0) at: vec2f,
@location(1) @interpolate(flat) shape: vec4f,
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let blob = blobs[instance];
let corner = plateCorner(index, u32(SCENE_PLATE_CELLS));
var out: Out;
out.position = plateAt(blob.place.xyz, blob.sides, corner);
out.at = corner * blob.sides.zw;
let height = blob.shape.w;
let sunk = terrainAt(blob.place.x, blob.place.z) - blob.place.y;
out.shape = vec4f(blob.shape.xyz, blob.place.w * (1.0 - smoothstep(height * 0.4, height * 0.8, sunk)));
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { discard; }
let round = min(in.shape.x, in.shape.y) * 0.7;
let beyond = length(max(abs(in.at) - in.shape.xy + round, vec2f(0.0))) - round;
let near = max(1.0 - max(beyond, 0.0) / in.shape.z, 0.0);
return vec4f(0.0, 0.0, 0.0, in.shape.w * near * near);
}
`;

/** ground-contact.wgsl */
export const GROUND_CONTACT_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${TERRAIN_AT_WGSL}
${PLATE_AT_WGSL}
${NOISE_WGSL}
struct Contact {
place: vec4f,
sides: vec4f,
shape: vec4f,
neighbours: array<f32, 8>,
}
@group(0) @binding(2) var<storage, read> contacts: array<Contact>;
@group(0) @binding(3) var groundPicture: texture_2d<f32>;
@group(0) @binding(4) var pictureSampler: sampler;
struct Out {
@builtin(position) position: vec4f,
@location(0) world: vec2f,
@location(1) @interpolate(flat) contact: u32,
@location(2) @interpolate(flat) strength: f32,
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let place = contacts[instance].place;
let sides = contacts[instance].sides;
let corner = plateCorner(index, u32(SCENE_PLATE_CELLS));
let at = corner * sides.zw;
var out: Out;
out.position = plateAt(place.xyz, sides, corner);
out.world = place.xz + sides.xy * at.x + vec2f(-sides.y, sides.x) * at.y;
out.contact = instance;
out.strength = 1.0 - smoothstep(6.0, 16.0, abs(place.y - terrainAt(place.x, place.z)));
return out;
}
const EARTH = vec3f(1.16, 0.98, 0.78);
const EARTHY = 0.45;
const SOILED = 0.78;
const PICTURE_LEVEL = 2.0;
fn soil(world: vec2f) -> vec3f {
let ground = max(textureSampleLevel(groundPicture, pictureSampler, world / mapSize(), PICTURE_LEVEL).rgb, vec3f(0.02));
return min(SOILED * mix(ground, dot(ground, LUMA) * EARTH, EARTHY) / ground, vec3f(1.4));
}
fn dirt(contact: u32, world: vec2f, ragged: f32) -> f32 {
let place = contacts[contact].place;
let side = contacts[contact].sides.xy;
let shape = contacts[contact].shape;
let off = world - place.xz;
let at = vec2f(dot(off, side), dot(off, vec2f(-side.y, side.x)));
let round = min(min(shape.x, shape.y) * 0.6, 20.0);
let corner = max(abs(at) - shape.xy + round, vec2f(0.0));
let beyond = max(length(corner) - round, 0.0) / shape.z;
return place.w * (1.0 - smoothstep(0.0, 0.85, beyond + 1.1 * (ragged - 0.45))) * (1.0 - smoothstep(0.8, 1.0, beyond));
}
fn covered(contact: u32, much: f32, world: vec2f, ragged: f32) -> bool {
for (var i = 0u; i < 8u; i++) {
let other = contacts[contact].neighbours[i];
if (other < 0.0) { return false; }
let theirs = dirt(u32(other), world, ragged);
if (theirs > much || (theirs == much && u32(other) < contact)) { return true; }
}
return false;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let ragged = 0.55 * noise(in.world * 0.13) + 0.45 * noise(in.world * 0.37);
let much = dirt(in.contact, in.world, ragged);
if (frame.mode.x == 1u || much < 0.02 || covered(in.contact, much, in.world, ragged)) { discard; }
return vec4f(0.5 * mix(vec3f(1.0), soil(in.world), much * in.strength), 1.0);
}
`;

/** include/ground-block.wgsl */
export const GROUND_BLOCK_WGSL = `struct Ground {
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
`;

/** include/soft-noise.wgsl */
export const SOFT_NOISE_WGSL = `fn hash(p: vec2f) -> f32 {
let q = vec2u(vec2i(p) + 32768);
var h = q.x * 374761393u + q.y * 668265263u;
h = (h ^ (h >> 13u)) * 1274126177u;
return f32((h ^ (h >> 16u)) & 0xffffu) / 65535.0;
}
fn softNoise(p: vec2f) -> f32 {
let i = floor(p);
let f = fract(p);
let u = f * f * (3.0 - 2.0 * f);
return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), u.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), u.x), u.y) * 2.0 - 1.0;
}
`;

/** include/matters.wgsl */
export const MATTERS_WGSL = `const SAND = 0;
const GRAVEL = 1;
const GRASS = 2;
const ROCK = 3;
const SNOW = 4;
const EARTH = 5;
const BENT = 110.0;
`;

/** ground-matter-map.wgsl */
export const GROUND_MATTER_MAP_WGSL = `${FRAME_WGSL}
${GROUND_BLOCK_WGSL}
${SOFT_NOISE_WGSL}
${MATTERS_WGSL}
@group(0) @binding(1) var mapTexture: texture_2d<f32>;
@group(0) @binding(2) var mapSampler: sampler;
@group(0) @binding(3) var<uniform> ground: Ground;
@group(0) @binding(4) var distribution: texture_2d<f32>;
@group(0) @binding(5) var splatNormals: texture_2d_array<f32>;
@group(0) @binding(6) var groundNormals: texture_2d<f32>;
struct Out {
@builtin(position) position: vec4f,
@location(0) uv: vec2f,
}
struct Lies {
@location(0) first: vec4f,
@location(1) second: vec4f,
}
@vertex fn vs(@builtin(vertex_index) index: u32) -> Out {
let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
return Out(vec4f(corner * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), corner);
}
@fragment fn fs(in: Out) -> Lies {
let world = in.uv * mapSize();
let shares = matterShares(in.uv, world, steepness(in.uv));
let far = world / 520.0;
let moved = vec2f(softNoise(far), softNoise(far.yx + 71.3)) * 0.5 + 0.5;
let first = vec4f(shares[SAND], shares[GRAVEL], shares[GRASS], shares[ROCK]);
return Lies(first, vec4f(shares[SNOW], moved, besideOwn(in.uv)));
}
fn steepness(uv: vec2f) -> f32 {
let xz = textureSampleLevel(groundNormals, mapSampler, uv, 0.0).xy;
return length(xz) / max(sqrt(max(1.0 - dot(xz, xz), 0.0)), 0.05);
}
const OWN = vec2f(0.03, 0.11);
const LEFT = 0.5;
fn besideOwn(uv: vec2f) -> f32 {
if (ground.flags.y == 0u) { return 1.0; }
let place = select(uv, vec2f(uv.x, 1.0 - uv.y), ground.flips.x == 1u);
let cofac = textureSampleLevel(distribution, mapSampler, place, 0.0) * ground.splatMults;
let last = i32(textureNumLevels(splatNormals)) - 1;
var rough = 0.0;
for (var i = 0; i < 4; i++) {
let mean = textureLoad(splatNormals, vec2i(0), i, last).xyz * 2.0 - 1.0;
rough += cofac[i] * max(1.0 - length(mean), 0.0);
}
return mix(1.0, LEFT, smoothstep(OWN.x, OWN.y, rough));
}
fn mapColour(uv: vec2f) -> vec3f {
return textureSampleLevel(mapTexture, mapSampler, uv, 1.0).rgb;
}
fn matterShares(uv: vec2f, world: vec2f, slope: f32) -> array<f32, 6> {
let c = mapColour(uv);
let top = max(max(c.r, max(c.g, c.b)), 0.02);
let saturation = (top - min(c.r, min(c.g, c.b))) / top;
let bright = dot(c, LUMA);
let steep = smoothstep(0.3, 0.65, slope);
let green = smoothstep(-0.1, 0.03, (c.g - c.r) / top) * smoothstep(0.02, 0.15, (c.g - c.b) / top) * smoothstep(0.25, 0.42, saturation);
let pale = smoothstep(0.45, 0.62, bright) * (1.0 - smoothstep(0.12, 0.25, saturation)) * smoothstep(-0.1, -0.03, (c.b - c.r) / top);
let shaded = smoothstep(0.36, 0.5, bright) * (1.0 - smoothstep(0.05, 0.1, saturation));
let white = max(pale, shaded);
let warm = smoothstep(0.2, 0.32, (c.r - c.b) / top) * smoothstep(0.26, 0.38, bright) * (1.0 - green);
let turned = vec2f(world.x * 0.6 + world.y * 0.8, world.y * 0.6 - world.x * 0.8);
let patches = 0.6 * softNoise(turned / 340.0) + 0.4 * softNoise(world / 130.0);
let stony = 0.85 * smoothstep(0.12, 0.4, patches);
let soft = min(green + white + warm, 1.0) * (1.0 - steep);
let bare = max(1.0 - soft, 0.0);
let rough = max(steep, smoothstep(0.0, -0.3, patches));
var shares: array<f32, 6>;
shares[SAND] = warm * (1.0 - steep) * (1.0 - stony);
shares[GRASS] = green * (1.0 - steep) * (1.0 - 0.6 * stony);
shares[SNOW] = white * (1.0 - steep) * (1.0 - 0.15 * stony);
shares[ROCK] = bare * rough;
shares[EARTH] = bare * (1.0 - rough) * (1.0 - stony);
shares[GRAVEL] = max(1.0 - shares[SAND] - shares[GRASS] - shares[SNOW] - shares[ROCK] - shares[EARTH], 0.0);
return shares;
}
`;

/** ground-plate.wgsl */
export const GROUND_PLATE_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${TERRAIN_AT_WGSL}
${PLATE_AT_WGSL}
struct Plate {
place: vec4f,
sides: vec4f,
rect: vec4f,
}
@group(0) @binding(2) var<storage, read> plates: array<Plate>;
@group(0) @binding(3) var atlas: texture_2d<f32>;
@group(0) @binding(4) var atlasSampler: sampler;
struct Out {
@builtin(position) position: vec4f,
@location(0) uv: vec2f,
@location(1) @interpolate(flat) alpha: f32,
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let plate = plates[instance];
let corner = plateCorner(index, u32(SCENE_BUILDING_PLATE_CELLS));
var out: Out;
out.position = plateAt(plate.place.xyz, plate.sides, corner);
out.uv = mix(plate.rect.xw, plate.rect.yz, corner * 0.5 + 0.5);
out.alpha = plate.place.w;
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { discard; }
let plate = textureSample(atlas, atlasSampler, in.uv);
let glow = max(-0.2, sin(frame.waterFresnel.z * 2.0 / 30.0)) + 1.2;
return vec4f(toned(groundTone(plate.rgb * glow)), plate.a * in.alpha);
}
`;

/** ground-track.wgsl */
export const GROUND_TRACK_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${TERRAIN_AT_WGSL}
${PLATE_AT_WGSL}
${NOISE_WGSL}
struct Track {
place: vec4f,
sides: vec4f,
shape: vec4f,
}
@group(0) @binding(2) var<storage, read> tracks: array<Track>;
const FEET = 1.0;
const PRESSED = vec3f(0.68, 0.65, 0.63);
struct Out {
@builtin(position) position: vec4f,
@location(0) at: vec2f,
@location(1) world: vec2f,
@location(2) @interpolate(flat) shape: vec4f,
@location(3) @interpolate(flat) strength: f32,
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let track = tracks[instance];
let corner = plateCorner(index, u32(SCENE_PLATE_CELLS));
let sides = track.sides;
var out: Out;
out.position = plateAt(track.place.xyz, sides, corner);
out.at = corner * sides.zw;
out.world = track.place.xz + sides.xy * out.at.x + vec2f(-sides.y, sides.x) * out.at.y;
out.shape = track.shape;
out.strength = track.place.w;
return out;
}
fn feet(at: vec2f, along: f32, half: f32, pixel: f32) -> f32 {
let step = max(half * 1.1, 5.0);
let foot = along / step;
let side = select(-1.0, 1.0, fract(foot * 0.5) >= 0.5);
let off = vec2f(at.x - side * half * 0.55, (fract(foot) - 0.5) * step) / vec2f(half * 0.22, step * 0.38);
return 1.0 - smoothstep(0.7 - pixel / half, 1.0 + pixel / half, length(off));
}
fn bands(at: vec2f, along: f32, half: f32, pixel: f32) -> f32 {
let wide = half * 0.32;
let off = abs(abs(at.x) - half + wide) / wide;
let links = smoothstep(0.2, 0.5, abs(fract(along / 5.0) - 0.5) * 2.0);
return (1.0 - smoothstep(0.65, 1.0, off)) * mix(links, 0.75, smoothstep(0.6, 1.8, pixel));
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let pixel = length(fwidth(in.at));
if (frame.mode.x == 1u) { discard; }
let half = in.shape.x;
let along = in.shape.z + in.at.y + in.shape.y;
let print = select(bands(in.at, along, half, pixel), feet(in.at, along, half, pixel), in.shape.w == FEET);
let uneven = 0.6 + 0.4 * noise(in.world * 0.11);
return vec4f(0.5 * mix(vec3f(1.0), PRESSED, print * uneven * in.strength), 1.0);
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
const FONT = array<u32, 14>(
0x7B6Fu, 0x2C97u, 0x73E7u, 0x73CFu, 0x5BC9u, 0x79CFu, 0x79EFu, 0x7249u, 0x7BEFu, 0x7BCFu, 0x54A5u, 0x079Eu,
0x2E92u, 0x7EBFu,
);
const BUILD = 1.0;
const EMP = 2.0;
const PARALYSED = 3.0;
const SHIELD = 4.0;
const RELOAD = 5.0;
const STOCKPILE = 6.0;
const EMPTY = array(vec3f(0.0), vec3f(1.0), vec3f(0.4, 0.4, 0.67), vec3f(0.6, 0.6, 1.0),
vec3f(0.15, 0.4, 0.4), vec3f(0.03, 0.4, 0.4), vec3f(0.6), vec3f(0.5, 0.25, 0.0),
vec3f(0.0, 1.0, 0.0), vec3f(0.75, 0.15, 0.75));
const FULL = array(vec3f(0.0), vec3f(1.0), vec3f(0.6, 0.6, 1.0), vec3f(0.6, 0.6, 1.0),
vec3f(0.3, 0.8, 0.8), vec3f(0.05, 0.6, 0.6), vec3f(0.8), vec3f(1.0, 0.5, 0.0),
vec3f(0.85, 1.0, 0.85), vec3f(1.0, 0.2, 1.0));
const DECLINE_SECONDS = 40.0;
fn signOf(kind: f32) -> u32 {
if (kind == PARALYSED) { return FONT[11]; }
if (kind == STOCKPILE) { return FONT[12]; }
return select(FONT[10], FONT[13], kind == RELOAD);
}
fn glyphOf(slot: u32, number: u32, kind: f32) -> u32 {
if (slot == 0u) { return signOf(kind); }
if (kind == RELOAD) { return 0u; }
if (slot == 1u) { return FONT[number % 10u]; }
return select(0u, FONT[number / 10u % 10u], number >= 10u);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let bar = bars[instance * 2u];
let extra = bars[instance * 2u + 1u];
let centre = frame.viewProjection * vec4f(bar.xyz, 1.0);
let pixels = clamp(extra.x * frame.viewport.w / max(centre.w, 1e-3), MIN_PIXELS, MAX_PIXELS) * frame.ui.x;
let high = max(3.0, frame.viewport.z * 0.6) * frame.ui.x * frame.ui.y;
let stunned = extra.w == PARALYSED;
let stocked = extra.w == STOCKPILE;
let value = select(clamp(bar.w, 0.0, 1.0), fract(bar.w), stocked);
var number = select(value * 100.0, (bar.w - 1.0) * DECLINE_SECONDS, stunned);
if (stocked) { number = min(floor(bar.w), 99.0); }
let isGlyph = index >= 12u;
let fill = index >= 6u && !isGlyph;
let c = ORDER[index % 6u];
let u = select(0.0, 1.0, c == 1u || c == 2u);
let vUp = select(0.0, 1.0, c >= 2u);
let tall = high * GLYPH_HEIGHT;
let numbered = pixels >= GLYPH_MIN_BAR;
let down = -extra.z * select(high + 2.0, tall + 2.0, numbered && extra.w >= SHIELD);
let inset = select(0.0, 1.0, fill);
var x = -0.5 * pixels + inset + u * select(pixels, (pixels - 2.0) * value, fill);
var y = (vUp - 0.5) * (high - 2.0 * inset) + down;
var glyph = 0u;
if (isGlyph) {
let slot = (index - 12u) / 6u;
let wide = tall * 0.62;
x = -0.5 * pixels - 3.0 - wide * f32(slot + 1u) + u * wide * 0.8;
y = (vUp - 0.5) * tall + down;
let untold = stunned && bar.w == 1.0;
if (extra.w >= BUILD && numbered && !untold) { glyph = glyphOf(slot, u32(number), extra.w); }
}
let offset = vec2f(x, y) * 2.0 / frame.viewport.xy;
var out: Out;
out.position = vec4f(centre.xy + offset * centre.w, 0.0, centre.w);
if (centre.w <= 0.0 || (isGlyph && glyph == 0u)) { out.position = vec4f(0.0, 0.0, -1.0, 1.0); }
let warm = mix(vec3f(0.9, 0.1, 0.05), vec3f(0.95, 0.85, 0.1), clamp(value * 2.0, 0.0, 1.0));
var colour = mix(warm, vec3f(0.15, 0.85, 0.2), clamp(value * 2.0 - 1.0, 0.0, 1.0));
if (extra.w >= BUILD) { colour = mix(EMPTY[u32(extra.w)], FULL[u32(extra.w)], value); }
if (isGlyph) { colour = select(colour, vec3f(1.0), extra.w >= EMP); }
let flash = stunned && frame.shots.x % 10.0 > 4.0;
out.colour = select(vec3f(select(0.05, 0.55, flash)), colour, fill || isGlyph);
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
const CELL = f32(SCENE_CELL);
const SELECTED_WHITE = 0.8;
fn inset(pixels: f32) -> f32 {
return 0.5 * exp2(ceil(log2(max(1.0, CELL / pixels)))) / CELL;
}
struct Out {
@builtin(position) position: vec4f,
@location(0) uv: vec2f,
@location(1) colour: vec4f,
@location(2) @interpolate(flat) team: u32,
@location(3) @interpolate(flat) cell: vec3f,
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
out.uv = vec2f(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5);
out.colour = vec4f(mix(teams[team].rgb, vec3f(1.0), min(1.0, SELECTED_WHITE * look.w)), look.y);
out.team = team;
out.cell = vec3f(cell, inset(look.x * 2.0));
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let uv = (in.cell.xy + clamp(in.uv, vec2f(in.cell.z), vec2f(1.0 - in.cell.z))) / ATLAS_CELLS;
let texel = textureSampleGrad(atlas, atlasSampler, uv, dpdx(in.uv) / ATLAS_CELLS, dpdy(in.uv) / ATLAS_CELLS);
if (texel.a <= 0.05) { discard; }
if (frame.mode.x == 1u) {
if (texel.a < 0.5) { discard; }
return classColour(CLASS_ICON, in.team);
}
return vec4f(texel.rgb * in.colour.rgb, texel.a * in.colour.a);
}
`;

/** include/build-grid.wgsl */
export const BUILD_GRID_WGSL = `const GRID = 8.0;
fn unfinished(built: f32) -> f32 { return smoothstep(0.0, 0.05, 1.0 - built); }
fn gridLine(place: vec3f, perPixel: vec3f) -> f32 {
let away = abs(fract(place / GRID - 0.5) - 0.5) * GRID / max(perPixel, vec3f(1e-4));
let lines = select(vec3f(0.0), 1.0 - away, perPixel > vec3f(1e-3));
let seen = smoothstep(-0.5, 1.0, 1.0 / max(dot(perPixel, vec3f(1.0)), 1e-4));
return clamp(max(max(lines.x, lines.y), lines.z), 0.0, 1.0) * seen;
}
fn wavering(levels: vec4f, place: vec3f, built: f32) -> vec4f {
if (!effect(FX_UNIT_STATE_NOISE)) { return levels; }
let still = spaceNoise(place * 0.1) * 2.0 - 1.0;
let moving = spaceNoise(place * 0.05 + 31.0) * 2.0 - 1.0;
let noise = still + moving * sin(frame.shots.x * 0.042342);
return mix(levels, vec4f(noise), 0.05 * unfinished(built));
}
`;

/** include/foam.wgsl */
export const FOAM_WGSL = `const FOAM = 0u;
const LACE = 1u;
const PLUME = 2u;
const WAVE = 3u;
const STREAK = 4u;
const DROPS = 5u;
const FLASH = 6u;
const FLARE = 7u;
const SPRAY = 9u;
const TURN = mat2x2f(0.8, 0.6, -0.6, 0.8);
fn specksOf(p: vec2f, seed: f32) -> f32 {
let q = TURN * p;
return 0.6 * noise(p + seed * 41.0) + 0.4 * noise(q * 2.3 + seed * 23.0);
}
fn foamOf(p: vec2f, seed: f32) -> vec2f {
let clumps = noise(p * 2.6 + seed * 97.0);
let r = length(p) + 0.3 * (clumps - 0.5);
let thick = 0.58 + 0.4 * exp(-10.0 * r * r) + 0.26 * smoothstep(0.35, 0.65, r);
let cover = thick * (1.0 - smoothstep(0.66, 0.92, r));
let holes = smoothstep(0.2, 0.7, 0.55 * clumps + 0.45 * noise(p * 6.5 + seed * 41.0));
let specks = specksOf(p * 11.0, seed);
let a = cover * holes;
return vec2f(a * (0.7 + 0.75 * specks), a);
}
fn laceOf(p: vec2f, seed: f32) -> vec2f {
let r = length(p);
let bend = noise(p * 2.7 + seed * 61.0);
let q = TURN * p * 4.0 + bend * 2.2 + seed * 97.0;
let veins = 1.0 - abs(2.0 * noise(q) - 1.0);
let fine = 1.0 - abs(2.0 * noise(p * 9.0 + bend * 3.0 + seed * 31.0) - 1.0);
let net = 0.55 * veins * veins * veins + 0.45 * fine * fine * fine;
let specks = specksOf(p * 14.0, seed);
let edge = 1.0 - smoothstep(0.5, 0.95, r + 0.35 * (bend - 0.5));
let c = edge * (0.08 + net * (0.5 + 0.35 * smoothstep(0.3, 0.7, r)) * (0.35 + 1.1 * specks));
return vec2f(c, edge * 0.3 + 0.5 * c);
}
fn plumeOf(p: vec2f, seed: f32) -> vec2f {
let up = 0.5 * (p.y + 1.0);
let width = 0.1 + 0.42 * up;
let across = abs(p.x + 0.25 * (noise(vec2f(up * 2.5, seed * 53.0)) - 0.5)) / width;
let body = (1.0 - smoothstep(0.35, 1.0, across)) * smoothstep(0.03, 0.2, up) * (1.0 - smoothstep(0.55, 0.95, up));
let torn = noise(vec2f(p.x * 6.0, p.y * 2.5) + seed * 97.0);
let specks = specksOf(vec2f(p.x * 12.0, p.y * 7.0), seed);
let c = body * smoothstep(0.15, 0.75, torn) * (0.45 + 1.1 * specks);
return vec2f(c, body);
}
fn sprayOf(p: vec2f, seed: f32) -> vec2f {
let clumps = noise(p * 3.2 + seed * 97.0);
let r = length(p) + 0.75 * (clumps - 0.5);
let body = exp(-3.0 * r * abs(r)) * (1.0 - smoothstep(0.5, 0.95, length(p)));
let c = body * (0.3 + 1.1 * specksOf(p * 9.0, seed));
return vec2f(0.8 * c, 0.7 * body);
}
fn waveOf(p: vec2f) -> vec2f {
let x = p.x + 0.45 * p.y * p.y;
let c = smoothstep(-0.65, 0.1, x) * (1.0 - smoothstep(0.1, 0.4, x)) * (1.0 - smoothstep(0.45, 0.85, abs(p.y)));
return vec2f(0.9 * c, c);
}
fn streakOf(p: vec2f, seed: f32) -> vec2f {
let width = 0.05 + 0.2 * (1.0 - smoothstep(-0.8, 0.7, p.x));
let across = p.y / width;
let line = exp(-1.5 * across * across) * smoothstep(-1.0, -0.65, p.x) * (1.0 - smoothstep(-0.2, 1.0, p.x));
let c = line * (0.75 + 0.5 * noise(p * vec2f(5.0, 16.0) + seed * 97.0));
return vec2f(c, line);
}
fn dropsOf(p: vec2f, seed: f32) -> vec2f {
let c = smoothstep(0.86, 0.94, noise(p * 7.0 + seed * 97.0)) * (1.0 - smoothstep(0.8, 1.0, length(p)));
return vec2f(c, c);
}
fn foamTexel(shape: u32, p: vec2f, seed: f32) -> vec2f {
let r = length(p);
switch shape {
case FOAM: { return foamOf(p, seed); }
case LACE: { return laceOf(p, seed); }
case PLUME: { return plumeOf(p, seed); }
case WAVE: { return waveOf(p); }
case STREAK: { return streakOf(p, seed); }
case DROPS: { return dropsOf(p, seed); }
case FLASH: { return vec2f(1.0 - smoothstep(0.35, 0.92, r), 0.0); }
case FLARE: { return vec2f(0.95 * (1.0 - r), 0.7 * smoothstep(0.0, 0.2, r) * (1.0 - r)); }
case SPRAY: { return sprayOf(p, seed); }
default: { return vec2f(smoothstep(0.4, 0.85, r) * (1.0 - smoothstep(0.88, 1.0, r))); }
}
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

/** include/ground-look.wgsl */
export const GROUND_LOOK_WGSL = `const LOOK_FORM = 1u;
const LOOK_RELIEF = 2u;
const LOOK_VARIETY = 4u;
const LOOK_CLIFFS = 8u;
const CLIFF = vec2f(0.5, 0.8);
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
fn tileHeight(world: vec2f, lod: f32) -> f32 {
let p = world / ground.pages.z;
let page = clamp(floor(p), vec2f(0.0), ground.pages.xy - 1.0);
return dot(textureSampleLevel(tiles, mapSampler, p - page, i32(page.y * ground.pages.x + page.x), lod).rgb, LUMA);
}
fn mapHeight(world: vec2f, lod: f32) -> f32 {
return dot(textureSampleLevel(mapTexture, mapSampler, world / mapSize(), lod).rgb, LUMA);
}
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
fn relief(normal: vec3f, world: vec2f, footprint: f32) -> vec3f {
let shown = 1.0 - smoothstep(vec2f(1.5, 5.0), vec2f(4.0, 12.0), vec2f(footprint));
let slope = 0.9 * shown.x * tileSlope(world, 5.0, 2.0) + 1.35 * shown.y * tileSlope(world, 16.0, 3.0) + 0.6 * mapSlope(world, 48.0, 1.5);
let bounded = 0.75 * slope / (1.0 + length(slope));
return normalize(normal - vec3f(bounded.x, 0.0, bounded.y));
}
fn variety(uv: vec2f, world: vec2f) -> vec3f {
let near = textureSampleLevel(mapTexture, mapSampler, uv, 1.0).rgb;
let around = textureSampleLevel(mapTexture, mapSampler, uv, 5.0).rgb;
let own = pow(clamp((dot(near, LUMA) + 0.04) / (dot(around, LUMA) + 0.04), 0.6, 1.25), 0.6);
let turned = vec2f(world.x * 0.8 - world.y * 0.6, world.x * 0.6 + world.y * 0.8);
let large = softNoise(turned / 900.0) * 0.6 + softNoise(turned / 370.0) * 0.4;
let small = softNoise(world / 140.0) * 0.6 + softNoise(turned / 55.0) * 0.4;
let warm = softNoise(world / 620.0 + 40.0);
let gain = own * (1.0 + 0.16 * large + 0.12 * small) * (1.0 + 0.05 * warm * vec3f(1.0, 0.1, -1.0));
let room = 1.0 - smoothstep(0.3, 0.55, dot(around, LUMA));
return min(gain, mix(vec3f(1.0), gain, room));
}
struct Place {
at: vec3f,
dx: vec3f,
dy: vec3f,
}
fn cliffAt(surface: vec3f) -> f32 {
if (!look(LOOK_CLIFFS) || ground.flags.y == 0u) { return 0.0; }
return 1.0 - smoothstep(CLIFF.x, CLIFF.y, surface.y);
}
fn sideShares(surface: vec3f) -> vec2f {
let w = pow(abs(surface.xz), vec2f(4.0));
return w / max(w.x + w.y, 1e-6);
}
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
fn cliffSky(normal: vec3f, surface: vec3f, cliff: f32) -> f32 {
return mix(1.0, clamp((0.45 + normal.y) / (0.45 + surface.y), 0.45, 1.7), cliff);
}
fn softTile(world: vec2f) -> vec3f {
let p = world / ground.pages.z;
let page = clamp(floor(p), vec2f(0.0), ground.pages.xy - 1.0);
return textureSampleLevel(tiles, mapSampler, p - page, i32(page.y * ground.pages.x + page.x), 3.0).rgb;
}
`;

/** include/ground-matter.wgsl */
export const GROUND_MATTER_WGSL = `${MATTERS_WGSL}
const LOOK_MATTER = 2097152u;
const LOOK_DRIFTS = 4194304u;
const MATTER_SLOPE = 1.5;
const MATTER_LEVELS = 9.0;
const MATTER_DEPTH = -12.0;
const MATTER_FAR = vec2f(6.0, 11.0);
const CLOSE_FAR = vec2f(0.7, 1.1);
const CLOSE = array(170.0, 130.0, 100.0, 240.0, 260.0, 190.0);
const WIDE = array(610.0, 310.0, 330.0, 900.0, 940.0, 720.0);
const CLOSE_STRENGTH = array(0.8, 0.8, 0.7, 0.7, 0.5, 0.6);
const WIDE_STRENGTH = array(0.4, 0.55, 0.7, 0.35, 0.3, 0.35);
const WIDE_TURN = vec2f(0.83, 0.5577);
struct Matter {
bend: vec2f,
shade: f32,
}
fn matterShown(height: f32, cliff: f32, footprint: f32) -> f32 {
if (!look(LOOK_MATTER | LOOK_DRIFTS)) { return 0.0; }
return (1.0 - cliff) * smoothstep(MATTER_DEPTH, 0.0, height) * (1.0 - smoothstep(MATTER_FAR.x, MATTER_FAR.y, footprint));
}
struct Largest {
layers: vec2i,
shares: vec3f,
}
fn withShare(l: Largest, layer: i32, share: f32) -> Largest {
if (share > l.shares.x) { return Largest(vec2i(layer, l.layers.x), vec3f(share, l.shares.xy)); }
if (share > l.shares.y) { return Largest(vec2i(l.layers.x, layer), vec3f(l.shares.x, share, l.shares.y)); }
return Largest(l.layers, vec3f(l.shares.xy, max(l.shares.z, share)));
}
fn largestShares(first: vec4f, snow: f32) -> Largest {
var l = Largest(vec2i(SAND, GRAVEL), vec3f(first.x, 0.0, 0.0));
l = withShare(l, GRAVEL, first.y);
l = withShare(l, GRASS, first.z);
l = withShare(l, ROCK, first.w);
l = withShare(l, SNOW, snow);
return withShare(l, EARTH, 1.0 - dot(first, vec4f(1.0)) - snow);
}
fn turnedBy(v: vec2f, turn: vec2f) -> vec2f {
return vec2f(v.x * turn.x - v.y * turn.y, v.x * turn.y + v.y * turn.x);
}
fn matterLayer(layer: i32, world: vec2f, size: f32, level: f32) -> vec4f {
return textureSampleLevel(matterTexture, repeatSampler, world / size, layer, level - log2(size)) * 2.0 - 1.0;
}
fn matterSample(layer: i32, world: vec2f, level: f32, close: f32) -> vec4f {
var sum = vec4f(0.0);
if (close > 0.0) { sum += close * CLOSE_STRENGTH[layer] * matterLayer(layer, world, CLOSE[layer], level); }
if (look(LOOK_DRIFTS)) {
let wide = matterLayer(layer, turnedBy(world, WIDE_TURN), WIDE[layer], level);
sum += WIDE_STRENGTH[layer] * vec4f(turnedBy(wide.xy, vec2f(WIDE_TURN.x, -WIDE_TURN.y)), wide.zw);
}
return sum;
}
const MEETING = 0.35;
const LEAST = 0.1;
fn matterAt(p: Place, uv: vec2f, footprint: f32) -> Matter {
let second = textureSampleLevel(matterMap, mapSampler, uv, 1, 0.0);
let l = largestShares(textureSampleLevel(matterMap, mapSampler, uv, 0, 0.0), second.x);
let world = p.at.xz + BENT * (second.yz * 2.0 - 1.0);
let level = MATTER_LEVELS + 0.25 * log2(max(dot(p.dx.xz, p.dx.xz) * dot(p.dy.xz, p.dy.xz), 1e-12));
let close = select(0.0, 1.0 - smoothstep(CLOSE_FAR.x, CLOSE_FAR.y, footprint), look(LOOK_MATTER));
let ahead = l.shares.xy - l.shares.z;
let weights = ahead * ahead;
let least = LEAST * weights.x;
var texel = matterSample(l.layers.x, world, level, close);
if (weights.y > least) {
let other = matterSample(l.layers.y, world, level, close);
let over = (weights.y - least) * exp2((other.z - texel.z) / MEETING);
texel = mix(texel, other, over / (weights.x + over));
}
return Matter(texel.xy * MATTER_SLOPE * second.w, 0.4 * texel.w * second.w);
}
`;

/** include/ground-shade.wgsl */
export const GROUND_SHADE_WGSL = `const SHADE_EDGE = 6.0;
fn sunOverHills(world: vec3f) -> f32 {
let size = vec2f(textureDimensions(groundShade));
let uv = (world.xz / mapSize() * (size - 1.0) + 0.5) / size;
let edge = select(SHADE_EDGE, 4.0 * SHADE_EDGE, look(LOOK_SHADOWS));
return 1.0 - smoothstep(0.0, edge, textureSampleLevel(groundShade, lightSampler, uv, 0.0).r - world.y);
}
`;

/** include/light-falloff.wgsl */
export const LIGHT_FALLOFF_WGSL = `fn lightFalloff(share: f32) -> f32 {
let near = clamp(1.0 - share, 0.0, 1.0);
let near2 = near * near;
return min(mix(near2 * sqrt(near), near2 * (3.0 - 2.0 * near), 0.17) * (1.0 + 0.22 * near2), 1.0);
}
`;

/** include/lights-at.wgsl */
export const LIGHTS_AT_WGSL = `const LIGHT_STRENGTH = 1.8;
const LIGHT_TINT = vec2f(0.3, 0.8);
const LIGHT_MOST = vec2f(0.8, 0.3);
const LIGHT_LARGE = vec2f(200.0, 600.0);
const LIGHT_RIM = 0.9;
fn lightsAt(p: vec3f, normal: vec3f, albedo: vec3f) -> vec3f {
if (frame.lights.z == 0.0) { return vec3f(0.0); }
let across = (p.xz - frame.lights.xy) * frame.lights.zw;
let rim = max(abs(across.x), abs(across.y));
if (rim >= 1.0) { return vec3f(0.0); }
let uv = across * 0.5 + 0.5;
let place = textureSampleLevel(lightPlaces, lightSampler, uv, 0.0);
if (place.w < 1e-4) { return vec3f(0.0); }
let colour = textureSampleLevel(lightColours, lightSampler, uv, 0.0);
let mean = place.xyz / place.w;
let radius = max(colour.a / place.w, 1.0);
let towards = vec3f(mean.x, mean.y - p.y, mean.z);
let away = max(length(towards), 1.0);
let height = min(lightFalloff(away / radius) / max(lightFalloff(length(mean.xz) / radius), 1e-3), 1.0);
let facing = clamp(dot(normal, towards) / away, 0.0, 1.0);
let large = smoothstep(LIGHT_LARGE.x, LIGHT_LARGE.y, radius);
let tint = mix(vec3f(1.0), 2.0 * max(albedo, vec3f(0.2)), mix(LIGHT_TINT.x, LIGHT_TINT.y, large));
let light = colour.rgb * tint * (LIGHT_STRENGTH * facing * height * (1.0 - smoothstep(LIGHT_RIM, 1.0, rim)));
if (look(LOOK_GLOW)) {
let more = light * mix(1.8, 1.5, large);
return more / (1.0 + max(more.r, max(more.g, more.b)) / mix(0.9, 0.6, large));
}
let excess = max(light.r, max(light.g, light.b)) / mix(LIGHT_MOST.x, LIGHT_MOST.y, large);
return light / sqrt(1.0 + excess * excess);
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

/** include/sunlight.wgsl */
export const SUNLIGHT_WGSL = `${GROUND_SHADE_WGSL}
${CLOUDS_WGSL}
fn sunlightAt(world: vec3f, normal: vec3f) -> f32 {
return shadowLight(world, normal) * cloudLight(world);
}
fn shadowLight(world: vec3f, normal: vec3f) -> f32 {
let shadows = frame.shadowLook;
if (shadows.x == 0.0) { return 1.0; }
if (look(LOOK_SHADOWS) && dot(normal, frame.sun.xyz) <= 0.0) { return 1.0 - shadows.y; }
let at = frame.shadow * vec4f(world + normal * shadows.z, 1.0);
let uv = vec2f(0.5 + 0.5 * at.x, 0.5 - 0.5 * at.y);
let lit = shadowEdge(uv, at.z);
let reached = clamp((1.0 - max(abs(at.x), abs(at.y))) * 16.0, 0.0, 1.0);
return mix(1.0, min(mix(1.0, lit, reached), sunOverHills(world)), shadows.y);
}
fn shadowEdge(uv: vec2f, depth: f32) -> f32 {
if (look(LOOK_SHADOWS)) { return softEdge(uv, depth); }
return fourReads(uv, depth, frame.shadowLook.w * 0.75) / 4.0;
}
fn fourReads(uv: vec2f, depth: f32, near: f32) -> f32 {
return shadowRead(uv + vec2f(-near, -near), depth) + shadowRead(uv + vec2f(near, -near), depth)
+ shadowRead(uv + vec2f(-near, near), depth) + shadowRead(uv + vec2f(near, near), depth);
}
const SUN_WIDTH = 0.02;
const WIDEST = 6.0;
const SEARCHED = 16;
const TAPS = 12;
const NARROW = 1.4;
const SEARCHABLE = f32(SCENE_SHADOW_TILE * SCENE_SHADOW_TILES_AROUND);
fn softEdge(uv: vec2f, depth: f32) -> f32 {
let elmo = 0.5 * length(vec3f(frame.shadow[0].x, frame.shadow[1].x, frame.shadow[2].x));
let deep = length(vec3f(frame.shadow[0].z, frame.shadow[1].z, frame.shadow[2].z));
let texel = frame.shadowLook.w;
let range = depthsAround(uv);
if (depth <= range.x) { return 1.0; }
if (depth > range.y) { return 0.0; }
let casters = castersAround(uv, depth, clamp(WIDEST * elmo, 2.0 * texel, SEARCHABLE * texel));
if (casters.share == 0.0 || casters.share == 1.0) { return 1.0 - casters.share; }
let wide = min(casters.away / deep * SUN_WIDTH, WIDEST) * elmo;
if (wide < NARROW * texel) { return fourReads(uv, depth, 0.7 * max(wide, texel)) / 4.0; }
var lit = 0.0;
for (var i = 0; i < TAPS; i++) { lit += shadowRead(uv + spiral(i, TAPS) * wide, depth); }
return lit / f32(TAPS);
}
fn depthsAround(uv: vec2f) -> vec2f {
let at = clamp(uv, vec2f(0.0), vec2f(0.99999)) * vec2f(textureDimensions(shadowRange));
return textureLoad(shadowRange, vec2i(at), 0).xy;
}
struct Casters { away: f32, share: f32 }
fn castersAround(uv: vec2f, depth: f32, reach: f32) -> Casters {
let size = 1.0 / frame.shadowLook.w;
var sum = 0.0;
var found = 0.0;
for (var i = 0; i < SEARCHED; i++) {
let at = vec2i(clamp(uv + spiral(i, SEARCHED) * reach, vec2f(0.0), vec2f(0.99999)) * size);
let there = textureLoad(shadowMap, at, 0);
if (there < depth) { sum += depth - there; found += 1.0; }
}
return Casters(sum / max(found, 1.0), found / f32(SEARCHED));
}
fn spiral(i: i32, n: i32) -> vec2f {
let angle = f32(i) * 2.399963;
return vec2f(cos(angle), sin(angle)) * sqrt((f32(i) + 0.5) / f32(n));
}
fn shadowRead(uv: vec2f, depth: f32) -> f32 {
return textureSampleCompareLevel(shadowMap, shadowSampler, uv, depth);
}
`;

/** include/unit-ground.wgsl */
export const UNIT_GROUND_WGSL = `const LOOK_BOUNCE = 16777216u;
const LOOK_DUST = 33554432u;
const LOOK_CONTACT = 67108864u;
const LOOK_GROUNDED = LOOK_BOUNCE | LOOK_DUST;
const PICTURE_LEVEL = 2.0;
const BOUNCE = 1.15;
const MIRRORED = 0.9;
const TEAM_HELD = 0.9;
struct Around { ground: vec3f, light: vec3f, open: f32 }
fn groundUnder(world: vec3f) -> vec3f {
if (!look(LOOK_GROUNDED)) { return vec3f(0.0); }
return textureSampleLevel(groundPicture, lightSampler, world.xz / mapSize(), PICTURE_LEVEL).rgb;
}
fn around(ground: vec3f, mask: f32, n: vec3f, sunlight: f32) -> Around {
let sun = mix(0.3, 1.0, sunlight);
let light = frame.modelAmbient.rgb * ambientTint() + frame.modelDiffuse.rgb * sunTint(sun) * frame.sun.y * sun;
let held = mix(TEAM_HELD, 1.0, smoothstep(0.0, 0.5, n.y));
return Around(ground, ground * light * BOUNCE, 1.0 - held * smoothstep(0.0, 0.5, mask));
}
fn groundedAmbient(plain: vec3f, sky: vec3f, n: vec3f, near: Around) -> vec3f {
if (!look(LOOK_BOUNCE)) { return plain; }
return mix(plain, mix(near.light, sky, clamp(n.y * 0.5 + 0.5, 0.0, 1.0)), near.open);
}
fn groundedReflection(plain: vec3f, r: vec3f, roughness: f32, near: Around) -> vec3f {
if (!look(LOOK_BOUNCE)) { return plain; }
let share = mix(1.0 - smoothstep(-0.3, 0.1, r.y), 0.15, roughness);
return mix(plain, near.light * MIRRORED, share * near.open);
}
fn groundedTint(half: vec3f, tint: vec3f, near: Around) -> vec3f {
if (!look(LOOK_BOUNCE)) { return half; }
return mix(half, tint, near.open);
}
const VEIL = 0.03;
const HELD = 0.4;
fn groundedRange(colour: vec3f, near: Around) -> vec3f {
if (!look(LOOK_BOUNCE)) { return colour; }
let peak = max(colour.r, max(colour.g, colour.b));
let grey = min(colour.r, min(colour.g, colour.b)) / max(peak, 1e-3);
let over = max(peak - 0.5, 0.0);
let held = colour * mix(1.0, (0.5 + 0.38 * over / (over + 0.38)) / max(peak, 1e-3), step(0.5, peak) * grey);
return mix(colour, held + near.light * VEIL * (1.0 - clamp(peak, 0.0, 1.0)), near.open * HELD);
}
fn dustOf(ground: vec3f) -> vec3f {
return mix(vec3f(dot(ground, LUMA)), ground, 1.1) * 0.46;
}
fn footShade(height: f32) -> f32 {
if (!look(LOOK_CONTACT)) { return 1.0; }
return 1.0 - 0.3 * exp(-max(height, 0.0) / 4.0);
}
`;

/** include/unit-states.wgsl */
export const UNIT_STATES_WGSL = `fn frameTime() -> f32 { return frame.waterFresnel.z; }
fn permute4(x: vec4f) -> vec4f { return ((x * 34.0 + 1.0) * x) % vec4f(289.0); }
fn permute1(x: f32) -> f32 { return ((x * 34.0 + 1.0) * x) % 289.0; }
fn gradient4(j: f32, ip: vec3f) -> vec4f {
let p = floor(fract(vec3f(j) * ip) * 7.0) * ip.z - 1.0;
let w = 1.5 - dot(abs(p), vec3f(1.0));
let below = select(vec3f(0.0), vec3f(1.0), p < vec3f(0.0));
return vec4f(p + (below * 2.0 - 1.0) * select(0.0, 1.0, w < 0.0), w);
}
fn simplex4(v: vec4f) -> f32 {
const SKEW = 0.309016994374947451;
const UNSKEW = 0.138196601125010504;
let cell = floor(v + dot(v, vec4f(SKEW)));
let x0 = v - cell + dot(cell, vec4f(UNSKEW));
let isX = step(x0.yzw, x0.xxx);
let isYZ = step(x0.zww, x0.yyz);
let rank = vec4f(
isX.x + isX.y + isX.z,
1.0 - isX.x + isYZ.x + isYZ.y,
1.0 - isX.y + 1.0 - isYZ.x + isYZ.z,
1.0 - isX.z + 1.0 - isYZ.y + 1.0 - isYZ.z,
);
let i3 = clamp(rank, vec4f(0.0), vec4f(1.0));
let i2 = clamp(rank - 1.0, vec4f(0.0), vec4f(1.0));
let i1 = clamp(rank - 2.0, vec4f(0.0), vec4f(1.0));
let x1 = x0 - i1 + UNSKEW;
let x2 = x0 - i2 + 2.0 * UNSKEW;
let x3 = x0 - i3 + 3.0 * UNSKEW;
let x4 = x0 - 1.0 + 4.0 * UNSKEW;
let i = cell - 289.0 * floor(cell / 289.0);
let j0 = permute1(permute1(permute1(permute1(i.w) + i.z) + i.y) + i.x);
var j1 = permute4(i.w + vec4f(i1.w, i2.w, i3.w, 1.0));
j1 = permute4(j1 + i.z + vec4f(i1.z, i2.z, i3.z, 1.0));
j1 = permute4(j1 + i.y + vec4f(i1.y, i2.y, i3.y, 1.0));
j1 = permute4(j1 + i.x + vec4f(i1.x, i2.x, i3.x, 1.0));
let ip = vec3f(1.0 / 294.0, 1.0 / 49.0, 1.0 / 7.0);
let p0 = normalize(gradient4(j0, ip));
let p1 = normalize(gradient4(j1.x, ip));
let p2 = normalize(gradient4(j1.y, ip));
let p3 = normalize(gradient4(j1.z, ip));
let p4 = normalize(gradient4(j1.w, ip));
var m0 = max(0.6 - vec3f(dot(x0, x0), dot(x1, x1), dot(x2, x2)), vec3f(0.0));
var m1 = max(0.6 - vec2f(dot(x3, x3), dot(x4, x4)), vec2f(0.0));
m0 = m0 * m0;
m1 = m1 * m1;
return 49.0 * (dot(m0 * m0, vec3f(dot(p0, x0), dot(p1, x1), dot(p2, x2)))
+ dot(m1 * m1, vec2f(dot(p3, x3), dot(p4, x4))));
}
fn lightning(p: vec3f, scale: f32, speed: f32, width: f32, sharpness: f32) -> f32 {
let at = scale * 0.025 * vec4f(p, frameTime() * speed);
let noise = 0.45 * simplex4(at * 2.5) + 0.2025 * simplex4(at * 6.25)
+ 0.091125 * simplex4(at * 15.625) + 0.04100625 * simplex4(at * 39.0625);
return pow(clamp(1.0 - abs(noise) * width, 0.0, 1.0), sharpness);
}
const STUNNED_TINT = vec4f(0.49, 0.43, 0.94, 0.35);
fn paralysed(colour: vec3f, p: vec3f, paralysis: f32) -> vec3f {
let level = paralysis * paralysis;
let stunned = level >= 0.9999;
if (!effect(FX_UNIT_STATE_NOISE)) {
let pulse = 0.4 + 0.1 * sin(frameTime() * 0.3);
return mix(colour, STUNNED_TINT.rgb, select(0.25 * level, pulse, stunned));
}
if (!stunned) {
let bolt = lightning(p, 0.15, 0.14, 3.95, 12.8);
let bolts = mix(vec3f(0.1, 0.1, 0.5), vec3f(0.9), bolt);
return mix(colour, bolts, min(1.0, bolt * level * 1.4));
}
let bolt = lightning(p, 0.31, 0.95, 3.8, 4.8);
let over = max(STUNNED_TINT, vec4f(mix(vec3f(0.1, 0.1, 1.0), vec3f(1.0), bolt), bolt));
return mix(colour, over.rgb, over.a);
}
fn cloaked(colour: vec3f, team: vec3f, p: vec3f, nDotV: f32, cloak: f32) -> vec4f {
var lines = 0.0;
if (effect(FX_UNIT_STATE_NOISE)) {
let noise = simplex4(vec4f(p * 0.1, 0.0)) * 0.5 + 0.5;
let sweep = fract(frameTime() * 0.005 + vec2f(0.0, 0.5));
let near = clamp(1.0 - 20.0 * abs(noise - sweep), vec2f(0.0), vec2f(1.0));
lines = near.x + near.y;
}
let rim = (1.0 - nDotV) * (1.0 - nDotV);
return vec4f(mix(colour + 0.85 * lines * cloak, team * 3.0, rim * cloak), 1.0 - 0.49 * cloak);
}
`;

/** include/unit-variety.wgsl */
export const UNIT_VARIETY_WGSL = `const LOOK_WEAR = 65536u;
const LOOK_SHADE = 131072u;
const LOOK_DETAIL = 262144u;
const LOOK_DAMAGE = 524288u;
const LOOK_VARIETY = LOOK_WEAR | LOOK_SHADE | LOOK_DETAIL | LOOK_DAMAGE;
const TEAM_KEPT = 0.9;
const KEPT = 0.7;
const KEPT_BURNT = 0.45;
const SHADES = 0.5;
struct Spot {
at: vec3f,
normal: vec3f,
height: f32,
bright: f32,
recess: f32,
relief: f32,
unit: f32,
pixel: f32,
ground: vec3f,
tall: f32,
dice: vec4f,
plane: vec3f,
plate: Plate,
}
struct Paint {
base: vec3f,
material: vec3f,
normal: vec3f,
}
fn volumeNoise(p: vec3f) -> vec4f {
let i = floor(p);
let f = p - i;
return textureSampleLevel(noiseVolume, noiseSampler, (i + f * f * (3.0 - 2.0 * f) + 0.5) / f32(SCENE_NOISE_SIDE), 0.0);
}
fn resolvedNoise(p: vec3f, size: f32, pixel: f32) -> vec4f {
let shown = resolved(0.5 * size, pixel);
if (shown <= 0.0) { return vec4f(0.5); }
return mix(vec4f(0.5), volumeNoise(p / size), shown);
}
fn unitDice(unit: f32) -> vec4f {
return vec4f(spaceCell(vec3f(unit, 3.0, 7.0)), spaceCell(vec3f(unit, 19.0, 2.0)), spaceCell(vec3f(5.0, unit, 31.0)), spaceCell(vec3f(11.0, 23.0, unit)));
}
fn resolved(size: f32, pixel: f32) -> f32 {
return smoothstep(1.0, 2.0, size / max(pixel, 1e-4));
}
fn plane(p: vec3f, n: vec3f) -> vec3f {
let a = abs(n);
if (a.y >= a.x && a.y >= a.z) { return vec3f(p.xz, 1.0 + step(0.0, n.y)); }
if (a.x >= a.z) { return vec3f(p.zy, 3.0 + step(0.0, n.x)); }
return vec3f(p.xy, 5.0 + step(0.0, n.z));
}
const PLATE = vec2f(9.0, 6.0);
struct Plate { dice: f32, border: vec2f }
fn plateAt(p: vec3f, unit: f32) -> Plate {
let row = floor(p.y / PLATE.y + 0.37);
let shift = spaceCell(vec3f(row, p.z, 13.0));
let width = PLATE.x * (0.7 + 0.8 * shift);
let across = p.x / width + shift * 7.0;
let inside = vec2f(fract(across), fract(p.y / PLATE.y + 0.37));
let border = (0.5 - abs(inside - 0.5)) * vec2f(width, PLATE.y);
return Plate(spaceCell(vec3f(floor(across) + 0.5, row + 17.0 * p.z, unit)), border);
}
fn shaded(paint: Paint, spot: Spot, bare: f32) -> Paint {
var out = paint;
let dice = spot.dice;
let plate = spot.plate.dice * 2.0 - 1.0;
let odd = sign(plate) * smoothstep(0.35, 0.6, abs(plate)) * resolved(PLATE.y * 0.5, spot.pixel);
let warmth = mix(-0.03, 0.07, dice.y);
let tint = vec3f(1.0 + warmth, 1.0, 1.0 - 1.3 * warmth);
let luma = dot(paint.base, LUMA);
let light = smoothstep(0.25, 0.7, luma);
let darker = exp2(-light * (SHADES * dice.x + 0.25 * max(-odd, 0.0)));
let lighter = (1.0 - light) * (0.08 * dice.x + 0.03 * odd);
let own = max(paint.base * darker + lighter, vec3f(0.0)) * tint;
out.base = mix(paint.base, own, bare);
out.material.z = clamp(paint.material.z + (0.36 * (dice.z - 0.5) + 0.12 * odd) * bare, 0.0, 1.0);
return out;
}
const DUST = vec3f(0.34, 0.29, 0.23);
const BARE_METAL = vec3f(0.62, 0.60, 0.57);
fn weathered(paint: Paint, spot: Spot, bare: f32) -> Paint {
var out = paint;
let age = 0.1 + 1.1 * spot.dice.w * spot.dice.w;
let p = spot.at + spot.unit * 3.7;
let broad = volumeNoise(p * 0.12).x;
let middle = resolvedNoise(p, 2.2, spot.pixel).x;
let fine = resolvedNoise(p, 0.6, spot.pixel).x;
let patchy = 0.5 * broad + 0.32 * middle + 0.18 * fine;
let low = exp(-max(spot.height, 0.0) / 9.0);
let up = select(max(spot.normal.y, 0.0), 0.0, look(LOOK_DUST));
let seam = clamp(-spot.relief * 5.0, 0.0, 1.0);
let gathers = 0.5 * low + 0.2 * up + 0.5 * spot.recess + 0.3 * seam;
let dust = 0.5 * smoothstep(0.42, 0.85, gathers * (0.35 + 1.1 * age) + 1.6 * (patchy - 0.5) + 0.2 * age) * bare;
let soot = 0.75 * age * smoothstep(0.44, 0.62, 0.6 * volumeNoise(p * 0.17).y + 0.4 * middle) * bare;
out.base = mix(out.base, out.base * 0.35, soot);
let dirt = select(DUST, dustOf(spot.ground), look(LOOK_DUST));
out.base = mix(out.base, dirt * (0.75 + 0.5 * patchy), dust);
out.material = mix(out.material, vec3f(out.material.x, 0.05, 0.9), max(dust, 0.7 * soot));
let edge = smoothstep(0.02, 0.09, spot.relief) * smoothstep(0.38, 0.56, patchy);
let worn = max(edge, scratches(plane(p, spot.normal), spot.pixel)) * age * bare * (1.0 - dust);
out.base = mix(out.base, BARE_METAL, 0.7 * worn);
out.material = mix(out.material, vec3f(out.material.x, 0.85, 0.35), 0.7 * worn);
return out;
}
const UNKNOWN_HEIGHT = 30.0;
const DUSTY = vec2f(8.0, 36.0);
fn dusted(paint: Paint, spot: Spot, bare: f32) -> Paint {
var out = paint;
let p = spot.at + spot.unit * 2.9;
let patchy = 0.65 * volumeNoise(p * 0.21).z + 0.35 * resolvedNoise(p, 1.2, spot.pixel).z;
let share = max(spot.height, 0.0) / spot.tall;
let foot = 1.0 - clamp(max(spot.height, 0.0) / clamp(spot.tall / 3.0, DUSTY.x, DUSTY.y), 0.0, 1.0);
let film = 0.95 * foot * sqrt(foot) + 0.4 * spot.recess * (1.0 - smoothstep(0.45, 0.7, share));
let much = 0.7 + 0.6 * spot.dice.y;
let dust = clamp(film * much * (0.35 + 1.3 * patchy), 0.0, 0.8) * bare;
out.base = mix(out.base, dustOf(spot.ground) * (0.8 + 0.4 * patchy), dust);
out.material = mix(out.material, vec3f(out.material.x, 0.02, 0.95), dust);
return out;
}
const SCRATCH_CELL = 7.0;
fn scratches(p: vec3f, pixel: f32) -> f32 {
let shown = resolved(0.35, pixel);
if (shown <= 0.0) { return 0.0; }
let cell = floor(p.xy / SCRATCH_CELL);
let place = (fract(p.xy / SCRATCH_CELL) - 0.5) * SCRATCH_CELL;
let turn = spaceCell(vec3f(cell, p.z)) * 6.2832;
let along = vec2f(cos(turn), sin(turn));
let reach = 1.0 - smoothstep(1.5, 3.3, abs(dot(place, along)));
let off = abs(dot(place, vec2f(-along.y, along.x)) + 0.25 * sin(dot(place, along)));
let some = step(0.55, spaceCell(vec3f(cell + 0.5, p.z + 9.0)));
return shown * some * reach * (1.0 - smoothstep(0.06, 0.06 + max(pixel, 0.08), off));
}
fn detailed(paint: Paint, spot: Spot, bare: f32) -> Paint {
var out = paint;
let line = min(spot.plate.border.x, spot.plate.border.y);
let seam = (1.0 - smoothstep(0.08, 0.16 + spot.pixel, line)) * resolved(0.7, spot.pixel);
let hold = mix(0.35, 1.0, bare);
out.base *= 1.0 - hold * 0.5 * seam;
out.material.z = clamp(out.material.z + hold * 0.3 * seam, 0.0, 1.0);
let grainShown = resolved(0.35, spot.pixel);
if (grainShown > 0.0) { return grained(out, spot, hold * grainShown, grainShown); }
return out;
}
fn grained(paint: Paint, spot: Spot, much: f32, bumpy: f32) -> Paint {
var out = paint;
let p = spot.plane;
let grain = volumeNoise(vec3f(p.x * 0.8, p.y * 5.0, p.z * 9.0)).x + volumeNoise(vec3f(p.xy * 3.1, p.z * 5.0)).y - 1.0;
out.base *= 1.0 + 0.28 * much * grain;
out.material.z = clamp(out.material.z + 0.3 * much * grain, 0.0, 1.0);
out.normal = normalize(paint.normal + 0.22 * bumpy * (volumeNoise(spot.at * 2.3).xyz - 0.5));
return out;
}
fn scorched(paint: Paint, spot: Spot, wear: f32, bare: f32) -> Paint {
if (wear < 0.05) { return paint; }
var out = paint;
let p = spot.at + spot.unit * 5.3;
let ragged = 0.62 * volumeNoise(p * 0.2).x + 0.26 * volumeNoise(p * 0.7).y + 0.12 * volumeNoise(p * 2.1).z;
let depth = min(wear, 1.0) * 0.62 + 0.12 - ragged;
let burn = smoothstep(0.0, 0.05, depth) * mix(0.45, 1.0, bare);
let rim = smoothstep(-0.05, -0.01, depth) * (1.0 - smoothstep(0.0, 0.03, depth)) * bare;
out.base = mix(out.base, vec3f(0.018, 0.016, 0.015), 0.65 * burn);
out.base = mix(out.base, BARE_METAL, 0.55 * rim);
out.material = mix(out.material, vec3f(0.3 * out.material.x, 0.1, 0.95), burn);
return out;
}
fn noDarker(colour: vec3f, least: f32) -> vec3f {
return colour * max(1.0, least / max(dot(colour, LUMA), 1e-4));
}
fn varied(paint: Paint, spot: Spot, wear: f32, mask: f32) -> Paint {
var out = paint;
let bare = (1.0 - TEAM_KEPT * smoothstep(0.0, 0.5, mask)) * (1.0 - 0.9 * paint.material.x);
if (look(LOOK_SHADE)) { out = shaded(out, spot, bare); }
if (look(LOOK_DETAIL)) { out = detailed(out, spot, bare); }
if (look(LOOK_WEAR)) { out = weathered(out, spot, bare); }
if (look(LOOK_DUST)) { out = dusted(out, spot, bare); }
if (look(LOOK_DAMAGE)) { out = scorched(out, spot, wear, bare); }
out.base = noDarker(out.base, mix(KEPT, KEPT_BURNT, min(wear, 1.0)) * spot.bright);
return out;
}
`;

/** include/unit-wear.wgsl */
export const UNIT_WEAR_WGSL = `fn spaceCell(i: vec3f) -> f32 {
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
struct Worn { team: u32, wear: f32, pattern: f32, unit: f32 }
fn wornTeam(code: f32) -> Worn {
let bits = u32(code);
return Worn(bits % 256u, f32((bits / 256u) % 256u) / 127.0, f32((bits / 65536u) % 64u) * 17.0, f32(bits / 65536u));
}
const DENT = 2.5;
const DENT_SHARE = 0.12;
fn dented(at: vec3f, worn: Worn) -> vec3f {
if (worn.wear < 0.05 || dot(at, at) < 0.01) { return at; }
let bump = spaceNoise(at * 0.1 + worn.pattern) * 2.0 - 1.0;
let reach = min(DENT, DENT_SHARE * length(at));
return at + normalize(at) * bump * reach * min(worn.wear * 0.8, 1.0);
}
fn burnt(at: vec3f, worn: vec2f) -> f32 {
let resistance = 0.35 + 1.3 * spaceNoise(at * 0.1 + worn.y);
return 0.8 * smoothstep(0.0, resistance, worn.x);
}
fn teamThroughSoot(burn: f32) -> f32 {
return 1.0 - 0.5 * burn;
}
fn sooty(base: vec3f, burn: f32) -> vec3f {
let soot = 0.25 * dot(base, LUMA) + vec3f(0.024, 0.021, 0.018);
return mix(base, soot, burn);
}
fn burntSurface(other: vec3f, burn: f32) -> vec3f {
return mix(other, vec3f(0.0, 0.25, 0.83), burn) + vec3f(0.0, 0.0, 0.5 * burn);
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
if (!effect(FX_WATER_WAVES) && !look(LOOK_WATER)) { return vec3f(0.0, 1.0, 0.0); }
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
if (look(LOOK_WATER)) { return livelyWater(colour, below, v, n, fresnel, shallow); }
colour = mix(colour, WATER_SKY, fresnel);
below *= 1.0 - fresnel;
let mirrored = reflect(-frame.sun.xyz, n);
let highlight = angle * pow(max(dot(mirrored, v), 0.0), frame.waterMin.w) * shallow;
colour += frame.waterSpecular.rgb * highlight;
}
return vec4f(colour, 1.0 - below);
}
fn livelyWater(colour: vec3f, below: f32, v: vec3f, n: vec3f, fresnel: f32, shallow: f32) -> vec4f {
let sky = airColour();
let facing = dot(n.xz, normalize(frame.sun.xz + 1e-4));
let share = clamp(fresnel + shallow * (0.02 + 0.25 * max(facing, 0.0)), 0.0, 0.6);
let h = normalize(frame.sun.xyz + v);
let glitter = pow(max(dot(n, h), 0.0), 60.0) * shallow;
let lee = 1.0 - 0.6 * max(-facing, 0.0) * shallow;
let lit = mix(colour, sky, share) + frame.waterSpecular.rgb * glitter * 0.6;
return vec4f(lit, 1.0 - below * (1.0 - share) * lee);
}
fn tonedOver(c: vec4f) -> vec4f {
if (!look(LOOK_TONE)) { return c; }
let a = max(c.a, 1e-3);
return vec4f(toned(c.rgb / a) * a, c.a);
}
fn waterAt(world: vec2f, depth: f32, cover: f32, footprint: f32) -> vec4f {
return waterWith(world, waveNormal(world, footprint), depth, cover);
}
fn waterWith(world: vec2f, n: vec3f, depth: f32, cover: f32) -> vec4f {
let p = vec3f(world.x, 0.0, world.y);
let v = normalize(frame.eye.xyz - p);
let c = tonedOver(waterOver(v, n, shallowScale(depth, v))) * cover;
return vec4f(mix(c.rgb, hazeColour() * c.a, hazeAt(p)), c.a);
}
`;

/** jet.wgsl */
export const JET_WGSL = `${FRAME_WGSL}
${NOISE_WGSL}
struct Jet {
start: vec3f,
halfWidth: f32,
direction: vec3f,
length: f32,
colour: vec3f,
unused: f32,
}
@group(0) @binding(1) var<storage, read> jets: array<Jet>;
struct Out {
@builtin(position) position: vec4f,
@location(0) place: vec2f,
@location(1) @interpolate(flat) colour: vec3f,
@location(2) @interpolate(flat) flow: f32,
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let jet = jets[instance];
let across = select(-1.0, 1.0, index == 2u || index == 4u || index == 5u);
let along = select(0.0, 1.0, index == 1u || index == 2u || index == 4u);
let forward = normalize(jet.direction);
let side = cross(forward, frame.eye.xyz - jet.start);
let right = select(vec3f(1.0, 0.0, 0.0), normalize(side), dot(side, side) > 1e-6);
let at = jet.start + forward * along * jet.length + right * across * jet.halfWidth;
var out: Out;
out.position = frame.viewProjection * vec4f(at, 1.0);
out.place = vec2f(across, along);
out.colour = jet.colour;
out.flow = (frame.waterFresnel.z % 512.0) * 0.1;
return out;
}
fn flame(across: f32, along: f32) -> f32 {
let flare = max(1.0 - along * 5.0, 0.0);
let width = 0.68 * (1.0 - 0.8 * smoothstep(0.4, 1.0, along)) + 0.3 * flare * flare;
let body = 1.0 - smoothstep(0.4 * width, width, abs(across));
return 0.92 * pow(1.0 - along, 1.3) * body;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let across = in.place.x;
let along = in.place.y;
let at = vec2f(across * 0.5, in.flow - along);
let sway = 0.4 * (noise(at * 5.0) - 0.5);
let flicker = 0.04 + 0.07 * noise(at * 25.0);
let light = flame(across + sway, along * (1.0 - flicker));
if (frame.mode.x == 1u) {
if (light < 0.5) { discard; }
return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
}
return vec4f(light * in.colour + pow(light, 5.0), 0.0);
}
`;

/** light.wgsl */
export const LIGHT_WGSL = `${FRAME_WGSL}
${LIGHT_FALLOFF_WGSL}
struct Light {
start: vec3f,
radius: f32,
end: vec3f,
startStrength: f32,
colour: vec3f,
endStrength: f32,
}
@group(0) @binding(1) var<storage, read> lights: array<Light>;
struct Out {
@builtin(position) position: vec4f,
@location(0) ground: vec2f,
@location(1) @interpolate(flat) light: u32,
}
fn reachOf(light: Light) -> f32 { return light.radius * select(1.0, 1.6, look(LOOK_GLOW)); }
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let light = lights[instance];
let line = light.end.xz - light.start.xz;
let reach = length(line);
let along = select(vec2f(1.0, 0.0), line / max(reach, 1e-3), reach > 1e-3);
let side = vec2f(-along.y, along.x);
let corner = array(vec2f(0, -1), vec2f(1, -1), vec2f(0, 1), vec2f(0, 1), vec2f(1, -1), vec2f(1, 1))[index];
let ground = mix(light.start.xz - along * reachOf(light), light.end.xz + along * reachOf(light), corner.x) + side * corner.y * reachOf(light);
let across = (ground - frame.lights.xy) * frame.lights.zw;
return Out(vec4f(across.x, -across.y, 0.0, 1.0), ground, instance);
}
struct Sums {
@location(0) colour: vec4f,
@location(1) place: vec4f,
}
@fragment fn fs(in: Out) -> Sums {
let light = lights[in.light];
let line = light.end - light.start;
let t = clamp(dot(in.ground - light.start.xz, line.xz) / max(dot(line.xz, line.xz), 1e-3), 0.0, 1.0);
let nearest = light.start + line * t;
let towards = nearest.xz - in.ground;
let strength = mix(light.startStrength, light.endStrength, t) * lightFalloff(length(towards) / reachOf(light));
let colour = light.colour * strength;
let weight = dot(colour, LUMA);
return Sums(vec4f(colour, reachOf(light) * weight), vec4f(towards.x, nearest.y, towards.y, 1.0) * weight);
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
const CLOAKED = 3.0;
@group(0) @binding(1) var<storage, read> units: array<vec4f>;
@group(0) @binding(2) var<storage, read> teams: array<vec4f>;
@group(0) @binding(3) var<storage, read> pieces: array<vec4f>;
@group(1) @binding(0) var tex1: texture_2d<f32>;
@group(1) @binding(1) var tex2: texture_2d<f32>;
@group(1) @binding(2) var modelSampler: sampler;
@group(1) @binding(3) var normalTex: texture_2d<f32>;
@group(1) @binding(4) var<uniform> surface: vec4f;
@group(0) @binding(4) var shadowMap: texture_depth_2d;
@group(0) @binding(5) var shadowSampler: sampler_comparison;
@group(0) @binding(6) var lightColours: texture_2d<f32>;
@group(0) @binding(7) var lightPlaces: texture_2d<f32>;
@group(0) @binding(8) var lightSampler: sampler;
@group(0) @binding(9) var groundShade: texture_2d<f32>;
@group(0) @binding(10) var groundPicture: texture_2d<f32>;
@group(0) @binding(11) var noiseVolume: texture_3d<f32>;
@group(0) @binding(12) var noiseSampler: sampler;
@group(0) @binding(13) var shadowRange: texture_2d<f32>;
${LIGHT_FALLOFF_WGSL}
${LIGHTS_AT_WGSL}
${SUNLIGHT_WGSL}
${UNIT_STATES_WGSL}
${UNIT_WEAR_WGSL}
${UNIT_GROUND_WGSL}
${UNIT_VARIETY_WGSL}
${BUILD_GRID_WGSL}
fn mappedNormal(n: vec3f, dp: mat2x3f, duv: mat2x2f, texel: vec3f) -> vec3f {
let dp2perp = cross(dp[1], n);
let dp1perp = cross(n, dp[0]);
let t = dp2perp * duv[0].x + dp1perp * duv[1].x;
let b = dp2perp * duv[0].y + dp1perp * duv[1].y;
let scale = inverseSqrt(max(max(dot(t, t), dot(b, b)), 1e-20));
let local = texel * 2.0 - 1.0;
return normalize(t * scale * local.x + b * scale * local.y + n * local.z);
}
fn shadingNormal(facing: vec3f, in: Out) -> vec3f {
if (!effect(FX_NORMAL_MAPS)) { return facing; }
let dp = mat2x3f(dpdx(in.world), dpdy(in.world));
let duv = mat2x2f(dpdx(in.uv), dpdy(in.uv));
return mappedNormal(facing, dp, duv, textureSample(normalTex, modelSampler, in.uv).xyz);
}
const MIN_ROUGHNESS = 0.04;
const ENV_AMBIENT = 0.23;
const BRIGHTNESS = 1.5;
const FEATURE_BRIGHTNESS = 1.3;
const LIGHTS_ON_MODELS = 1.6;
const ENV_ZENITH = vec3f(0.70, 0.66, 0.58);
const ENV_HORIZON = vec3f(0.62, 0.58, 0.50);
const ENV_GROUND = vec3f(0.30, 0.27, 0.22);
const BRIGHT_ZENITH = vec3f(1.10, 1.14, 1.22);
const BRIGHT_HORIZON = vec3f(0.74, 0.72, 0.68);
const BRIGHT_GROUND = vec3f(0.16, 0.14, 0.12);
fn brightEnvironment(r: vec3f, roughness: f32) -> vec3f {
let sky = mix(BRIGHT_HORIZON, BRIGHT_ZENITH, smoothstep(0.0, 0.7, r.y));
let sharp = select(mix(BRIGHT_HORIZON, BRIGHT_GROUND, smoothstep(0.0, 0.3, -r.y)), sky, r.y >= 0.0);
return mix(sharp, (BRIGHT_ZENITH + BRIGHT_HORIZON + BRIGHT_GROUND) / 3.0, roughness);
}
const RIM = 0.35;
const TEAM_GLOW = 0.14;
fn standingOut(colour: vec3f, team: vec3f, mask: f32, n: vec3f, v: vec3f) -> vec3f {
if (FEATURES || !look(LOOK_UNITS)) { return colour; }
let up = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
let shaped = colour * mix(0.62, 1.22, up * up) + team * mask * mask * TEAM_GLOW;
let rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0) * up * RIM * vec3f(0.80, 0.95, 1.15);
return shoulder(shaped + rim);
}
fn hazedModel(colour: vec3f, p: vec3f) -> vec3f {
return mix(mix(colour, toned(colour), 0.5), HAZE_COLOUR, hazeAt(p));
}
fn shoulder(c: vec3f) -> vec3f {
let peak = max(c.r, max(c.g, c.b));
if (peak <= 0.7) { return c; }
let over = peak - 0.7;
return c * (0.7 + 0.3 * over / (over + 0.3)) / peak;
}
fn unitTint(tint: vec3f) -> vec3f {
return select(mix(vec3f(1.0), tint, 0.5), tint, FEATURES);
}
fn environment(r: vec3f, roughness: f32) -> vec3f {
if (!FEATURES && look(LOOK_UNITS)) { return brightEnvironment(r, roughness); }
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
let shadow = sunlight * smoothstep(0.0, 0.35, nDotLu);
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
let sun = select(specularSun, diffuseSun, dot(diffuseSun, LUMA) >= dot(specularSun, LUMA)) * groundedTint(unitTint(sunTint(sunlight)), sunTint(sunlight), near);
let highlight = fresnel * visibility * distribution * sun * nDotL * shadow * compensation;
let direct = sun * ((1.0 - fresnel) * (1.0 - metal) * albedo) * nDotL * shadow + highlight;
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
@location(6) @interpolate(flat) drawHeight: f32,
@location(7) model: vec3f,
@location(8) @interpolate(flat) built: f32,
@location(9) rest: vec3f,
@location(10) @interpolate(flat) worn: vec2f,
@location(11) @interpolate(flat) unit: f32,
@location(12) restNormal: vec3f,
@location(13) @interpolate(flat) turn: vec4f,
}
const NANO_LINE = 100.0;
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
struct Posed {
world: vec3f,
model: vec3f,
turn: vec4f,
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
fn turnedBy(then: vec4f, first: vec4f) -> vec4f {
return vec4f(then.w * first.xyz + first.w * then.xyz + cross(then.xyz, first.xyz), then.w * first.w - dot(then.xyz, first.xyz));
}
fn spotOf(in: Out, luma: f32, ground: vec3f) -> Spot {
let around = dot(textureSampleBias(tex1, modelSampler, in.uv, 3.0).rgb, LUMA);
let normal = normalize(select(vec3f(0.0, 1.0, 0.0), in.restNormal, dot(in.restNormal, in.restNormal) > 0.0));
let pixel = length(fwidth(in.rest)) * 0.6;
let tall = select(UNKNOWN_HEIGHT, -in.drawHeight, in.drawHeight < 0.0);
let at = plane(in.rest, normal);
return Spot(in.rest, normal, in.model.y, luma, 1.0 - in.ao, luma - around, in.unit, pixel, ground, tall, unitDice(in.unit), at, plateAt(at, in.unit));
}
const HIDDEN = vec4f(0.0, 0.0, -1.0, 1.0);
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
fn modelScale(id: f32) -> f32 {
if (!FEATURES || surface.w < 0.5) { return 1.0; }
return fract(id * 0.01) * 0.2 + 0.9;
}
fn treeLuma(c: vec3f, id: f32) -> vec3f {
let saturation = clamp(dot(abs(c - c.gbr), vec3f(1.0)), 0.0, 1.0);
return fract(id * vec3f(0.01, 0.013, 0.017) - 0.5) * saturation + 1.0;
}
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
let shown = select((threshold < in.fade), (threshold >= in.fade - 1.0), (in.fade > 1.0));
if (!shown || other.a < 0.5) { discard; }
return surfaceColour(in, colour, other);
}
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
let burn = burnt(in.rest, in.worn) * (1.0 - 0.9 * other.r);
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
if (in.built >= 0.0) {
base = paint.base;
material = paint.material;
n = normalize(n + rotateBy(in.turn, paint.normal - spot.normal));
}
}
let albedo = mix(base, teams[in.team].rgb, mask);
let perPixel = fwidth(in.world);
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
`;

/** orb.wgsl */
export const ORB_WGSL = `${FRAME_WGSL}
struct Orb {
centre: vec3f,
radius: f32,
rim: vec3f,
damage: f32,
heart: vec3f,
phase: f32,
}
@group(0) @binding(1) var<storage, read> orbs: array<Orb>;
struct Out {
@builtin(position) position: vec4f,
@location(0) out: vec3f,
@location(1) toEye: vec3f,
@location(2) @interpolate(flat) rim: vec3f,
@location(3) @interpolate(flat) heart: vec3f,
@location(4) @interpolate(flat) state: vec3f,
}
const PI = 3.14159265;
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let orb = orbs[instance];
let c = index % 6u;
let cell = index / 6u;
let side = f32(cell % u32(SCENE_ORB_SIDES)) + select(0.0, 1.0, c == 2u || c == 4u || c == 5u);
let ring = f32(cell / u32(SCENE_ORB_SIDES)) + select(0.0, 1.0, c == 1u || c == 2u || c == 4u);
let seconds = (frame.waterFresnel.z / 30.0) % 1024.0;
let radius = orb.radius * 0.99 + sin(seconds) - 1.0;
let eye = frame.eye.xyz - orb.centre;
let away = max(length(eye), radius);
let ahead = eye / away;
let right = normalize(cross(vec3f(0.0, 1.0, 1e-3), ahead));
let up = cross(ahead, right);
let turn = side / SCENE_ORB_SIDES * 2.0 * PI;
let tilt = ring / SCENE_ORB_RINGS * acos(radius / away);
var out: Out;
out.out = ahead * cos(tilt) + (right * cos(turn) + up * sin(turn)) * sin(tilt);
let world = orb.centre + out.out * radius;
out.position = frame.viewProjection * vec4f(world, 1.0);
out.toEye = frame.eye.xyz - world;
out.rim = orb.rim;
out.heart = orb.heart;
out.state = vec3f(orb.damage, seconds + orb.phase * 120.0, orb.phase * 5.2);
return out;
}
fn cell(p: vec2f, seed: f32) -> f32 {
var q = fract(vec3f(p, seed) * 44.38975);
q += dot(q, q.yzx + 19.19);
return fract((q.x + q.y) * q.z);
}
fn noise(p: vec2f, seed: f32) -> f32 {
let i = floor(p);
let f = fract(p);
let u = f * f * (3.0 - 2.0 * f);
let low = mix(cell(i, seed), cell(i + vec2f(1.0, 0.0), seed), u.x);
let high = mix(cell(i + vec2f(0.0, 1.0), seed), cell(i + vec2f(1.0, 1.0), seed), u.x);
return mix(low, high, u.y);
}
fn cloud(p: vec2f, seed: f32) -> f32 {
let coarse = 0.64 * noise(p, seed) + 0.512 * noise(p * 1.8, seed);
if (!effect(FX_UNIT_STATE_NOISE)) { return coarse + 0.3686; }
return coarse + 0.4096 * noise(p * 3.24, seed) + 0.32768 * noise(p * 5.832, seed);
}
fn arcs(around: f32, height: f32, state: vec3f) -> f32 {
let time = state.y;
let seed = state.z;
let half = 1.0 - abs(fract(around) * 2.0 - 1.0);
let bend = vec2f(half, height) * 3.0 + vec2f(time * 0.3, time * 0.17);
let at = vec2f(half + cloud(bend, seed) * 0.04, height + cloud(bend + vec2f(7.3, 3.1), seed) * 0.03) * 2.0 - 1.0;
let strength = 0.06 + 0.18 * state.x;
let count = select(2, 4, effect(FX_UNIT_STATE_NOISE));
var light = 0.1;
for (var k = -count; k <= count; k++) {
let x = at.x - 0.16 * f32(k);
let y = at.y + 2.0 * f32(k);
light += abs(strength / (x + 3.0 * cloud(vec2f(x + time, y + 0.3 * time), seed) - 1.9));
}
return light;
}
fn globe(n: vec3f) -> vec2f {
return vec2f(atan2(n.z, n.x) / (2.0 * PI) + 0.5, 1.0 - acos(clamp(n.y, -1.0, 1.0)) / PI);
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0); }
let n = normalize(in.out);
let time = in.state.y;
let facing = clamp(dot(n, normalize(in.toEye)), 0.0, 1.0);
let base = mix(in.rim, in.heart, facing);
let spin = vec2f(cos(time * 0.5), sin(time * 0.5));
let turned = vec3f(n.x * spin.x + n.z * spin.y, n.y, n.z * spin.x - n.x * spin.y);
let pole = smoothstep(0.45, 0.85, abs(n.y));
var light = 0.0;
if (pole < 1.0) { let at = globe(turned); light += arcs(at.x, at.y, in.state) * (1.0 - pole); }
if (pole > 0.0) { let at = globe(vec3f(turned.x, -turned.z, turned.y)); light += arcs(at.x, at.y, in.state) * pole; }
let peak = clamp(light, 0.0, 3.0) / 3.0;
var colour = base * light * mix(vec3f(1.0), mix(base, vec3f(1.0), 0.35) / (base + 0.001), peak);
colour += base * (pow(1.0 - facing, 2.5) * 0.8 + facing * facing * 0.6);
colour *= 1.2 * (1.0 + 0.08 * sin(time * 2.3) + 0.05 * sin(time * 5.7));
let alpha = min(length(colour), 1.0);
return vec4f(min(colour, vec3f(1.0)) * alpha, alpha);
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
fn tailFrames(kind: u32, speed: f32) -> f32 {
return select(3.0, 1.4 + max(speed - 50.0, 0.0) * 0.035, kind == LASER);
}
const MOST_TAIL = 10.0;
fn shotWidth(weapon: u32, kind: u32) -> f32 {
let size = weaponSize(weapon);
if (kind == LASER && size.y > 0.0) { return 3.2 * size.y; }
return clamp(size.x, 1.5, 6.0) * 2.0;
}
const HIT_FRAMES = 2.0;
const STREAK_WIDER = 3.4;
const STREAK_FRAMES = 6.0;
fn comet(p: Projectile, weapon: u32, kind: u32, head: vec3f, streak: bool, corner: u32, out: ptr<function, Out>) {
let k = frame.shots.x - p.frame;
let motion = p.velocity + (k + 0.5) * p.acceleration;
let speed = length(motion);
if (kind == LASER && speed < 1e-3 && k > HIT_FRAMES) { return; }
let width = visibleWidth(shotWidth(weapon, kind), head, 7.0);
let most = select(select(MOST_TAIL, 1e4, kind == LASER), 2.0 * MOST_TAIL, streak) * width / max(speed, 1e-3);
let longest = select(tailFrames(kind, speed), STREAK_FRAMES, streak);
let frames = min(min(longest, frame.shots.x - p.born), most);
cometCorner(head - motion * frames, head, width * select(1.0, STREAK_WIDER, streak), corner, out);
(*out).round = select(COMET, STREAK, streak);
(*out).colour = vec4f(weaponColour(weapon, kind), (*out).colour.a);
}
const LEAST_SHELL_PIXELS = 8.5;
fn shell(slot: u32, p: Projectile, weapon: u32, k: f32, head: vec3f, corner: u32, out: ptr<function, Out>) {
let flame = weaponFlame(weapon);
let motion = p.velocity + (k + 0.5) * p.acceleration;
let speed = length(motion);
let forward = select(vec3f(0.0, 1.0, 0.0), motion / max(speed, 1e-3), speed > 1e-3);
let half = 0.5 * visibleWidth(2.0 * flame.y, head, LEAST_SHELL_PIXELS);
let longer = mix(2.2, 6.5, min(speed / 25.0, 1.0));
let trail = min(flame.x, frame.shots.x - p.born) * speed;
shellCorner(head, forward, half, longer, trail, corner, out);
(*out).round = SHELL;
(*out).colour = vec4f(weaponColour(weapon, CANNON), fract(f32(slot) * 0.618));
(*out).place = vec3f((*out).place.x, flame.z / flame.y, shellGrain(half, head));
}
fn shellGlow(weapon: u32, head: vec3f, corner: u32, out: ptr<function, Out>) {
let size = weaponFlame(weapon).y;
discCorner(head, 5.5 * size, corner, out);
let strength = 0.08 * min(size / 5.0, 1.0) * select(1.0, 3.0, look(LOOK_SHOTS));
(*out).round = SHELL_GLOW;
(*out).colour = vec4f(weaponColour(weapon, CANNON) * strength, 1.0);
}
fn isRocket(kind: u32) -> bool {
return kind == 5u || kind == 6u;
}
const FLAMES = 8u;
const CANNON = 1u;
const LASER = 3u;
const DEBRIS = 12u;
const TORPEDO = 7u;
const BLAZE_WIDTH = 0.17;
const LOW_BLAZE_WIDTH = 0.145;
const BLAZE_RISE = 0.09;
const BLAZE_HALF_STEP = 0.8;
fn blaze(slot: u32, p: Projectile, range: f32, index: u32, out: ptr<function, Out>) {
let second = f32(index / 6u);
let k = frame.shots.x - p.frame - second * BLAZE_HALF_STEP;
let age = frame.shots.x - p.born - second * BLAZE_HALF_STEP;
let speed = length(p.velocity);
let t = age * speed / max(range, 1.0);
let fine = effect(FX_FINE_FIRE);
let width = range * mix(0.025, select(LOW_BLAZE_WIDTH, BLAZE_WIDTH, fine), sqrt(max(t, 0.0)));
let left = 1.0 - second * smoothstep(1.3, 2.1, width / max(2.0 * speed, 1e-3));
if (age < 0.0 || t >= select(LOW_BLAZE_END, 1.0, fine) || left < 0.4) { return; }
let seed = fract(f32(slot) * 0.618 + 0.37 * second);
let at = predicted(p, k) + vec3f(0.0, BLAZE_RISE * (0.4 + 1.2 * seed) * range * t * t, 0.0);
let forward = normalize(p.velocity + vec3f(0.0, 1e-4, 0.0));
let way = mix(forward, vec3f(0.0, 1.0, 0.0), select(0.45, 0.7, fine) * smoothstep(0.15, 0.7, t));
let size = visibleWidth(width * (0.75 + 0.5 * fract(seed * 7.0)), at, 3.0);
tongueCorner(at, way, size * left, mix(2.6, 1.3, smoothstep(0.0, 0.4, t)), index % 6u, out);
(*out).round = BLAZE;
(*out).colour = vec4f(t, seed, 0.0, 1.0);
}
fn torpedoWake(slot: u32, p: Projectile, half: f32, k: f32, head: vec3f, corner: u32, out: ptr<function, Out>) {
let since = min(fract(frame.shots.x), frame.shots.x - p.born);
if (since <= 0.0 || half <= 0.0 || head.y > 0.0) { return; }
wakeCorner(predicted(p, k - since), head, vec2f(since, 0.0), half, f32(slot % 64u), corner, out);
}
fn flicker(slot: u32) -> f32 {
return 1.0 + 0.3 * hashOf(f32(slot % 512u) + 0.37 * floor(frame.shots.x % 1024.0));
}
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
if (kind == 0u || kind == DEBRIS || now < p.born) { return out; }
let head = predicted(p, k);
if (!inSight(head)) { return out; }
let corner = index % 6u;
if (isRocket(kind)) {
let flame = weaponFlame(weapon);
let motion = p.velocity + (k + 0.5) * p.acceleration;
let along = select(vec3f(0.0, 1.0, 0.0), normalize(motion), dot(motion, motion) > 1e-8);
let root = head - along * flame.w;
if (index >= 6u) {
if (flame.z <= 0.0) { return out; }
discCorner(root - along * flame.x * 0.4, flame.z * 2.2, corner, &out);
out.round = GLOW;
out.colour = vec4f(weaponFlameColour(weapon, 2u), 1.0);
return out;
}
let width = visibleWidth(flame.y * 2.0, head, 2.0);
segmentCorner(root - along * flame.x * flicker(slot), root, width, corner, &out);
out.round = FLAME;
out.colour = vec4f(weaponFlameColour(weapon, 0u), 1.0);
out.place = weaponFlameColour(weapon, 1u);
return out;
}
if (kind == FLAMES) {
blaze(slot, p, weaponFlame(weapon).x, index, &out);
return out;
}
if (kind == TORPEDO) {
if (index < 6u) { torpedoWake(slot, p, weaponFlame(weapon).y, k, head, corner, &out); }
return out;
}
if (kind == CANNON && weaponHarmless(weapon)) { return out; }
if (kind == CANNON && weaponFlame(weapon).y > 0.0) {
if (index < 6u) { shell(slot, p, weapon, k, head, corner, &out); } else { shellGlow(weapon, head, corner, &out); }
return out;
}
let streak = index >= 6u;
if (!streak || look(LOOK_SHOTS)) { comet(p, weapon, kind, head, streak, corner, &out); }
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

/** shadow-range.wgsl */
export const SHADOW_RANGE_WGSL = `@group(0) @binding(0) var shadowMap: texture_depth_2d;
@group(0) @binding(1) var nearest: sampler;
@group(0) @binding(2) var tiles: texture_2d<f32>;
const TILE = i32(SCENE_SHADOW_TILE);
const AROUND = i32(SCENE_SHADOW_TILES_AROUND);
@vertex fn vs(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
return vec4f(f32(index & 1u) * 4.0 - 1.0, f32(index >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}
@fragment fn fsTile(@builtin(position) at: vec4f) -> @location(0) vec2f {
let size = vec2f(textureDimensions(shadowMap));
let first = floor(at.xy) * f32(TILE) + 1.0;
var range = vec2f(1.0, 0.0);
for (var y = 0; y < TILE; y += 2) {
for (var x = 0; x < TILE; x += 2) {
let four = textureGather(shadowMap, nearest, (first + vec2f(f32(x), f32(y))) / size);
let low = min(four.xy, four.zw);
let high = max(four.xy, four.zw);
range = vec2f(min(range.x, min(low.x, low.y)), max(range.y, max(high.x, high.y)));
}
}
return range;
}
@fragment fn fsAround(@builtin(position) at: vec4f) -> @location(0) vec2f {
let last = vec2i(textureDimensions(tiles)) - 1;
var range = vec2f(1.0, 0.0);
for (var y = -AROUND; y <= AROUND; y++) {
for (var x = -AROUND; x <= AROUND; x++) {
let tile = textureLoad(tiles, clamp(vec2i(at.xy) + vec2i(x, y), vec2i(0), last), 0).xy;
range = vec2f(min(range.x, tile.x), max(range.y, tile.y));
}
}
return range;
}
`;

/** shadow-shape.wgsl */
export const SHADOW_SHAPE_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${GROUND_AT_WGSL}
struct Shape {
place: vec4f,
sides: vec4f,
}
@group(0) @binding(2) var<storage, read> shapes: array<Shape>;
const DARKNESS = 0.5;
const FILLED = 0.8;
const SOFT = 4.0;
const LIFT = 1.0;
struct Out {
@builtin(position) position: vec4f,
@location(0) local: vec2f,
@location(1) @interpolate(flat) sweep: vec2f,
@location(2) @interpolate(flat) half: vec2f,
@location(3) @interpolate(flat) ground: f32,
}
const HALO = 0.8;
const HALO_DARKNESS = 1.35;
fn leaning(height: f32) -> f32 {
return select(0.45 * height, 0.0, frame.shadowLook.x == 1.0);
}
fn halo(p: vec2f, half: vec2f) -> f32 {
let near = 1.0 - clamp((length(p / half) - 0.7) / HALO, 0.0, 1.0);
return near * near * (3.0 - 2.0 * near);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let shape = shapes[instance];
let place = shape.place;
let half = shape.sides.zw * FILLED;
let fall = -frame.sun.xz / max(frame.sun.y, f32(SCENE_LOWEST_SUN));
let above = max(place.y - groundAt(place.x, place.z), 0.0);
let sweep = select(1.0, 0.0, look(LOOK_SHADOWS)) * fall * place.w * FILLED / 2.0;
let middle = place.xz + fall * select(above, leaning(place.w), look(LOOK_SHADOWS)) + sweep;
let along = select(vec2f(1.0, 0.0), normalize(sweep), dot(sweep, sweep) > 0.0);
let reach = length(half) * select(1.0, 1.0 + HALO, look(LOOK_SHADOWS)) + SOFT;
let corner = gridCorner(index) * vec2f(reach + length(sweep), reach);
let offset = along * corner.x + vec2f(-along.y, along.x) * corner.y;
let p = middle + offset;
var out: Out;
out.position = frame.viewProjection * vec4f(p.x, groundAt(p.x, p.y) + select(LIFT, LIFT + 0.08 * reach, look(LOOK_SHADOWS)), p.y, 1.0);
out.local = alongSides(offset, shape.sides.xy);
out.sweep = alongSides(sweep, shape.sides.xy);
out.half = half;
out.ground = HALO_DARKNESS * (1.0 - smoothstep(5.0, 30.0, above));
return out;
}
fn gridCorner(index: u32) -> vec2f {
let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
let n = u32(SCENE_SHADOW_SHAPE_CELLS);
let cell = index / 6u;
let at = vec2u(cell % n, cell / n) + corners[index % 6u];
return vec2f(at) / f32(n) * 2.0 - 1.0;
}
fn alongSides(v: vec2f, x: vec2f) -> vec2f {
return vec2f(dot(v, x), dot(v, vec2f(-x.y, x.x)));
}
fn outside(p: vec2f, half: vec2f, sweep: vec2f) -> f32 {
let sides = abs(p) - half - abs(sweep);
let across = vec2f(-sweep.y, sweep.x) / max(length(sweep), 1e-3);
return max(max(sides.x, sides.y), abs(dot(p, across)) - dot(half, abs(across)));
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
var shade = 1.0 - smoothstep(-SOFT, SOFT, outside(in.local, in.half, in.sweep));
if (look(LOOK_SHADOWS)) { shade = in.ground * halo(in.local, in.half); }
if (frame.mode.x == 1u || shade <= 0.0) { discard; }
return vec4f(0.0, 0.0, 0.0, DARKNESS * shade);
}
`;

/** shards.wgsl */
export const SHARDS_WGSL = `${FRAME_WGSL}
struct Shard {
place: vec3f,
size: f32,
turn: f32,
seed: f32,
heat: f32,
unused: f32,
}
@group(0) @binding(1) var<storage, read> shards: array<Shard>;
struct Out {
@builtin(position) position: vec4f,
@location(0) world: vec3f,
@location(1) @interpolate(flat) colour: vec3f,
}
const FLAT = 0.45;
const HOT = vec3f(1.7, 0.62, 0.1);
fn some(seed: f32, k: f32) -> f32 {
return fract(seed * (91.7 + k * 37.3) + k * 0.371);
}
fn corner(seed: f32, c: u32) -> vec3f {
let corners = array(vec3f(1.0, 1.0, 1.0), vec3f(1.0, -1.0, -1.0), vec3f(-1.0, 1.0, -1.0), vec3f(-1.0, -1.0, 1.0));
let k = f32(c) * 3.0;
let uneven = vec3f(some(seed, k), some(seed, k + 1.0), some(seed, k + 2.0)) * 0.8 + 0.3;
return corners[c] * uneven * vec3f(1.0, FLAT, 0.7);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let s = shards[instance];
let face = index / 3u;
let a = corner(s.seed, (face + 1u) % 4u);
let b = corner(s.seed, (face + 2u) % 4u);
let c = corner(s.seed, (face + 3u) % 4u);
let axis = normalize(vec3f(some(s.seed, 13.0), some(s.seed, 14.0), some(s.seed, 15.0)) - 0.5 + vec3f(0.0, 0.01, 0.0));
let half = s.turn * 0.5 + s.seed * 3.0;
let q = vec4f(axis * sin(half), cos(half));
let across = cross(b - a, c - a);
let n = rotateBy(q, normalize(across * sign(dot(across, a))));
let at = array(a, b, c)[index % 3u];
var out: Out;
out.world = s.place + rotateBy(q, at) * s.size;
out.position = frame.viewProjection * vec4f(out.world, 1.0);
let steel = vec3f(0.32, 0.33, 0.35) * (0.6 + 0.8 * some(s.seed, 16.0));
let v = normalize(frame.eye.xyz - s.place);
let glint = pow(max(dot(n, normalize(v + frame.sun.xyz)), 0.0), 12.0);
let light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(dot(n, frame.sun.xyz), 0.0);
let cold = steel * light + frame.modelDiffuse.rgb * glint * 0.3;
out.colour = cold * (1.0 - s.heat) + HOT * s.heat * s.heat * (0.35 + 0.65 * abs(dot(n, v)));
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { return classColour(CLASS_EFFECT, 0u); }
return vec4f(hazed(in.colour, in.world), 1.0);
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

/** snow.wgsl */
export const SNOW_WGSL = `${FRAME_WGSL}
struct Layer {
side: f32,
sunk: f32,
drift: vec2f,
number: vec4f,
}
@group(0) @binding(1) var<storage, read> layers: array<Layer>;
struct Out {
@builtin(position) position: vec4f,
@location(0) local: vec2f,
@location(1) @interpolate(flat) light: f32,
}
const FLAKE = 3.8;
const LEAST = 2.0;
const COLOUR = vec3f(0.8, 0.8, 0.9);
const OPACITY = 0.66;
fn strewn(flake: vec2f, k: f32) -> f32 {
return fract(sin(dot(flake, vec2f(12.9898, 78.233)) + k * 37.719) * 43758.5453);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let layer = layers[instance];
let corner = index % 6u;
let flake = vec2f(f32(index / 6u), layer.number.x);
let strewnAt = vec3f(strewn(flake, 0.0), strewn(flake, 1.0), strewn(flake, 2.0)) * layer.side;
let moved = strewnAt + vec3f(layer.drift.x, -layer.sunk, layer.drift.y) - frame.eye.xyz;
let fromEye = moved - floor(moved / layer.side) * layer.side - 0.5 * layer.side;
let toEye = -normalize(fromEye);
let right = normalize(cross(vec3f(0.0, 1.0, 0.0), toEye) + vec3f(1e-5, 0.0, 0.0));
let up = cross(toEye, right);
let local = vec2f(
select(-1.0, 1.0, corner == 2u || corner == 4u || corner == 5u),
select(-1.0, 1.0, corner == 1u || corner == 2u || corner == 4u),
);
let drawn = max(FLAKE, LEAST * length(fromEye) / frame.viewport.w);
let thinned = FLAKE / drawn;
var out: Out;
let at = frame.eye.xyz + fromEye + (right * local.x + up * local.y) * drawn;
out.position = frame.viewProjection * vec4f(at, 1.0);
out.local = local;
out.light = OPACITY * cos(1.5 * strewn(flake, 3.0)) * thinned * thinned;
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { discard; }
let soft = 1.0 - smoothstep(0.2, 0.7, length(in.local));
return vec4f(COLOUR * in.light * soft, 0.0);
}
`;

/** sparks.wgsl */
export const SPARKS_WGSL = `${FRAME_WGSL}
struct Burst {
place: vec3f,
reach: f32,
age: f32,
seed: f32,
lightning: f32,
strength: f32,
}
@group(0) @binding(1) var<storage, read> bursts: array<Burst>;
struct Out {
@builtin(position) position: vec4f,
@location(0) across: f32,
@location(1) @interpolate(flat) light: vec2f,
}
const EDGE = 7.0;
const TAIL = 0.45;
const FALL = 0.35;
const JAGGED = 0.13;
fn random(n: u32) -> f32 {
var x = n;
x = (x ^ (x >> 16u)) * 0x7feb352du;
x = (x ^ (x >> 15u)) * 0x846ca68bu;
return f32((x ^ (x >> 16u)) >> 8u) / 16777216.0;
}
fn random3(n: u32) -> vec3f {
return vec3f(random(n), random(n + 1u), random(n + 2u)) * 2.0 - 1.0;
}
fn joint(b: Burst, way: vec3f, t: f32, n: u32) -> vec3f {
if (b.lightning > 0.5) {
return way * t + random3(n) * b.reach * JAGGED * min(t * 2.0, 1.0);
}
let head = 1.0 - (1.0 - b.age) * (1.0 - b.age);
let at = mix(max(head - TAIL, 0.0), head, t);
return way * at - vec3f(0.0, b.reach * FALL * at * at, 0.0);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let b = bursts[instance];
let c = index % 6u;
let piece = (index / 6u) % u32(SCENE_SPARK_PIECES);
let streak = index / 6u / u32(SCENE_SPARK_PIECES);
let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
let far = select(0.0, 1.0, c == 1u || c == 2u || c == 4u);
let n = u32(b.seed * 65536.0) * 256u + streak * 32u;
let eye = frame.eye.xyz - b.place;
let away = length(eye);
let out3 = normalize(random3(n) + vec3f(0.0, 0.6, 0.0) + eye / away * 0.5);
let way = out3 * b.reach * (0.5 + 0.5 * random(n + 3u));
let pieces = f32(SCENE_SPARK_PIECES);
let start = joint(b, way, f32(piece) / pieces, n + 4u + piece * 3u);
let end = joint(b, way, f32(piece + 1u) / pieces, n + 7u + piece * 3u);
let t = (f32(piece) + far) / pieces;
let width = mix(min(b.reach * 0.035, 0.9) * t, b.reach * 0.024 * (1.0 - 0.7 * t), b.lightning) * 0.5;
let least = 0.6 * away / frame.viewport.w;
let drawn = max(width, least);
let right = normalize(cross(end - start, eye) + vec3f(1e-4, 0.0, 0.0));
let world = b.place + mix(start, end, far) + right * side * drawn * EDGE;
let flicker = mix(1.0, step(0.25, random(n + 28u + u32(b.age * 4.0))), b.lightning);
var out: Out;
out.position = frame.viewProjection * vec4f(world, 1.0);
out.across = side;
out.light = vec2f(b.strength * (1.0 - b.age * b.age) * flicker * width / drawn, b.lightning);
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
let x = abs(in.across);
let core = 1.0 - smoothstep(0.07, 0.2, x);
let glow = (1.0 - x) * (1.0 - x) * 0.7;
if (frame.mode.x == 1u) {
if (core * in.light.x < 0.5) { discard; }
return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
}
let colour = mix(vec3f(1.0, 0.55, 0.2), vec3f(0.4, 0.6, 1.0), in.light.y);
let heart = mix(vec3f(1.0, 0.85, 0.6), vec3f(0.8, 0.9, 1.0), in.light.y);
return vec4f((colour * glow + heart * core) * in.light.x, 0.0);
}
`;

/** terrain.wgsl */
export const TERRAIN_WGSL = `${FRAME_WGSL}
${HEIGHTS_WGSL}
${TERRAIN_AT_WGSL}
@group(0) @binding(2) var mapTexture: texture_2d<f32>;
@group(0) @binding(3) var mapSampler: sampler;
${GROUND_BLOCK_WGSL}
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
@group(0) @binding(16) var shadowMap: texture_depth_2d;
@group(0) @binding(17) var shadowSampler: sampler_comparison;
@group(0) @binding(18) var lightColours: texture_2d<f32>;
@group(0) @binding(19) var lightPlaces: texture_2d<f32>;
@group(0) @binding(20) var lightSampler: sampler;
@group(0) @binding(21) var groundShade: texture_2d<f32>;
@group(0) @binding(22) var groundForm: texture_2d<f32>;
@group(0) @binding(23) var matterTexture: texture_2d_array<f32>;
@group(0) @binding(24) var matterMap: texture_2d_array<f32>;
@group(0) @binding(25) var shadowRange: texture_2d<f32>;
${LIGHT_FALLOFF_WGSL}
${LIGHTS_AT_WGSL}
${SUNLIGHT_WGSL}
${FOG_SHADE_WGSL}
${WATER_OVER_WGSL}
${SEA_FLOOR_WGSL}
${WATER_DEPTH_WGSL}
${SOFT_NOISE_WGSL}
${GROUND_LOOK_WGSL}
${GROUND_MATTER_WGSL}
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
let colour = groundPixel(in);
if (outsideHas(OUTSIDE_VOID_WATER) && terrainAt(in.world.x, in.world.y) < 0.0) { discard; }
return colour;
}
@fragment fn fsWhole(in: Out) -> @location(0) vec4f {
return groundPixel(in);
}
fn groundPixel(in: Out) -> vec4f {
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
if (frame.mode.x == 1u) { return classColour(CLASS_TERRAIN, 0u); }
let bare = groundColour(in, height, surface, minimap, footprint, tile, cofac, n0, n1, n2, n3, blend, spec);
let slope = length(surface.xz) / max(surface.y, 0.05);
let colour = fogged(inWater(bare, in.world, -height, slope, cloudLight(vec3f(in.world.x, height, in.world.y)), footprint), in.world);
let seen = hazed(select(groundTone(colour), colour, height < 0.0 && frame.water.w > 0.5), vec3f(in.world.x, height, in.world.y));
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
let place = vec3f(in.world.x, height, in.world.y);
let sunlight = sunlightAt(place, surface);
if (ground.flags.x == 0u) {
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
let shown = matterShown(height, cliff, footprint);
if (shown > 0.0) {
let matter = matterAt(at, in.uv, footprint);
normal = normalize(normal - vec3f(matter.bend.x, 0.0, matter.bend.y) * shown);
diffuse *= 1.0 + matter.shade * shown;
}
let form = formLight(in.world);
let light = max(dot(normal, frame.sun.xyz), 0.0) * sunlight;
let shade = (ground.ambient.rgb * ambientTint() * form.x * sky + ground.diffuse.rgb * sunTint(sunlight) * light * form.y) * SMF_INTENSITY_MULT;
return (diffuse + detail) * seaFloor(shade, light, height) + skySheen(max(light, f32(height < 0.0))) + sunlight * calmGleam(groundSpecular(in, height, normal, spec), diffuse) + lightsAt(place, normal, diffuse);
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
const WAKE_PIECE = 4u;
fn smokeFade(t: f32, e: vec3f, dir: vec3f) -> f32 {
return clamp((1.0 - t) * (0.7 + abs(dot(e, dir))), 0.0, 1.0);
}
fn bubbleCorner(p: Piece, age: f32, c: u32, out: ptr<function, Out>) {
let life = p.head.x;
let at = p.tail + vec3f(0.0, 0.2 * age, 0.0);
if (age > life || at.y > 0.0 || !inSight(at)) { return; }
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
var half = visibleWidth((1.0 + t * smoke.y) * 2.0, end, 1.0) * 0.5;
if (look(LOOK_SMOKE)) { half = visibleWidth((2.5 + sqrt(t) * smoke.y * 1.5) * 2.0, end, 3.0) * 0.5; }
(*out).place = end + across * side * half;
(*out).position = frame.viewProjection * vec4f(end + across * side * half, 1.0);
(*out).local = vec2f(side, select(0.0, 1.0, newer));
var fade = smokeFade(t, e, dir) * smoke.w;
if (!newer && (p.word & FIRST_PIECE) != 0u) { fade = 0.0; }
(*out).colour = vec4f(vec3f(smoke.z), fade);
(*out).round = SMOKE;
}
fn wakePiece(p: Piece, weapon: u32, age: f32, c: u32, out: ptr<function, Out>) {
if (age >= WAKE_FRAMES || !inSight(p.head)) { return; }
let slot = f32((p.word >> 8u) & 63u);
(*out).pixelClass = CLASS_SHOT;
wakeCorner(p.tail, p.head, vec2f(age + 1.0, age), weaponFlame(weapon).y, slot, c, out);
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
else if ((p.word & WAKE_PIECE) != 0u) { wakePiece(p, weapon, age, index, &out); }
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

/** water-particle.wgsl */
export const WATER_PARTICLE_WGSL = `${FRAME_WGSL}
${NOISE_WGSL}
${FOAM_WGSL}
struct Particle {
position: vec3f,
size: f32,
colour: vec4f,
shape: u32,
seed: f32,
axis: vec2f,
}
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
struct Out {
@builtin(position) position: vec4f,
@location(0) colour: vec4f,
@location(1) local: vec2f,
@location(2) emerged: f32,
@location(3) @interpolate(flat) shape: u32,
@location(4) @interpolate(flat) seed: f32,
}
const LIE_FLAT = 1u;
const LIE_ALONG = 2u;
const AXIS_DOWN = 0x40u;
const EMERGES = 0.4;
fn unitOr(v: vec3f, otherwise: vec3f) -> vec3f {
return select(otherwise, normalize(v), dot(v, v) > 1e-6);
}
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let p = particles[instance];
let sx = select(-1.0, 1.0, index == 2u || index == 4u || index == 5u);
let sy = select(-1.0, 1.0, index == 1u || index == 2u || index == 4u);
let lie = (p.shape >> 4u) & 3u;
let level = sqrt(max(1.0 - dot(p.axis, p.axis), 0.0));
let axis = vec3f(p.axis.x, select(level, -level, (p.shape & AXIS_DOWN) != 0u), p.axis.y);
let toEye = normalize(frame.eye.xyz - p.position);
var right = axis;
var up = vec3f(-axis.z, 0.0, axis.x);
if (lie == LIE_ALONG) {
up = unitOr(cross(toEye, axis), vec3f(0.0, 0.0, 1.0));
right = cross(up, toEye);
} else if (lie != LIE_FLAT) {
right = unitOr(cross(vec3f(0.0, 1.0, 0.0), toEye), vec3f(1.0, 0.0, 0.0));
up = cross(toEye, right);
}
let at = p.position + (right * sx + up * sy) * p.size;
var out: Out;
out.position = frame.viewProjection * vec4f(at, 1.0);
out.colour = p.colour;
out.local = vec2f(sx, sy);
out.emerged = select(at.y / (EMERGES * p.size), 1.0, lie == LIE_FLAT);
out.shape = p.shape & 0xfu;
out.seed = p.seed;
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u || in.emerged < 0.0 || dot(in.local, in.local) >= 1.0) { discard; }
let t = foamTexel(in.shape, in.local, in.seed);
return vec4f(in.colour.rgb * t.x, in.colour.a * t.y) * min(in.emerged, 1.0);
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

/** wreck-beam.wgsl */
export const WRECK_BEAM_WGSL = `${FRAME_WGSL}
struct Column {
place: vec4f,
colour: vec4f,
}
@group(0) @binding(1) var<storage, read> columns: array<Column>;
struct Out {
@builtin(position) position: vec4f,
@location(0) local: vec2f,
@location(1) @interpolate(flat) colour: vec4f,
}
const RADIUS = 5.0;
const HEIGHT = 500.0;
const SUNK = 50.0;
const FAR = 4500.0;
const OPACITY = 0.5;
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
let c = columns[instance];
let side = select(-1.0, 1.0, index == 2u || index == 4u || index == 5u);
let up = select(0.0, 1.0, index == 1u || index == 2u || index == 4u);
let foot = c.place.xyz - vec3f(0.0, SUNK, 0.0);
let eye = frame.eye.xyz - foot;
let away = length(eye) / FAR;
let right = normalize(vec3f(eye.z, 0.0, -eye.x) + vec3f(1e-3, 0.0, 0.0));
let world = foot + vec3f(0.0, up * HEIGHT, 0.0) + right * side * RADIUS * clamp(away, 1.0, 2.5);
var out: Out;
out.position = frame.viewProjection * vec4f(world, 1.0);
out.local = vec2f(side, up);
out.colour = vec4f(c.colour.rgb, OPACITY * clamp(away, 0.25, 1.1));
return out;
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
if (frame.mode.x == 1u) { discard; }
let one = in.colour.a * (1.0 - sqrt(clamp(in.local.y, 0.0, 1.0)));
let both = 1.0 - (1.0 - one) * (1.0 - one);
let a = both * (1.0 - smoothstep(0.7, 1.0, abs(in.local.x)));
return vec4f(in.colour.rgb * a, a);
}
`;
