// Generated from the shader files in this folder; do not edit.
// After changing a shader file: npm --prefix renderer/ts/shader-gen run generate

/** include/precision.glsl */
export const PRECISION_GLSL = `precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
precision highp sampler3D;
`;

/** include/frame.glsl */
export const FRAME_GLSL = `layout(std140) uniform Frame {
mat4 viewProjection;
vec4 sun;
uvec4 terrain;
vec4 terrainScale;
vec4 viewport;
vec4 water;
uvec4 mode;
vec4 eye;
vec4 modelAmbient;
vec4 modelDiffuse;
vec4 modelSpecular;
vec4 pieces;
vec4 shots;
vec4 view;
uvec4 quality;
vec4 haze;
vec4 fog;
vec4 waterAbsorb;
vec4 waterBase;
vec4 waterMin;
vec4 waterSpecular;
vec4 waterFresnel;
vec4 outside;
vec4 ui;
vec4 sky;
mat4 shadow;
vec4 shadowLook;
vec4 lights;
} frame;
`;

/** include/looks.glsl */
export const LOOKS_GLSL = `const uint LOOK_LIGHT = 16u;
const uint LOOK_TONE = 32u;
const uint LOOK_UNITS = 64u;
const uint LOOK_SHADOWS = 128u;
const vec3 WARM = vec3(1.13, 1.01, 0.80);
const vec3 COOL = vec3(0.85, 0.99, 1.24);
const float SUN_GAIN = 1.07;
const float SHEEN = 0.055;
vec3 skyTint() {
vec3 own = frame.sky.rgb / max(dot(frame.sky.rgb, LUMA), 0.05);
return mix(COOL, clamp(own, vec3(0.6), vec3(1.6)), 0.3 * frame.sky.w);
}
vec3 sunTint(float sunlight) {
if (!look(LOOK_LIGHT)) return vec3(1.0);
return mix(skyTint(), WARM * SUN_GAIN, sunlight);
}
vec3 ambientTint() {
if (!look(LOOK_LIGHT)) return vec3(1.0);
return skyTint();
}
vec3 skySheen(float light) {
if (!look(LOOK_LIGHT)) return vec3(0.0);
return skyTint() * SHEEN * (1.0 - clamp(light, 0.0, 1.0));
}
vec3 toned(vec3 colour) {
if (!look(LOOK_TONE) || frame.pieces.y == 0.0) return colour;
float peak = mix(dot(colour, LUMA), max(colour.r, max(colour.g, colour.b)), 0.5);
if (peak <= 1e-4 || peak >= 1.0) return colour;
float lifted = 1.0 - pow(1.0 - peak, frame.pieces.y);
float away = lifted - frame.pieces.z;
float steep = lifted + frame.pieces.w * away * (away < 0.0 ? 0.45 : 1.0) * 4.0 * lifted * (1.0 - lifted);
return colour * clamp(steep, 0.3 * peak, 1.0) / peak;
}
const vec3 DARKER = vec3(0.91, 1.0, 1.13);
const vec3 BRIGHTER = vec3(1.05, 1.0, 0.92);
vec3 groundTone(vec3 lit) {
if (!look(LOOK_TONE)) return lit;
vec3 colour = lit * frame.haze.w;
float top = max(colour.r, max(colour.g, colour.b));
float saturation = (top - min(colour.r, min(colour.g, colour.b))) / max(top, 1e-3);
vec3 calm = mix(vec3(dot(colour, LUMA)), colour, 1.2 - 0.38 * smoothstep(0.3, 0.95, saturation));
float middle = 1.0 - pow(1.0 - frame.pieces.z, 1.0 / max(frame.pieces.y, 1.0));
float bright = smoothstep(middle * 0.6, middle * 1.4, dot(colour, LUMA));
return calm * mix(DARKER, BRIGHTER, bright);
}
const float GLEAM_OWN = 0.7;
const float GLEAM_MOST = 0.22;
vec3 calmGleam(vec3 gleam, vec3 ground) {
if (!look(LOOK_TONE)) return gleam;
vec3 own = gleam * mix(vec3(1.0), ground / max(dot(ground, LUMA), 0.05), GLEAM_OWN);
return own / (1.0 + max(own.r, max(own.g, own.b)) / GLEAM_MOST);
}
`;

/** include/shared.glsl */
export const SHARED_GLSL = `${PRECISION_GLSL}
${FRAME_GLSL}
const uint FX_SKY_LIGHT = 2u;
const uint FX_HAZE = 4u;
const uint FX_WATER_SKY = 8u;
const uint FX_WATER_WAVES = 256u;
const uint FX_WATER_REFRACTION = 512u;
const uint FX_EXPLOSION_SHAPES = 16u;
const uint FX_GROUND_SPECULAR = 32u;
const uint FX_NORMAL_MAPS = 64u;
const uint FX_GROUND_NORMALS = 128u;
const uint FX_UNIT_STATE_NOISE = 1024u;
const uint FX_FINE_FIRE = 2048u;
const uint OUTSIDE_ENDLESS_OCEAN = 1u;
const uint OUTSIDE_VOID_WATER = 2u;
const vec3 HAZE_COLOUR = vec3(0.62, 0.68, 0.76);
const vec3 SKY = vec3(SCENE_SKY_R, SCENE_SKY_G, SCENE_SKY_B);
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const vec3 SKY_ABOVE = vec3(1.12, 1.16, 1.26);
const vec3 GROUND_BELOW = vec3(0.66, 0.62, 0.56);
const uint CLASS_TERRAIN = 1u;
const uint CLASS_WATER = 2u;
const uint CLASS_UNIT = 3u;
const uint CLASS_MARKER = 4u;
const uint CLASS_MODEL = 5u;
const uint CLASS_SHOT = 6u;
const uint CLASS_EFFECT = 7u;
const uint CLASS_BAR = 8u;
const uint CLASS_FEATURE = 9u;
const uint CLASS_ICON = 10u;
const uint CLASS_BUILD = 11u;
const uint CLASS_SELECTION = 12u;
const uint CLASS_ORDER = 13u;
const uint LOOK_BEYOND = 256u;
const uint LOOK_WATER = 1024u;
const uint LOOK_BLASTS = 4096u;
const uint LOOK_SHOTS = 8192u;
const uint LOOK_GLOW = 16384u;
const uint LOOK_SMOKE = 32768u;
const int TABLE_WIDTH = 1024;
bool effect(uint bit) {
return (frame.quality.x & bit) != 0u;
}
#ifdef LOOKS
bool look(uint bit) {
return (frame.quality.y & bit) != 0u;
}
#else
#define look(bit) false
#endif
${LOOKS_GLSL}
bool outsideHas(uint bit) {
return (frame.terrain.z & bit) != 0u;
}
vec3 skyAt(vec3 d) {
float share = (1.0 - smoothstep(float(SCENE_PLANE_FULL), float(SCENE_PLANE_NONE), d.y)) * frame.outside.w;
return mix(mix(SKY, frame.sky.rgb, frame.sky.w), frame.outside.rgb, share);
}
bool classMode() {
return frame.mode.x == 1u;
}
vec3 skyLight(vec3 n) {
if (!effect(FX_SKY_LIGHT)) return vec3(1.0);
return mix(GROUND_BELOW, SKY_ABOVE, clamp(n.y * 0.5 + 0.5, 0.0, 1.0));
}
vec3 airColour() {
vec3 sky = mix(HAZE_COLOUR, frame.sky.rgb, frame.sky.w);
return sky * clamp(0.55 / max(dot(sky, LUMA), 0.05), 0.6, 1.6);
}
float hazeAt(vec3 p) {
if (!effect(FX_HAZE)) return 0.0;
return clamp((distance(frame.eye.xyz, p) - frame.haze.x) * frame.haze.y, 0.0, 1.0) * frame.haze.z;
}
vec3 hazed(vec3 colour, vec3 p) {
return mix(toned(colour), HAZE_COLOUR, hazeAt(p));
}
vec3 rotateBy(vec4 q, vec3 v) {
return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}
vec4 classColour(uint kind, uint team) {
return vec4(float(kind) / 255.0, float(team) / 255.0, 0.0, 1.0);
}
vec3 lit(vec3 c, vec3 normal, float ambient) {
float diffuse = max(dot(normalize(normal), frame.sun.xyz), 0.0);
return c * (ambient + (1.0 - ambient) * diffuse);
}
vec2 mapSize() {
return vec2(float(frame.terrain.x - 1u), float(frame.terrain.y - 1u)) * frame.terrainScale.x;
}
vec4 tableTexel(sampler2D table, int t) {
return texelFetch(table, ivec2(t % TABLE_WIDTH, t / TABLE_WIDTH), 0);
}
`;

/** include/fragment.glsl */
export const FRAGMENT_GLSL = `${SHARED_GLSL}
out vec4 fragColour;
vec2 pixel() {
return vec2(gl_FragCoord.x, frame.viewport.y - gl_FragCoord.y);
}
float dither(vec2 p) {
const int bayer[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
ivec2 c = ivec2(p) % 4;
return (float(bayer[c.y * 4 + c.x]) + 0.5) / 16.0;
}
`;

/** beam.frag */
export const BEAM_FRAG = `${FRAGMENT_GLSL}
in vec2 vPlace;
flat in vec3 vColour;
flat in vec4 vSize;
flat in vec4 vLight;
const float HIT = -2.0;
const float GLOW_WIDTH = 8.0;
const float WIDE_GLOW = 13.0;
const float WIDER = 1.35;
const float COVERING = 0.75;
const float PULSE_WIDTH = 2.0;
const float PULSE_SPEED = 950.0;
const float PULSE_SPACING = 200.0;
const float PULSE_LENGTH = 35.0;
vec3 hot(float d, float pixelSize) {
float core = 1.0 - smoothstep(0.02 - pixelSize * 0.5, max(0.44, 0.02 + pixelSize), d);
return mix(vColour, min(vColour + 0.5, vec3(1.0)), core) * 1.5 * (1.0 + 1.1 * core);
}
float flareShape(vec2 p, float pixelSize) {
float disc = 1.0 - smoothstep(0.09, 0.24, length(p));
float thin = max(0.04, pixelSize);
float streak = (1.0 - abs(p.x)) * (1.0 - smoothstep(0.0, thin, abs(p.y))) * 0.04 / thin;
return max(disc, streak);
}
float hitShape(float r) {
float soft = max(1.0 - r, 0.0);
return pow(soft, 3.0) * 0.45 + (1.0 - smoothstep(0.05, 0.25, r)) * 0.55;
}
float pulsesAt(float y, float len, float phase, float seconds) {
float at = (y - seconds * PULSE_SPEED) / PULSE_SPACING - phase;
float uneven = (fract(floor(at + 0.5) * 0.618 + phase) - 0.5) * 0.3;
float away = (fract(at + uneven + 0.5) - 0.5) * PULSE_SPACING / PULSE_LENGTH;
return exp(-0.5 * away * away) * (1.0 - smoothstep(len - 2.0 * PULSE_LENGTH, len, y));
}
void main() {
float pixelSize = vSize.w;
float len = vSize.x;
if (len < 0.0) {
float r = length(vPlace);
float shape = len == HIT ? hitShape(r) * vLight.x : flareShape(vPlace, pixelSize);
if (classMode()) {
if (shape < 0.5) discard;
fragColour = classColour(CLASS_EFFECT, 0u);
return;
}
fragColour = vec4(hot(r, pixelSize) * shape, 0.0);
return;
}
float x = abs(vPlace.x);
float y = vPlace.y;
float share = clamp(y / len, 0.0, 1.0);
float seconds = frame.shots.x / 30.0;
float shimmer = sin(seconds * 40.0 + (vLight.w + share) * 6.28);
float width = vSize.y * (1.0 - 0.3 * share) * (1.0 + 0.13 * shimmer);
float body = max(width, vSize.z);
float coverage = look(LOOK_SHOTS) ? min(width * WIDER / body, 1.0) : width / body;
float d = x / body;
bool inside = y >= 0.0 && y <= len;
if (classMode()) {
if (!inside || d > 0.7 || vLight.x < 0.25) discard;
fragColour = classColour(CLASS_EFFECT, 0u);
return;
}
vec3 light = vec3(0.0);
float cover = 0.0;
if (inside) {
float edge = max(1.0 - d * d, 0.0);
float strip = 0.83 * edge * edge * edge * (1.0 - smoothstep(0.93, 1.0, share));
light = hot(d, pixelSize / body) * strip * sqrt(coverage);
if (look(LOOK_SHOTS)) cover = COVERING * strip;
float across = x / (body * mix(0.3, PULSE_WIDTH, coverage));
float pulse = pulsesAt(y, len, vLight.w, seconds) * (1.0 - smoothstep(0.3, 1.0, across));
light += vColour * pulse * 3.3 * coverage * vLight.x;
}
float past = y - clamp(y, 0.0, len);
float glow = max(1.0 - length(vec2(x, past)) / (vSize.y * (look(LOOK_SHOTS) ? WIDE_GLOW : GLOW_WIDTH)), 0.0);
light += vColour * pow(glow, 1.8) * (look(LOOK_SHOTS) ? 0.4 : 0.17) * vLight.z;
fragColour = vec4(light, cover) * vLight.x * (1.0 - vLight.y * share);
}
`;

/** include/vertex.glsl */
export const VERTEX_GLSL = `${SHARED_GLSL}
const vec4 HIDDEN = vec4(0.0, 0.0, -2.0, 1.0);
vec4 toGl(vec4 p) {
return vec4(p.xy, 2.0 * p.z - p.w, p.w);
}
vec4 clipOf(vec3 world) {
return toGl(frame.viewProjection * vec4(world, 1.0));
}
`;

/** beam.vert */
export const BEAM_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 startWidth;
layout(location = 1) in vec4 endStrength;
layout(location = 2) in vec4 colourFalloff;
layout(location = 3) in vec4 flarePhaseHit;
out vec2 vPlace;
flat out vec3 vColour;
flat out vec4 vSize;
flat out vec4 vLight;
const float LEAST_WIDTH = 0.0018;
const float GLOW_WIDTH = 8.0;
const float WIDE_GLOW = 13.0;
const float WIDER = 1.35;
const float PULSE_WIDTH = 2.0;
const float FLARE = -1.0;
const float HIT = -2.0;
vec3 squareTo(vec3 x, vec3 otherwise) {
return dot(x, x) > 1e-6 ? normalize(x) : otherwise;
}
void main() {
int c = gl_VertexID % 6;
float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
float along = c == 1 || c == 2 || c == 4 ? 1.0 : -1.0;
vec3 start = startWidth.xyz;
vec3 end = endStrength.xyz;
float strength = endStrength.w;
float len = distance(start, end);
vPlace = vec2(side, along);
vColour = colourFalloff.rgb;
vSize = vec4(0.0);
vLight = vec4(strength, colourFalloff.w, mix(0.2, 1.0, smoothstep(0.6, 1.2, startWidth.w)), flarePhaseHit.y);
gl_Position = HIDDEN;
if (len < 0.01) return;
if (gl_VertexID >= 6) {
bool hit = gl_VertexID >= 12;
float size = hit ? flarePhaseHit.z : flarePhaseHit.x;
if (size <= 0.0) return;
vec3 at = hit ? end : start;
vec3 toEye = normalize(frame.eye.xyz - at);
vec3 right = squareTo(cross(vec3(0.0, 1.0, 0.0), toEye), vec3(1.0, 0.0, 0.0));
vec3 offset = right * side + cross(toEye, right) * along + toEye * (hit ? 0.5 : 0.0);
gl_Position = clipOf(at + offset * size);
vSize = vec4(hit ? HIT : FLARE, 0.0, 0.0, distance(frame.eye.xyz, at) / frame.viewport.w / size);
return;
}
vec3 forward = (end - start) / len;
vec3 toEye = frame.eye.xyz - (start + end) * 0.5;
float away = length(toEye);
float pixelSize = away / frame.viewport.w;
float width = startWidth.w * strength;
float least = max(LEAST_WIDTH * away, pixelSize) * (look(LOOK_SHOTS) ? WIDER : 1.0);
float glow = width * (look(LOOK_SHOTS) ? WIDE_GLOW : GLOW_WIDTH);
float across = max(glow, max(width, least) * PULSE_WIDTH);
float y = along > 0.0 ? len + glow : -glow;
vec3 right = squareTo(cross(forward, toEye), vec3(1.0, 0.0, 0.0));
gl_Position = clipOf(start + forward * y + right * side * across);
vPlace = vec2(side * across, y);
vSize = vec4(len, width, least, pixelSize);
}
`;

/** include/shot-vertex.glsl */
export const SHOT_VERTEX_GLSL = `uniform sampler2D weapons;
uniform int weaponCount;
const int WEAPON_TEXELS = 7;
out vec4 vColour;
out vec2 vLocal;
flat out uint vClass;
flat out uint vRound;
out vec3 vPlace;
const uint ROUND = 1u;
const uint SHAPED = 2u;
const uint FLAME = 3u;
const uint GLOW = 4u;
const uint SMOKE = 5u;
const uint BUBBLE = 6u;
const uint HALO = 8u;
const uint BLAZE = 9u;
const uint COMET = 10u;
const uint WAKE = 15u;
const uint LIGHTNING = 11u;
const uint STREAK = 12u;
const uint SHELL = 13u;
const uint SHELL_GLOW = 14u;
float visibleWidth(float width, vec3 p, float minPixels) {
return max(width, minPixels * length(frame.eye.xyz - p) / frame.viewport.w);
}
void segmentCorner(vec3 a, vec3 b, float w, int c) {
float along = c == 1 || c == 2 || c == 4 ? 1.0 : 0.0;
float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
vec3 mid = (a + b) * 0.5;
vec3 dir = b - a;
if (dot(dir, dir) < 1e-6) dir = vec3(0.0, 1.0, 0.0);
vec3 toEye = frame.eye.xyz - mid;
vec3 across = cross(dir, toEye);
if (dot(across, across) < 1e-6) across = vec3(1.0, 0.0, 0.0);
vec3 ends = normalize(dir) * w * 0.5 * (along * 2.0 - 1.0);
vec3 world = mix(a, b, along) + ends + normalize(across) * side * w * 0.5;
gl_Position = clipOf(world);
vLocal = vec2(side, along);
}
void cometCorner(vec3 tail, vec3 head, float w, int c) {
bool along = c == 1 || c == 2 || c == 4;
float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
vec3 toEye = normalize(frame.eye.xyz - head);
vec3 across = cross(toEye, tail - head);
float seen = length(across);
vec3 right = seen > 1e-3 ? across / seen : normalize(cross(toEye, vec3(0.6, 0.0, 0.8)));
vec3 back = cross(right, toEye);
float radius = w * 0.5;
vec3 end = tail + back * max(radius - seen, 0.0);
vec3 world = (along ? head - back * radius : end) + right * side * radius;
float tailLength = max(seen / radius, 1.0);
gl_Position = clipOf(world);
vLocal = vec2(side, along ? 1.0 : -tailLength);
vColour.a = 1.0 / tailLength;
}
const float LIGHTNING_REACH = 36.0;
void lightningCorner(vec3 a, vec3 b, int seed, vec3 colour, int c) {
float reach = visibleWidth(LIGHTNING_REACH, a, 12.0);
vec3 away = b - a;
vec3 inset = away * 0.5 * min(reach / max(length(away), 1e-3), 0.98);
segmentCorner(a + inset, b - inset, reach, c);
vLocal.y = float(seed % 64) + 0.001 + 0.998 * vLocal.y;
vRound = LIGHTNING;
vColour = vec4(colour, visibleWidth(1.0, a, 1.5) / reach);
}
vec2 squareCorner(int c) {
return vec2(c == 2 || c == 4 || c == 5 ? 1.0 : -1.0, c == 1 || c == 2 || c == 4 ? 1.0 : -1.0);
}
vec3 facingCorner(vec3 p, float size, vec2 corner) {
vec3 toEye = normalize(frame.eye.xyz - p);
vec3 right = cross(vec3(0.0, 1.0, 0.0), toEye);
if (dot(right, right) < 1e-6) right = vec3(1.0, 0.0, 0.0);
right = normalize(right);
vec3 up = cross(toEye, right);
return p + (right * corner.x + up * corner.y) * size * 0.5;
}
const float SHELL_AHEAD = 0.55;
const float SHELL_BEHIND = 1.0;
void shellCorner(vec3 at, vec3 forward, float radius, float longer, float trail, int c) {
vec3 toEye = normalize(frame.eye.xyz - at);
vec3 across = cross(toEye, forward);
float seen = length(across);
vec3 right = seen > 1e-3 ? across / seen : normalize(cross(toEye, vec3(0.6, 0.0, 0.8)));
vec3 ahead = cross(right, toEye);
float halfLength = radius * length(vec2(longer * seen, sqrt(max(1.0 - seen * seen, 0.0))));
float trailLength = trail * seen / halfLength;
vec2 corner = squareCorner(c);
float along = corner.y > 0.0 ? SHELL_AHEAD : -max(SHELL_BEHIND, trailLength);
gl_Position = clipOf(at + right * corner.x * radius + ahead * along * halfLength);
vLocal = vec2(corner.x, along);
vPlace = vec3(trailLength, 0.0, 0.0);
}
const float WAKE_FRAMES = 5.5;
const float WAKE_DEPTH = 90.0;
void wakeCorner(vec3 tail, vec3 head, vec2 ages, float radius, float seed, int c) {
bool newer = c == 1 || c == 2 || c == 4;
float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
vec3 end = newer ? head : tail;
vec3 across = cross(head - tail, frame.eye.xyz - end);
across = dot(across, across) > 1e-8 ? normalize(across) : vec3(1.0, 0.0, 0.0);
float reach = 0.5 * visibleWidth(2.0 * radius, end, 2.5);
gl_Position = clipOf(end + across * side * reach);
vLocal = vec2(side, 1.0 - (newer ? ages.y : ages.x) / WAKE_FRAMES);
vRound = WAKE;
vColour = vec4(seed * 7.3 + mod(frame.shots.x, 512.0) * 0.7, exp(min(end.y, 0.0) / WAKE_DEPTH), 0.0, 1.0);
}
float shellGrain(float radius, vec3 at) {
return smoothstep(2.0, 14.0, radius * frame.viewport.w / length(frame.eye.xyz - at));
}
void tongueCorner(vec3 p, vec3 way, float size, float stretch, int c) {
vec3 toEye = normalize(frame.eye.xyz - p);
vec3 right = cross(way, toEye);
if (dot(right, right) < 1e-6) right = cross(vec3(0.6, 0.0, 0.8), toEye);
right = normalize(right);
vec2 corner = squareCorner(c);
gl_Position = clipOf(p + (right * corner.x + cross(toEye, right) * corner.y * stretch) * size * 0.44);
vLocal = vec2(corner.x, (corner.y + 1.0) * 0.5);
}
void discCorner(vec3 p, float size, int c) {
vec2 corner = squareCorner(c);
gl_Position = clipOf(facingCorner(p, size, corner));
vLocal = vec2(corner.x, (corner.y + 1.0) * 0.5);
}
vec4 weaponTexel(uint weapon, int k) {
return tableTexel(weapons, int(weapon) * WEAPON_TEXELS + k);
}
vec4 weaponFlame(uint weapon) {
return int(weapon) < weaponCount ? weaponTexel(weapon, 2) : vec4(0.0);
}
vec4 weaponSmoke(uint weapon) {
return int(weapon) < weaponCount ? weaponTexel(weapon, 3) : vec4(0.0);
}
vec3 weaponFlameColour(uint weapon, int which) {
return int(weapon) < weaponCount ? weaponTexel(weapon, 4 + which).rgb : vec3(0.0);
}
bool weaponHarmless(uint weapon) {
return int(weapon) < weaponCount && weaponTexel(weapon, 1).w > 0.5;
}
vec3 kindColour(uint kind) {
switch (kind) {
case 1u: case 2u: return vec3(1.0, 0.85, 0.5);
case 3u: case 4u: return vec3(1.0, 0.3, 0.2);
case 5u: case 6u: case 7u: return vec3(0.9, 0.9, 1.0);
case 8u: case 9u: return vec3(1.0, 0.55, 0.1);
case 10u: case 11u: return vec3(0.5, 0.8, 1.0);
default: return vec3(0.7, 0.6, 0.5);
}
}
vec3 weaponColour(uint weapon, uint kind) {
if (int(weapon) < weaponCount) {
vec3 c = weaponTexel(weapon, 0).rgb;
if (dot(c, c) > 0.01) return c;
}
return kindColour(kind);
}
vec4 weaponSize(uint weapon) {
if (int(weapon) < weaponCount) return vec4(weaponTexel(weapon, 0).w, weaponTexel(weapon, 1).xyz);
return vec4(2.0, 1.0, 8.0, 0.0);
}
void hide() {
gl_Position = HIDDEN;
vColour = vec4(0.0);
vLocal = vec2(0.0);
}
`;

/** build.vert */
export const BUILD_VERT = `${VERTEX_GLSL}
${SHOT_VERTEX_GLSL}
uniform sampler2D teams;
layout(location = 0) in vec4 origin;
layout(location = 1) in vec4 goal;
layout(location = 2) in vec4 extra;
const uint RECLAIM = 3u;
const uint PARTICLES = uint(SCENE_STREAM_PARTICLES);
const uint SLOTS = PARTICLES - 2u;
const float PERIOD = 60.0;
const float SPEED = 3.0;
const float SHORTEST = 6.0;
float hash(uint n) {
uint x = n * 747796405u + 2891336453u;
x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
return float((x >> 22u) ^ x) / 4294967295.0;
}
void main() {
vClass = CLASS_BUILD;
vRound = 1u;
if (!(frame.shots.x > -1e30)) {
hide();
return;
}
uint k = uint(gl_InstanceID) % PARTICLES;
uint action = uint(goal.w);
vec3 a = origin.xyz;
vec3 b = goal.xyz;
if (action == RECLAIM) {
a = goal.xyz;
b = origin.xyz;
}
vec3 team = texelFetch(teams, ivec2(int(uint(origin.w) % 256u), 0), 0).rgb;
if (k >= SLOTS) {
bool nozzle = k == SLOTS;
vec3 centre = nozzle ? origin.xyz : goal.xyz;
discCorner(centre, nozzle ? 18.0 : 24.0, gl_VertexID % 6);
vRound = HALO;
vColour = vec4(team, (nozzle ? 0.45 : 0.32) / extra.w);
return;
}
float duration = max(distance(a, b) / SPEED, SHORTEST);
float period = PERIOD * ceil(duration / PERIOD);
float launch = (float(k) + hash(uint(extra.y))) * (period / float(SLOTS));
float cycle = floor((frame.shots.x - launch) / period);
float age = frame.shots.x - (cycle * period + launch);
if (cycle < 0.0 || age >= duration || k % uint(extra.w) != uint(extra.z)) {
hide();
return;
}
uint seed = uint(extra.y) * 7919u + uint(cycle) * SLOTS + k;
float phase = age / duration;
vec3 spread = normalize(vec3(hash(seed + 1u) - 0.5, hash(seed + 2u) - 0.5, hash(seed + 3u) - 0.5) + vec3(1e-4));
float open = action == RECLAIM ? 1.0 - phase : phase;
vec3 p = mix(a, b, phase) + spread * extra.x * 0.5 * open;
discCorner(p, visibleWidth(3.0, p, 3.0), gl_VertexID % 6);
vColour = vec4(team, 0.9 * sin(3.14159 * phase));
}
`;

/** include/heights.glsl */
export const HEIGHTS_GLSL = `uniform sampler2D heights;
float heightAt(int x, int z) {
int w = int(frame.terrain.x);
int h = int(frame.terrain.y);
return texelFetch(heights, ivec2(clamp(x, 0, w - 1), clamp(z, 0, h - 1)), 0).r;
}
vec3 gridNormal(int x, int z, int d) {
float s = frame.terrainScale.x;
return vec3(heightAt(x - d, z) - heightAt(x + d, z), 2.0 * float(d) * s, heightAt(x, z - d) - heightAt(x, z + d));
}
`;

/** include/terrain-at.glsl */
export const TERRAIN_AT_GLSL = `float terrainAt(float x, float z) {
float s = frame.terrainScale.x;
float gx = x / s;
float gz = z / s;
int i = int(floor(gx));
int j = int(floor(gz));
float fx = gx - floor(gx);
float fz = gz - floor(gz);
return mix(mix(heightAt(i, j), heightAt(i + 1, j), fx), mix(heightAt(i, j + 1), heightAt(i + 1, j + 1), fx), fz);
}
`;

/** include/ground-at.glsl */
export const GROUND_AT_GLSL = `${TERRAIN_AT_GLSL}
float groundAt(float x, float z) {
float h = terrainAt(x, z);
return frame.water.w > 0.5 ? max(h, 0.0) : h;
}
`;

/** include/nearer.glsl */
export const NEARER_GLSL = `const float NEARER_MOST = 3.0;
const float NEARER_SLOPE = 0.25;
vec4 clipNearer(vec3 p, float by) {
vec4 clip = clipOf(p);
vec3 toEye = frame.eye.xyz - p;
vec4 near = clipOf(p + toEye * min(by / length(toEye), 0.5));
return vec4(clip.xy, near.z / near.w * clip.w, clip.w);
}
float clearOfGround(float side, float halfWidth, float above, float rise) {
float under = max(halfWidth * sqrt(1.0 - min(rise * rise, 1.0)) - above, 0.0);
float nearer = min(under / max(rise, 0.01), NEARER_MOST * halfWidth);
return (side < 0.0 ? nearer : 0.0) + NEARER_SLOPE * halfWidth;
}
`;

/** include/cloud-looks-vertex.glsl */
export const CLOUD_LOOKS_VERTEX_GLSL = `#ifdef LOOKS
uniform sampler2D mapTexture;
flat out vec3 vSun;
flat out vec3 vGround;
vec3 groundPicture(vec3 p) {
return textureLod(mapTexture, clamp(p.xz / mapSize(), vec2(0.0), vec2(1.0)), 2.0).rgb;
}
#endif
`;

/** cloud-ground.vert */
export const CLOUD_GROUND_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${GROUND_AT_GLSL}
${NEARER_GLSL}
${CLOUD_LOOKS_VERTEX_GLSL}
layout(location = 0) in vec4 positionSize;
layout(location = 1) in vec4 colour;
layout(location = 2) in uint shape;
layout(location = 3) in float seed;
out vec4 vColour;
out vec2 vLocal;
flat out uint vShape;
flat out float vSeed;
out vec3 vWorld;
const uint GROUND_CELLS = uint(SCENE_GROUND_CELLS);
const uint SMALL_GROUND_CELLS = uint(SCENE_SMALL_GROUND_CELLS);
const float GROUND_LIFT = 2.0;
const float GROUND_NEARER = 0.35;
const float CLIMB = 0.08;
const float CLIMB_LEAST = 20.0;
const uint SHAPE_FLAT = 0x100u;
void main() {
const uvec2 corners[6] = uvec2[6](uvec2(0, 0), uvec2(1, 0), uvec2(1, 1), uvec2(0, 0), uvec2(1, 1), uvec2(0, 1));
uint index = uint(gl_VertexID);
float size = positionSize.w;
uint cells = size <= float(SCENE_SMALL_ON_GROUND) ? SMALL_GROUND_CELLS : GROUND_CELLS;
uint k = index / 6u;
uvec2 c = corners[index % 6u] + uvec2(k % cells, k / cells);
vec2 local = vec2(c) / float(cells) * 2.0 - 1.0;
float x = positionSize.x + local.x * size;
float z = positionSize.z + local.y * size;
float ground = groundAt(x, z) + GROUND_LIFT;
float climb = CLIMB_LEAST + CLIMB * size;
float middle = groundAt(positionSize.x, positionSize.z) + GROUND_LIFT;
float above = (shape & SHAPE_FLAT) != 0u ? max(positionSize.y - middle, 0.0) : 0.0;
vWorld = vec3(x, ground + above, z);
gl_Position = clipNearer(vWorld, GROUND_NEARER * size * 2.0 / float(cells));
vColour = colour * (1.0 - smoothstep(climb, 2.0 * climb, abs(ground - middle)));
vLocal = local;
vShape = shape & 0xffu;
vSeed = seed;
#ifdef LOOKS
vSun = frame.sun.xyz;
vGround = groundPicture(positionSize.xyz);
#endif
}
`;

/** include/noise.glsl */
export const NOISE_GLSL = `float cell(vec2 i) {
return fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
vec2 i = floor(p);
vec2 f = fract(p);
vec2 u = f * f * (3.0 - 2.0 * f);
float a = mix(cell(i), cell(i + vec2(1.0, 0.0)), u.x);
float b = mix(cell(i + vec2(0.0, 1.0)), cell(i + vec2(1.0, 1.0)), u.x);
return mix(a, b, u.y);
}
`;

/** include/edge-at.glsl */
export const EDGE_AT_GLSL = `vec2 mirroredOnMap(vec2 world) {
vec2 size = mapSize();
return size - abs(size - abs(world));
}
vec2 outsideMap(vec2 world) {
return max(max(-world, world - mapSize()), vec2(0.0));
}
float extendedHeight(vec2 world) {
vec2 s = mirroredOnMap(world);
vec2 bend = outsideMap(world) / float(SCENE_EDGE_BEND);
return terrainAt(s.x, s.y) - dot(bend, bend);
}
float edgeAlpha(vec2 world) {
vec2 r = outsideMap(world) / mapSize();
return clamp(1.0 + 6.0 * (0.18 - dot(r, r)), 0.0, 1.0);
}
`;

/** include/cloud-looks.glsl */
export const CLOUD_LOOKS_GLSL = `flat in vec3 vSun;
flat in vec3 vGround;
const uint SHAPE_SPARK = 8u;
const uint SHAPE_BILLOW = 9u;
const uint SHAPE_DUST = 10u;
const uint SHAPE_EARTH = 11u;
const uint SHAPE_JET = 12u;
const uint SHAPE_CLOD = 13u;
const uint SHAPE_CHIP = 14u;
const uint SHAPE_WAVE = 15u;
const vec3 SMOKE_TONE = vec3(0.2, 0.19, 0.185);
const float DUST_TONE = 1.15;
float lump(vec2 at, float seed) {
float coarse = noise(at * 1.7 + seed * 97.0);
float fine = noise(at * 4.3 + seed * 41.0 + coarse);
float ragged = length(at) + 0.75 * (coarse - 0.5) + 0.35 * (fine - 0.5);
return 1.0 - smoothstep(0.15, 0.85, ragged);
}
vec3 lumpLight(vec2 at, float thick, float seed, vec3 sun) {
float apart = 0.12;
vec2 slope = vec2(thick - lump(at + vec2(apart, 0.0), seed), thick - lump(at + vec2(0.0, apart), seed));
vec3 ball = vec3(at * 0.9 + slope * 1.6, sqrt(max(1.0 - dot(at, at), 0.0)) * 0.8 + 0.2);
float facing = dot(normalize(ball), sun) * 0.65 + 0.35;
return frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(facing, 0.0) * 1.25;
}
const vec3 SOIL = vec3(1.2, 0.97, 0.74);
vec3 earthTone() {
float brightness = dot(vGround, vec3(0.3, 0.5, 0.2));
vec3 soil = mix(vGround, brightness * SOIL, 0.65);
return mix(soil, vec3(brightness * 0.5 + 0.3), vColour.g) * vColour.r;
}
vec4 earthColour() {
float thick = lump(vLocal, vSeed);
float a = vColour.a * thick;
return vec4(earthTone() * lumpLight(vLocal, thick, vSeed, vSun) * a, a);
}
vec4 jetColour() {
float along = vLocal.y * 0.5 + 0.5;
float clumps = noise(vec2(vLocal.x * 2.2, along * 6.0) + vSeed * 97.0);
float grains = noise(vec2(vLocal.x * 7.0, along * 26.0) + vSeed * 41.0 + clumps);
float width = mix(0.22, 1.0, along) * (1.0 - smoothstep(0.6, 1.0, along));
float inside = width + 0.9 * (clumps - 0.5) + 0.9 * (grains - 0.5) * (0.4 + along) - abs(vLocal.x);
float edges = smoothstep(0.0, 0.12, along) * smoothstep(1.0, 0.85, abs(vLocal.x));
float a = vColour.a * smoothstep(0.0, 0.2, inside) * edges * (0.65 + 0.35 * clumps);
float facing = clamp(0.5 + 0.5 * vLocal.x * vSun.x + 1.3 * (grains - 0.5), 0.0, 1.4);
vec3 light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * facing;
return vec4(earthTone() * light * a, a);
}
vec4 tumbling(uint shape) {
float turn = (vSeed + vColour.g * (2.0 + 3.0 * vSeed)) * 6.283;
float c = cos(turn);
float s = sin(turn);
vec2 at = vec2(c * vLocal.x - s * vLocal.y, s * vLocal.x + c * vLocal.y);
float slim = shape == SHAPE_CHIP ? 2.0 : 1.2;
if (abs(at.x + 0.35 * at.y) + abs(at.y) * slim + 0.4 * max(at.x, 0.0) > 0.95) discard;
float facing = 0.5 + 0.5 * sin(turn * 3.0 + vSeed * 40.0);
vec3 light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * facing;
if (shape == SHAPE_CLOD) return vec4(vGround * SOIL * vColour.r * light, 1.0);
vec3 steel = vec3(0.17, 0.175, 0.19) * light + frame.modelDiffuse.rgb * pow(facing, 24.0) * 0.4;
return vec4(mix(steel, vec3(2.2, 1.0, 0.25), vColour.r), 1.0);
}
vec4 waveColour() {
float r = length(vLocal);
vec2 way = vLocal / max(r, 0.01);
float torn = noise(way * 3.5 + vSeed * 97.0) * 0.6 + noise(way * 11.0 + vSeed * 41.0) * 0.4;
float front = 0.88 + 0.2 * (torn - 0.5);
float ring = smoothstep(front - 0.2, front - 0.02, r) * (1.0 - smoothstep(front, front + 0.04, r));
float a = vColour.a * ring * smoothstep(0.2, 0.75, torn);
vec3 light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * 0.9;
return vec4(earthTone() * light, 1.0) * min(a, 1.0);
}
vec4 sparkGlow(vec2 local, vec3 colour) {
float across = 1.0 - abs(local.x);
return vec4(colour * across * (0.5 + 0.5 * local.y), 0.0);
}
vec3 burning(float heat) {
float h = clamp(heat, 0.0, 1.2);
return vec3(1.35 * smoothstep(0.08, 0.6, h), 1.0 * smoothstep(0.22, 0.95, h), 0.75 * smoothstep(0.6, 1.1, h));
}
vec4 lumpColour(uint shape) {
float seed = vSeed;
float thick = lump(vLocal, seed);
float a = vColour.a * thick;
vec3 light = lumpLight(vLocal, thick, seed, vSun);
vec3 tone = shape == SHAPE_DUST ? vGround * DUST_TONE : SMOKE_TONE;
float billows = noise(vLocal * 2.6 + seed * 13.0);
float veins = 0.6 * billows + 0.4 * noise(vLocal * 6.3 + seed * 53.0 + billows);
float heat = vColour.r * thick * (0.6 + 0.65 * veins);
return vec4(tone * light * a + burning(heat) * a, a);
}
vec3 litSmoke(vec3 colour, float a) {
vec3 light = lumpLight(vLocal, lump(vLocal, vSeed), vSeed, vSun);
return max(colour, SMOKE_TONE * a) * light;
}
bool ofLooks(uint shape) {
return shape >= SHAPE_SPARK && shape <= SHAPE_WAVE;
}
vec4 lookColour(uint shape) {
if (shape == SHAPE_SPARK) return sparkGlow(vLocal, vColour.rgb);
if (shape == SHAPE_JET) return jetColour();
if (shape == SHAPE_CLOD || shape == SHAPE_CHIP) return tumbling(shape);
if (length(vLocal) >= 1.0) discard;
if (shape == SHAPE_WAVE) return waveColour();
if (shape == SHAPE_EARTH) return earthColour();
return lumpColour(shape);
}
`;

/** cloud.frag */
export const CLOUD_FRAG = `${FRAGMENT_GLSL}
${NOISE_GLSL}
${HEIGHTS_GLSL}
${GROUND_AT_GLSL}
${EDGE_AT_GLSL}
in vec4 vColour;
in vec2 vLocal;
flat in uint vShape;
flat in float vSeed;
in vec3 vWorld;
#ifdef LOOKS
${CLOUD_LOOKS_GLSL}
#endif
const uint SHAPE_SMOKE = 0u;
const uint SHAPE_PUFF = 1u;
const uint SHAPE_FIRE = 2u;
const uint SHAPE_GLOW = 3u;
const uint SHAPE_FLASH = 4u;
const uint SHAPE_SOFT = 5u;
const uint SHAPE_FLARE = 6u;
const uint SHAPE_FLAT = 0x100u;
bool uneven(uint shape) {
return shape == SHAPE_SMOKE || shape == SHAPE_PUFF || shape == SHAPE_FIRE || shape == SHAPE_SOFT;
}
vec2 texel(uint shape, float r, float n) {
float uneven = 0.6 + 0.8 * n;
if (shape == SHAPE_SMOKE) {
float a = (1.0 - smoothstep(0.35, 1.0, r)) * uneven;
return vec2(0.3 * a, a);
}
if (shape == SHAPE_PUFF) {
float a = 0.6 * (1.0 - smoothstep(0.0, 0.45, r)) * uneven;
return vec2(a, a);
}
if (shape == SHAPE_FIRE) return vec2(0.95 * (1.0 - smoothstep(0.1, 0.75, r)) * uneven, 1.0 - smoothstep(0.55, 1.0, r));
if (shape == SHAPE_GLOW) return vec2(0.85 * exp(-3.2 * r), 1.0 - smoothstep(0.7, 1.0, r));
if (shape == SHAPE_FLASH) return vec2(1.0 - smoothstep(0.35, 0.92, r), 1.0);
if (shape == SHAPE_FLARE) return vec2(0.95 * (1.0 - r), 0.7 * smoothstep(0.0, 0.2, r) * (1.0 - r) / 0.8);
if (shape == SHAPE_SOFT) return vec2(0.55 * (1.0 - smoothstep(0.1, 0.75, r)), 0.95 * (1.0 - smoothstep(0.3, 0.8, r)) * uneven);
float e = smoothstep(0.75, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r));
return vec2(e, e);
}
const float FLAT_SOFT = 100.0;
float overGround(vec3 world) {
vec2 place = mirroredOnMap(world.xz);
return smoothstep(0.0, FLAT_SOFT, world.y - groundAt(place.x, place.y));
}
void main() {
uint shape = vShape & 0xffu;
#ifdef LOOKS
if (ofLooks(shape)) {
if (classMode()) discard;
fragColour = lookColour(shape);
return;
}
#endif
float r = length(vLocal);
if (r >= 1.0) discard;
float n = 0.5;
if (uneven(shape)) n = noise(vLocal * 2.5 + vSeed * 97.0) * 0.6 + noise(vLocal * 5.0 + vSeed * 41.0) * 0.4;
vec2 t = texel(shape, r, n);
if ((vShape & SHAPE_FLAT) != 0u) t *= overGround(vWorld);
float a = vColour.a * t.y;
if (a <= 0.002 && max(vColour.r, vColour.g) * t.x <= 0.002) discard;
if (frame.mode.x == 1u) {
if (t.y < 0.25 || shape == SHAPE_SMOKE || shape == SHAPE_PUFF || shape == SHAPE_SOFT) discard;
fragColour = vec4(float(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
return;
}
vec3 colour = vColour.rgb * t.x;
#ifdef LOOKS
if (look(LOOK_SMOKE) && a > 0.0 && uneven(shape) && shape != SHAPE_FIRE) colour = litSmoke(colour, a);
#endif
fragColour = vec4(colour, a);
}
`;

/** cloud.vert */
export const CLOUD_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${GROUND_AT_GLSL}
${NEARER_GLSL}
${CLOUD_LOOKS_VERTEX_GLSL}
layout(location = 0) in vec4 positionSize;
layout(location = 1) in vec4 colour;
layout(location = 2) in uint shape;
layout(location = 3) in float seed;
#ifdef LOOKS
layout(location = 4) in vec2 streak;
#endif
out vec4 vColour;
out vec2 vLocal;
flat out uint vShape;
flat out float vSeed;
out vec3 vWorld;
const uint SHAPE_FLAT = 0x100u;
#ifdef LOOKS
const uint SHAPE_SPARK = 8u;
const uint SHAPE_JET = 12u;
const uint SHAPE_CLOD = 13u;
const uint SHAPE_CHIP = 14u;
vec3 acrossRibbon(vec3 way) {
vec3 across = cross(way, frame.eye.xyz - positionSize.xyz);
return dot(across, across) > 1e-6 ? normalize(across) : vec3(1.0, 0.0, 0.0);
}
vec3 sparkCorner(float sx, float sy) {
vec3 way = vec3(seed, streak);
vec3 p = positionSize.xyz;
float halfWidth = max(min(positionSize.w, 1.4), 0.8 * distance(frame.eye.xyz, p) / frame.viewport.w);
return p - way * (0.5 - 0.5 * sy) + acrossRibbon(way) * sx * halfWidth;
}
vec3 jetCorner(float sx, float sy) {
vec3 way = vec3(seed, streak) + vec3(0.0, 0.1, 0.0);
float size = positionSize.w;
vec3 end = positionSize.xyz + normalize(way) * size * 0.6;
return end - (way + normalize(way) * size) * (0.5 - 0.5 * sy) + acrossRibbon(way) * sx * size;
}
void lookCorner(float sx, float sy, vec3 right, vec3 up) {
float size = positionSize.w;
if (shape == SHAPE_SPARK || shape == SHAPE_JET) {
vWorld = shape == SHAPE_SPARK ? sparkCorner(sx, sy) : jetCorner(sx, sy);
gl_Position = clipNearer(vWorld, size);
}
if (shape != SHAPE_CLOD && shape != SHAPE_CHIP) return;
float least = 1.1 * distance(frame.eye.xyz, positionSize.xyz) / frame.viewport.w;
vWorld = positionSize.xyz + (right * sx + up * sy) * max(size, least);
gl_Position = clipOf(vWorld);
}
#endif
void main() {
int c = gl_VertexID % 6;
float sx = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
float sy = c == 1 || c == 2 || c == 4 ? 1.0 : -1.0;
vec3 p = positionSize.xyz;
float size = positionSize.w;
vec3 toEye = normalize(frame.eye.xyz - p);
vec3 right = cross(vec3(0.0, 1.0, 0.0), toEye);
right = dot(right, right) > 1e-6 ? normalize(right) : vec3(1.0, 0.0, 0.0);
vec3 up = cross(toEye, right);
float above = p.y - groundAt(p.x, p.z);
if ((shape & SHAPE_FLAT) != 0u) {
vWorld = p + vec3(sx, 0.0, sy) * size;
gl_Position = clipOf(vWorld);
} else {
vWorld = p + (right * sx + up * sy) * size;
gl_Position = clipNearer(vWorld, clearOfGround(sy, size, above, toEye.y));
}
vColour = colour;
vLocal = vec2(sx, sy);
vShape = shape;
vSeed = seed;
#ifdef LOOKS
vSun = vec3(dot(frame.sun.xyz, right), dot(frame.sun.xyz, up), dot(frame.sun.xyz, toEye));
vGround = groundPicture(p);
if (shape == SHAPE_JET) vSeed = colour.b;
lookCorner(sx, sy, right, up);
#endif
}
`;

/** crater.frag */
export const CRATER_FRAG = `${FRAGMENT_GLSL}
uniform sampler2D atlas;
uniform sampler2D normals;
in vec2 vUv;
flat in vec3 vAlphaHeat;
flat in float vGlowAdd;
in vec3 vSunward;
const float MODULATION = 1.6;
vec3 temperature(float kelvin) {
float t = clamp(kelvin, 1000.0, 40000.0) / 100.0;
vec3 c = t <= 66.0
? vec3(1.0, 0.39008157 * log(t) - 0.63184144, 0.0)
: vec3(1.29293619 * pow(t - 60.0, -0.13320476), 1.12989086 * pow(t - 60.0, -0.07551485), 1.0);
if (t > 19.0 && t < 66.0) c.z = 0.54320679 * log(t - 10.0) - 1.19625409;
return clamp(c, 0.0, 1.0) * clamp((kelvin - 300.0) * 0.0005, 0.0, 1.0);
}
float relief(vec3 texel, vec3 sunward) {
vec3 normal = dot(texel, vec3(1.0)) < 0.001 ? vec3(0.0, 0.0, 1.0) : texel * 2.0 - 1.0;
return max(1.0 + dot(normal, sunward), 0.0) / (1.0 + max(sunward.z, 0.0));
}
void main() {
if (classMode()) discard;
vec4 tex = texture(atlas, vUv);
float a = tex.a * tex.a * vAlphaHeat.x;
if (a < 0.003 && vAlphaHeat.y < 300.0) discard;
vec4 scar = texture(normals, vUv);
float brightness = dot(tex.rgb, vec3(0.299, 0.587, 0.114)) * relief(scar.rgb, vSunward);
float glowChannel = scar.a * tex.a;
vec3 hot = temperature(vAlphaHeat.y * glowChannel);
vec3 glow = hot * glowChannel * 12.0 * vAlphaHeat.z + vGlowAdd * dot(hot, vec3(1.0)) * hot * vAlphaHeat.z;
fragColour = vec4(glow, 1.0 - a + a * MODULATION * brightness);
}
`;

/** crater.vert */
export const CRATER_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${GROUND_AT_GLSL}
layout(location = 0) in vec4 shape;
layout(location = 1) in vec4 rect;
layout(location = 2) in vec4 fade;
layout(location = 3) in vec4 heat;
layout(location = 4) in vec4 more;
out vec2 vUv;
flat out vec3 vAlphaHeat;
flat out float vGlowAdd;
out vec3 vSunward;
const int GRID = 8;
const float LIFT = 1.5;
const float CROWDING = 0.3;
vec2 gridCorner(int index) {
const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
int cell = index / 6;
ivec2 c = ivec2(cell % GRID, cell / GRID) + corners[index % 6];
return vec2(c) / float(GRID) * 2.0 - 1.0;
}
vec3 sunward(vec3 n, vec2 turn) {
vec3 sun = frame.sun.xyz;
vec3 t = vec3(n.x, n.y + 1.0, n.z);
vec2 lean = t.xz * (dot(sun, t) / t.y) - sun.xz;
return vec3(-dot(turn, lean), dot(vec2(-turn.y, turn.x), lean), dot(sun, n)) * 2.0 * frame.terrainScale.w;
}
void main() {
vec2 c = gridCorner(gl_VertexID);
vec2 turn = vec2(cos(shape.w), sin(shape.w));
vec2 p = shape.xy + vec2(c.x * turn.x - c.y * turn.y, c.x * turn.y + c.y * turn.x) * shape.z * 0.5;
float life = frame.shots.x - fade.x;
float strength = min(1.0, life / more.x) * fade.y - life * fade.z;
float alpha = clamp(strength, 0.0, fade.w);
float crowd = mix(more.y, more.z, clamp((frame.shots.x - more.w) / more.x, 0.0, 1.0));
float thinned = clamp(strength * (1.0 + crowd), 0.0, fade.w) / (1.0 + CROWDING * crowd);
float hot = heat.x * exp(-0.033 * max(life - heat.z, 0.0) * heat.y);
gl_Position = clipOf(vec3(p.x, groundAt(p.x, p.y) + LIFT, p.y));
vUv = mix(rect.xz, rect.yw, c * 0.5 + 0.5);
vAlphaHeat = life < 0.0 ? vec3(0.0) : vec3(thinned, hot, alpha);
vGlowAdd = heat.w;
ivec2 vertex = ivec2(floor(p / frame.terrainScale.x + 0.5));
vSunward = sunward(normalize(gridNormal(vertex.x, vertex.y, 1)), turn);
}
`;

/** include/water-body.glsl */
export const WATER_BODY_GLSL = `const float SHALLOW_WATER = 22.0;
const float DEEP_WATER = 45.0;
vec3 waterHue(float light) {
vec3 base = frame.waterBase.rgb + 0.05;
return base * light / max(dot(base, LUMA), 0.05);
}
vec3 waterBody(vec3 ground, float depth, float sunlight) {
vec3 shallow = waterHue(0.38);
vec3 deep = mix(waterHue(0.11), vec3(0.02, 0.10, 0.20) * dot(airColour(), LUMA) * 1.8, 0.55);
vec3 body = mix(deep, shallow, exp(-depth / DEEP_WATER)) * (0.55 + 0.45 * sunlight);
return mix(ground, body, 0.72 * (1.0 - exp(-depth / SHALLOW_WATER)));
}
`;

/** edge.frag */
export const EDGE_FRAG = `${FRAGMENT_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
${EDGE_AT_GLSL}
${WATER_BODY_GLSL}
uniform sampler2D mapTexture;
uniform sampler2D groundNormals;
in vec2 vWorld;
in float vHeight;
vec3 edgeNormal(vec2 world) {
vec2 size = vec2(textureSize(groundNormals, 0));
vec2 s = mirroredOnMap(world);
vec2 xz = texture(groundNormals, (s / frame.terrainScale.x + 0.5) / size).xy;
vec2 flip = mix(vec2(1.0), vec2(-1.0), greaterThan(outsideMap(world), vec2(0.0)));
vec2 n = xz * flip;
return vec3(n.x, sqrt(max(1.0 - dot(n, n), 0.0)), n.y);
}
const float BEYOND_FADE = 1500.0;
const float BEYOND_BORDER = 40.0;
const float BEYOND_DARK = 0.55;
const float BEYOND_AIR = 0.34;
vec3 underSea(vec3 ground, float depth, float light) {
if (!look(LOOK_WATER) || frame.water.w < 0.5 || depth <= 0.0) return ground;
return waterBody(ground, depth, light);
}
vec3 beyond(vec3 minimap, vec3 soft, vec3 normal, vec3 around) {
float off = length(outsideMap(vWorld));
float far = 1.0 - exp(-off / BEYOND_FADE);
vec3 ground = mix(minimap, soft, smoothstep(0.0, 0.5, far));
vec3 grey = mix(vec3(dot(ground, LUMA)), ground, 0.75 - 0.35 * far);
float light = clamp(dot(normal, frame.sun.xyz), 0.0, 1.0);
vec3 lit = grey * (0.35 + 0.65 * light);
float border = mix(1.0, BEYOND_DARK, smoothstep(0.0, BEYOND_BORDER, off));
vec3 end = mix(airColour() * BEYOND_AIR, around, frame.outside.w);
return hazed(mix(underSea(lit * border, -vHeight, light), end, far), vec3(vWorld.x, vHeight, vWorld.y));
}
void main() {
vec2 uv = mirroredOnMap(vWorld) / mapSize();
vec3 minimap = texture(mapTexture, uv).rgb;
vec3 soft = texture(mapTexture, uv, 4.0).rgb;
vec3 normal = edgeNormal(vWorld);
float alpha = edgeAlpha(vWorld);
if (classMode() || alpha <= 0.0) discard;
vec3 p = vec3(vWorld.x, vHeight, vWorld.y);
vec3 around = skyAt(normalize(p - frame.eye.xyz));
if (look(LOOK_BEYOND)) {
fragColour = vec4(mix(around, beyond(minimap, soft, normal, around), alpha), 1.0);
return;
}
float luma = dot(minimap, LUMA);
vec3 dimmed = minimap - (luma - min(1.0, luma * float(SCENE_EDGE_BRIGHTNESS)));
vec3 lit = clamp(dimmed * (dot(normal, frame.sun.xyz) * 0.5 + 1.0), vec3(0.0), vec3(1.0));
fragColour = vec4(mix(around, hazed(groundTone(lit), p), alpha), 1.0);
}
`;

/** edge.vert */
export const EDGE_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
${EDGE_AT_GLSL}
out vec2 vWorld;
out float vHeight;
ivec2 copyOffset(int k) {
int i = k >= 4 ? k + 1 : k;
return ivec2(i % 3, i / 3) - 1;
}
float copyAxis(float t, int offset, float size) {
float out_ = t * size * float(SCENE_EDGE_BAND);
if (offset < 0) return -out_;
if (offset > 0) return size + out_;
return t * size;
}
vec3 copyVertex(int copy, int quad, ivec2 corner) {
int n = SCENE_EDGE_CELLS;
ivec2 cell = ivec2(quad % n, quad / n);
ivec2 offset = copyOffset(copy);
bool seam = (offset.y == 0 && cell.x == 0) || (offset.x == 0 && cell.y == 0);
vec2 t = vec2(cell + (seam ? ivec2(0) : corner)) / float(n);
vec2 size = mapSize();
vec2 world = vec2(copyAxis(t.x, offset.x, size.x), copyAxis(t.y, offset.y, size.y));
return vec3(world.x, extendedHeight(world), world.y);
}
vec2 alongEdge(float p, float across, bool alongX) {
return alongX ? vec2(p, across) : vec2(across, p);
}
float gridHeight(float p, vec2 size, float deep, float v, bool far, bool alongX) {
float cell = size.x / float(SCENE_EDGE_CELLS);
float start = floor(p / cell) * cell;
float u = (p - start) / cell;
float near = far ? size.y + deep : -deep;
float next = far ? size.y + 2.0 * deep : -2.0 * deep;
float h10 = extendedHeight(alongEdge(start + cell, near, alongX));
float h01 = extendedHeight(alongEdge(start, next, alongX));
if (u + v < 1.0) {
float h00 = extendedHeight(alongEdge(start, near, alongX));
return h00 + u * (h10 - h00) + v * (h01 - h00);
}
float h11 = extendedHeight(alongEdge(start + cell, next, alongX));
return h11 + (1.0 - u) * (h01 - h11) + (1.0 - v) * (h10 - h11);
}
vec3 seamVertex(int quad, ivec2 corner) {
ivec2 squares = ivec2(frame.terrain.xy) - 1;
bool alongX = quad / 2 < 2 * squares.x;
int square = alongX ? quad / 2 : quad / 2 - 2 * squares.x;
int count = alongX ? squares.x : squares.y;
vec2 size = alongX ? mapSize() : mapSize().yx;
bool far = square / count == 1;
float s = frame.terrainScale.x;
int step_ = square % count + corner.x;
float p = float(step_) * s;
int row = quad % 2 + corner.y;
if (row == 2) {
float deep = size.y * float(SCENE_EDGE_BAND) / float(SCENE_EDGE_CELLS);
float overlap = step_ == 0 || step_ == count ? 0.0 : float(SCENE_SEAM_OVERLAP);
vec2 world = alongEdge(p, far ? size.y + deep + overlap : -deep - overlap, alongX);
return vec3(world.x, gridHeight(p, size, deep, overlap / deep, far, alongX) - overlap / 8.0, world.y);
}
float under = row == 0 ? s : 0.0;
vec2 world = alongEdge(p, far ? size.y - under : under, alongX);
return vec3(world.x, terrainAt(world.x, world.y) - 0.5 * under, world.y);
}
void main() {
const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
ivec2 corner = corners[gl_VertexID % 6];
int quad = gl_VertexID / 6;
int cells = SCENE_EDGE_CELLS * SCENE_EDGE_CELLS;
int copies = SCENE_EDGE_COPIES * cells;
vec3 p = quad < copies ? copyVertex(quad / cells, quad % cells, corner) : seamVertex(quad - copies, corner);
vHeight = p.y;
vWorld = p.xz;
gl_Position = clipOf(p);
}
`;

/** include/view-grid.glsl */
export const VIEW_GRID_GLSL = `uniform usampler2D viewGrid;
const uint GRID_LOS = 1u;
const uint GRID_AIR_LOS = 2u;
const uint GRID_RADAR = 4u;
const uint GRID_SONAR = 8u;
uint gridCell(int i, int j) {
int w = int(frame.view.y);
int h = int(frame.view.z);
return texelFetch(viewGrid, ivec2(clamp(i, 0, w - 1), clamp(j, 0, h - 1)), 0).r;
}
bool inSight(vec3 p) {
if (frame.view.x == 0.0) return true;
ivec2 c = ivec2(floor(p.xz / frame.view.w));
return (gridCell(c.x, c.y) & (GRID_LOS | GRID_AIR_LOS)) != 0u;
}
`;

/** effect.vert */
export const EFFECT_VERT = `${VERTEX_GLSL}
${SHOT_VERTEX_GLSL}
${VIEW_GRID_GLSL}
${NEARER_GLSL}
layout(location = 0) in vec4 positionFrame;
layout(location = 1) in vec4 endRadius;
layout(location = 2) in uvec3 typeKindWeapon;
layout(location = 3) in float duration;
const uint EXPLOSION = 1u;
const uint FIRED = 2u;
const uint BEAM = 3u;
float lifetime(uint type_, float radius) {
if (type_ == EXPLOSION) return clamp(8.0 + radius / 12.0, 8.0, 30.0);
if (type_ == BEAM) return duration + 3.0;
return 3.0;
}
void flashCorner(vec3 p, float size, int c) {
discCorner(p, size, c);
vec2 corner = squareCorner(c);
float nearer = clearOfGround(corner.y, size * 0.5, 0.0, normalize(frame.eye.xyz - p).y);
gl_Position = clipNearer(facingCorner(p, size, corner), nearer);
}
void main() {
uint type_ = typeKindWeapon.x;
uint kind = typeKindWeapon.y;
uint weapon = typeKindWeapon.z;
float radius = endRadius.w;
float age = frame.shots.x - positionFrame.w;
float life = lifetime(type_, radius);
vClass = CLASS_EFFECT;
vRound = 0u;
bool flash = type_ == EXPLOSION || type_ == FIRED;
vec3 p = positionFrame.xyz;
if (type_ == EXPLOSION && look(LOOK_BLASTS)) {
hide();
return;
}
if (type_ == 0u || age < 0.0 || age > life || (flash && weaponHarmless(weapon)) || !inSight(p)) {
hide();
return;
}
float fade = 1.0 - age / life;
if (type_ == BEAM) {
lightningCorner(p, endRadius.xyz, gl_InstanceID, weaponColour(weapon, kind) * fade * fade, gl_VertexID);
return;
}
float size = 6.0;
vec3 colour = vec3(1.0, 0.9, 0.6);
if (type_ == EXPLOSION) {
size = max(radius, 6.0) * (0.35 + 0.65 * sqrt(age / life)) * 2.0;
colour = mix(vec3(1.0, 0.5, 0.15), vec3(1.0, 0.95, 0.8), fade);
}
flashCorner(p, visibleWidth(size, p, type_ == EXPLOSION ? 5.0 : 3.0), gl_VertexID);
vRound = type_ == EXPLOSION && effect(FX_EXPLOSION_SHAPES) ? SHAPED : ROUND;
vColour = vec4(colour, fade);
if (type_ == FIRED && look(LOOK_SHOTS)) {
flashCorner(p, visibleWidth(24.0 + 14.0 * min(weaponSize(weapon).x, 6.0), p, 11.0), gl_VertexID);
vRound = HALO;
vColour = vec4(2.4, 1.8, 1.0, fade);
}
}
`;

/** fire.frag */
export const FIRE_FRAG = `${FRAGMENT_GLSL}
${NOISE_GLSL}
flat in vec4 vColour;
in vec2 vLocal;
flat in vec3 vLook;
const float SMOKE = 0.0;
const float FLAME = 1.0;
const float EMBER = 2.0;
vec2 flame(vec2 local, float seed, float t) {
float stage = floor(seed * 6.0) + t;
float grown = smoothstep(0.0, 1.0, stage) * (1.0 - smoothstep(4.0, 5.6, stage));
vec2 place = local * 2.2 + seed * 97.0 + t;
float billow = noise(place);
float ragged = length(local) + 0.9 * (billow - 0.5);
float ball = 1.0 - smoothstep(0.3 * grown, 0.15 + 0.5 * grown, ragged);
float thread = 1.0 - abs(2.0 * noise(place * 2.8 + 1.6 * billow) - 1.0);
float bright = thread * thread;
return vec2(0.35 + 0.45 * bright, ball * (0.3 + 0.35 * bright));
}
float smoke(vec2 local, float seed) {
float r = length(local);
float mottle = noise(local * 3.0 + seed * 97.0);
return 0.47 * (1.0 - smoothstep(0.35, 0.95, r)) * (0.5 + mottle);
}
void main() {
float kind = vLook.x;
vec3 colour = vColour.rgb;
float a = vColour.a;
if (kind == EMBER) {
float r2 = dot(vLocal, vLocal);
float core = exp(-4.0 * r2);
colour = mix(colour, vec3(1.0, 0.95, 0.7), core * 0.5);
a *= core + 0.4 * exp(-1.6 * r2);
} else if (kind == FLAME) {
vec2 texel = flame(vLocal, vLook.y, vLook.z);
a *= texel.y;
colour *= texel.x * vec3(1.0, 0.93, 0.79) + 0.6 * texel.x * texel.x;
} else {
a *= smoke(vLocal, vLook.y);
colour *= 0.56;
}
if (a < 0.004) discard;
if (frame.mode.x == 1u) {
if (kind == SMOKE || a < 0.25) discard;
fragColour = vec4(float(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
return;
}
fragColour = vec4(colour * a, a);
}
`;

/** fire.vert */
export const FIRE_VERT = `${VERTEX_GLSL}
${VIEW_GRID_GLSL}
layout(location = 0) in vec4 positionBorn;
layout(location = 1) in vec4 velocityLife;
layout(location = 2) in vec4 particle;
layout(location = 3) in vec4 colour;
flat out vec4 vColour;
out vec2 vLocal;
flat out vec3 vLook;
const float SMOKE = 0.0;
const float FLAME = 1.0;
const float EMBER = 2.0;
const float TRAIL = 3.0;
const float FLAME_REACH = 0.45;
vec3 placeAt(float age, float t) {
vec3 at = positionBorn.xyz + velocityLife.xyz * (1.0 - exp(-0.1 * age)) * 10.0;
float sway = 3.5 * t;
float pace = 0.11;
if (particle.y == FLAME) {
at.y += 8.5 * t * t;
sway = mix(0.5, 2.5, t);
} else if (particle.y == SMOKE) {
at.y += 0.02 * age * age;
} else if (particle.y >= TRAIL) {
at.y += 0.004 * age * age;
} else {
at.y += 0.004 * age * age;
sway = 1.6;
pace = 0.3;
}
float phase = particle.z * 6.283185;
return at + sway * vec3(
sin(age * pace + phase * 2.7),
0.35 * sin(age * pace * 0.65 + phase * 1.7),
cos(age * pace * 0.85 + phase * 3.8)
);
}
float sizeAt(float t) {
if (particle.y == EMBER) return particle.x * (1.0 - 0.45 * t);
if (particle.y > TRAIL) return particle.x * FLAME_REACH;
if (particle.y == TRAIL) return particle.x * (1.0 + 1.05 * t * (1.0 + t)) + 0.11 * t * velocityLife.w;
float size = particle.x * (1.0 + 4.0 * t * (1.0 + 0.6 * t));
return particle.y == FLAME ? size * FLAME_REACH : size;
}
float alphaAt(float age, float t) {
if (particle.y >= TRAIL) return colour.a * (1.0 - smoothstep(0.0, 1.0, t));
float a = colour.a * min(t * 8.0, 1.0) * (1.0 - smoothstep(0.6, 1.0, t));
if (particle.y != EMBER) return a;
return a * (0.55 + 0.45 * sin(age * 0.9 + particle.z * 31.4159));
}
vec3 colourAt(float t) {
if (particle.y <= TRAIL) return colour.rgb;
float cooled = min(t * 4.0, 1.0);
return colour.rgb * (1.0 - t) * (1.0 - t) * mix(vec3(1.0), vec3(1.0, 0.5, 0.6), cooled);
}
void main() {
float age = frame.shots.x - positionBorn.w;
float life = velocityLife.w;
gl_Position = HIDDEN;
vColour = vec4(0.0);
vLocal = vec2(0.0);
vLook = vec3(0.0);
if (age < 0.0 || age >= life) return;
if (particle.w == 1.0 && !inSight(positionBorn.xyz)) return;
float t = age / life;
vec3 at = placeAt(age, t);
int i = gl_VertexID;
float sx = i == 2 || i == 4 || i == 5 ? 1.0 : -1.0;
float sy = i == 1 || i == 2 || i == 4 ? 1.0 : -1.0;
vec3 toEye = normalize(frame.eye.xyz - at);
vec3 right = cross(vec3(0.0, 1.0, 0.0), toEye);
right = dot(right, right) > 1e-6 ? normalize(right) : vec3(1.0, 0.0, 0.0);
vec3 up = cross(toEye, right);
float turn = fract(particle.z * 61.7) * 6.283185 + age * (particle.z - 0.5) * 0.016;
float c = cos(turn);
float s = sin(turn);
vec3 off = right * (sx * c - sy * s) + up * (sx * s + sy * c);
gl_Position = clipOf(at + off * sizeAt(t));
vColour = vec4(colourAt(t), alphaAt(age, t));
vLocal = vec2(sx, sy);
vLook = vec3(particle.y >= TRAIL ? particle.y - TRAIL : particle.y, particle.z, t);
}
`;

/** fog-fold.frag */
export const FOG_FOLD_FRAG = `${PRECISION_GLSL}
out vec4 fragColour;
uniform usampler2D grid;
uniform sampler2D shown;
uniform float carried;
const float PER_CELL = float(SCENE_FOG_TEXELS_PER_CELL);
const uint FOLD_LOS = 1u;
const uint RADAR_OR_SONAR = 12u;
vec2 cell(ivec2 c) {
ivec2 size = textureSize(grid, 0);
uint bits = texelFetch(grid, clamp(c, ivec2(0), size - 1), 0).r;
return vec2((bits & FOLD_LOS) != 0u ? 1.0 : 0.0, (bits & RADAR_OR_SONAR) != 0u ? 1.0 : 0.0);
}
vec4 bspline(float f) {
float g = 1.0 - f;
return vec4(g * g * g, 3.0 * f * f * f - 6.0 * f * f + 4.0, -3.0 * f * f * f + 3.0 * f * f + 3.0 * f + 1.0, f * f * f) / 6.0;
}
void main() {
ivec2 id = ivec2(gl_FragCoord.xy);
vec4 before = texelFetch(shown, id, 0);
vec2 s = (vec2(id) + 0.5) / PER_CELL - 0.5;
ivec2 first = ivec2(floor(s)) - 1;
vec4 wx = bspline(fract(s.x));
vec4 wy = bspline(fract(s.y));
vec2 sum = vec2(0.0);
for (int j = 0; j < 4; j++)
for (int i = 0; i < 4; i++) sum += wx[i] * wy[j] * cell(first + ivec2(i, j));
fragColour = vec4(mix(before.rg, before.ba, carried), sum);
}
`;

/** full-screen.vert */
export const FULL_SCREEN_VERT = `${PRECISION_GLSL}
void main() {
const vec2 corners[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
gl_Position = vec4(corners[gl_VertexID], 0.0, 1.0);
}
`;

/** glow.frag */
export const GLOW_FRAG = `${FRAGMENT_GLSL}
${NOISE_GLSL}
in vec4 vColour;
in vec2 vLocal;
flat in uint vClass;
flat in uint vRound;
in vec3 vPlace;
const uint SHAPED = 2u;
const uint FLAME = 3u;
const uint GLOW = 4u;
const uint SMOKE = 5u;
const uint BUBBLE = 6u;
const uint HALO = 8u;
const uint BLAZE = 9u;
const uint COMET = 10u;
const uint WAKE = 15u;
const uint LIGHTNING = 11u;
const uint STREAK = 12u;
const uint SHELL = 13u;
const uint SHELL_GLOW = 14u;
vec3 flameGlow(vec2 local, vec3 root, vec3 tail) {
float t = 1.0 - local.y;
float d = min(abs(local.x) / (mix(1.0, 0.35, smoothstep(0.15, 0.8, t)) * smoothstep(-0.15, 0.15, t)), 1.0);
vec3 colour = mix(root, tail, smoothstep(0.0, 0.7, t));
float blob = (1.0 - d * d) * (1.0 - d * d) * smoothstep(-0.03, 0.15, t);
return colour * 2.0 * blob * (1.0 - smoothstep(0.55, 1.0, t));
}
const vec3 WAKE_ROOT = vec3(0.70, 0.95, 1.25);
const vec3 WAKE_TAIL = vec3(0.16, 0.34, 0.68);
vec3 wakeGlow(vec2 local, float seed) {
float t = 1.0 - local.y;
float uneven = noise(vec2(14.0 * t + seed, 1.3 * local.x + seed)) - 0.5;
float d = min(abs(local.x + 0.5 * uneven) / mix(0.9, 0.35, t), 1.0);
float blob = (1.0 - d * d) * (1.0 - d * d) * (1.0 + uneven);
return mix(WAKE_ROOT, WAKE_TAIL, smoothstep(0.0, 0.8, t)) * blob * (1.0 - smoothstep(0.35, 1.0, t)) * smoothstep(0.0, 0.08, t);
}
vec3 thrusterGlow(float d, vec3 light) {
float g = 1.0 - d;
return light * 1.1 * 0.3 * g * g;
}
vec4 smokeColour(vec2 local, vec4 colour) {
float a = colour.a * (1.0 - smoothstep(0.2, 1.0, abs(local.x)));
return vec4(colour.rgb * a, a);
}
#ifdef LOOKS
vec4 trailSmoke() {
vec3 at = vPlace / 9.0;
float n = noise(at.xz + at.y * 0.7) * 0.6 + noise(at.xz * 2.3 - at.y * 1.6) * 0.4;
float d = abs(vLocal.x) + 0.7 * (n - 0.5);
float thick = 1.0 - smoothstep(0.2, 0.9, d);
float round_ = 0.55 + 0.45 * n - 0.35 * vLocal.x * sign(frame.sun.x);
vec3 tone = mix(0.22, 0.8, vColour.r) * (frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(round_, 0.0));
float a = vColour.a * thick;
return vec4(tone * a, a);
}
vec3 streakColour(float d, vec3 colour) {
float near = 1.0 - d;
return colour * near * near * (0.4 + 0.5 * near * near);
}
bool lookRound(float d) {
if (vRound == STREAK) fragColour = vec4(streakColour(d, vColour.rgb), 0.0);
else if (vRound == HALO) fragColour = vec4(vColour.rgb * (vColour.a * pow(1.0 - d, 2.2)), 0.0);
else if (vRound == SMOKE && look(LOOK_SMOKE)) fragColour = trailSmoke();
else return false;
return true;
}
#endif
vec4 bubbleColour(float d, float alpha) {
float rim = smoothstep(0.65, 0.9, d) * (1.0 - smoothstep(0.9, 1.0, d));
float a = alpha * (0.25 * rim + 0.08);
return vec4(vec3(0.8, 0.9, 1.0) * a * 1.2, a);
}
float cometDistance(vec2 local, float perTail) {
float behind = max(-local.y * perTail, 0.0);
return length(vec2(local.x * (1.0 + behind * (1.0 - perTail)), max(local.y, behind)));
}
vec4 cometColour(float d, vec3 colour) {
float edge = 1.0 - d * d;
float core = 1.0 - smoothstep(0.0, 0.5, d);
return vec4(mix(colour * 1.2, vec3(1.6), core * 0.8), 0.6) * edge * edge;
}
vec4 shellTrail(vec2 at, vec3 place) {
if (place.x <= 0.0) return vec4(0.0);
float t = clamp(-at.y / place.x, 0.0, 1.0);
float across = max(1.0 - length(vec2(at.x / (place.y * (1.0 - 0.8 * t)), 4.0 * max(at.y, 0.0))), 0.0);
float glow = smoothstep(0.0, 0.5, across) * (1.0 - t * t);
float heat = smoothstep(0.1, 0.55, across * (1.0 - t));
return vec4(mix(vec3(1.1, 0.42, 0.1), vec3(1.8, 1.45, 0.7), heat) * glow, 0.85 * glow);
}
const float SHELL_REACH = 1.11;
vec4 shellColour(vec2 at, vec4 colour, vec3 place) {
vec4 trail = shellTrail(at, place);
float away = length(vec2(at.x * (1.0 + 0.3 * max(-at.y, 0.0)), at.y * (1.0 + 2.0 * max(at.y, 0.0))));
if (away > SHELL_REACH) return trail;
float seed = colour.a * 97.0;
float run = mod(frame.shots.x, 64.0) * 1.7;
float grain = 0.5 * noise(at * vec2(9.0, 8.0) + vec2(seed, run)) + 0.5 * noise(at * vec2(23.0, 17.0) + vec2(-seed, 2.3 * run));
float d = away + mix(0.3, 0.85, place.z) * (grain - 0.5);
float body = 1.0 - smoothstep(0.33, 0.68, d);
float core = 1.0 - smoothstep(0.1, 0.52, d);
vec3 hot = min(colour.rgb + 0.4, vec3(1.0)) * 2.0;
return vec4(mix(colour.rgb * 1.3, hot, core) * body + trail.rgb, max(0.85 * body, trail.a));
}
float hash(float x) {
return fract(sin(x * 12.9898) * 43758.5453);
}
float jagged(float y) {
return mix(hash(floor(y)), hash(floor(y) + 1.0), fract(y)) * 2.0 - 1.0;
}
vec3 lightningColour(vec2 local, vec4 colour) {
float along = fract(local.y);
float place = floor(local.y) * 61.0;
float ends = min(8.0 * min(along, 1.0 - along), 1.0);
float bend = 0.4 * jagged(place + along * 13.0) + 0.2 * jagged(place + 5000.0 + along * 37.0);
float away = abs(local.x - bend * ends);
float body = 1.0 - smoothstep(0.3 * colour.a, 1.6 * colour.a, away);
float glow = max(1.0 - 2.6 * away, 0.0);
float core = 1.0 - smoothstep(0.0, 0.9 * colour.a, away);
float hottest = max(colour.r, max(colour.g, colour.b));
return colour.rgb * body + 0.6 * hottest * core + colour.rgb * 0.35 * glow * glow * ends;
}
vec3 fireColour(float heat) {
return vec3(1.4 * smoothstep(0.0, 0.5, heat), 1.1 * smoothstep(0.0, 0.9, heat), 0.03 + 0.8 * smoothstep(0.7, 1.3, heat));
}
float threads(vec2 at, vec2 run, float seed) {
if (!effect(FX_FINE_FIRE)) return 0.25 + 0.5 * noise(at * vec2(4.6, 2.7) - 1.4 * run + seed * 97.0);
return 0.6 * noise(at * vec2(3.2, 1.9) - run + seed * 97.0) + 0.4 * noise(at * vec2(8.5, 4.8) - 2.4 * run + seed * 31.0);
}
const float LOW_BLAZE_END = 0.88;
const vec3 SOOT = vec3(0.045, 0.04, 0.038);
vec4 blazeColour(vec2 at, float t, float seed) {
float n = threads(at, vec2(0.0, 5.0 * t), seed);
float narrow = 1.0 + 0.7 * t * max(at.y, 0.0);
float away = length(vec2(at.x * narrow, at.y)) + mix(0.5, 1.5, min(2.0 * t, 1.0)) * (n - 0.5);
float thick = (1.0 - smoothstep(0.2, 0.85, away)) * (1.0 - smoothstep(0.65, 0.88, length(at)));
float heat = (0.35 + 0.65 * thick) * mix(1.5, 0.22, t * (2.2 - 1.2 * t));
float smoky = smoothstep(0.42, 0.75, t + 0.5 * (n - 0.5));
float end = effect(FX_FINE_FIRE) ? 1.0 : LOW_BLAZE_END;
float cover = thick * mix(0.82, 0.5, smoky) * (1.0 - smoothstep(0.7, end, t));
return vec4(mix(fireColour(heat), SOOT, smoky) * cover, cover);
}
vec3 shapedGlow(float d, vec3 colour, float fade) {
float core = pow(max(1.0 - d / max(fade, 0.15), 0.0), 2.0);
float ring = smoothstep(0.55, 0.85, d) * (1.0 - smoothstep(0.85, 1.0, d));
float fill = (1.0 - d * d) * 0.35;
return (vec3(1.0, 0.95, 0.85) * core + colour * (ring * 0.9 + fill)) * fade;
}
void main() {
float d = abs(vLocal.x);
bool disc = vRound == 1u || vRound == SHAPED || vRound == GLOW || vRound == BUBBLE || vRound == BLAZE || vRound == SHELL_GLOW || vRound == HALO;
if (disc) d = length(vec2(vLocal.x, vLocal.y * 2.0 - 1.0));
bool comet = vRound == COMET || vRound == STREAK;
if (comet) d = cometDistance(vLocal, vColour.a);
bool shell = vRound == SHELL;
if (shell) d = 1.4 * length(vec2(vLocal.x, vLocal.y * (vLocal.y > 0.0 ? 1.8 : 1.0)));
if (d > 1.0 && !shell) discard;
float glow = (1.0 - d * d) * (comet || shell ? 1.0 : vColour.a);
bool trail = vRound == SMOKE || vRound == BUBBLE || vRound == GLOW || vRound == SHELL_GLOW || vRound == HALO || vRound == STREAK;
if (classMode()) {
if (glow < 0.25 || trail) discard;
fragColour = vec4(float(vClass) / 255.0, 0.0, 0.0, 1.0);
return;
}
#ifdef LOOKS
if (lookRound(d)) return;
#endif
if (vRound == LIGHTNING) {
fragColour = vec4(lightningColour(vLocal, vColour), 0.0);
return;
}
if (vRound == COMET) {
fragColour = cometColour(d, vColour.rgb);
return;
}
if (shell) {
fragColour = shellColour(vLocal, vColour, vPlace);
return;
}
if (vRound == SHELL_GLOW) {
fragColour = vec4(vColour.rgb * (1.0 - d) * (1.0 - d), 0.0);
return;
}
if (vRound == SMOKE) {
fragColour = smokeColour(vLocal, vColour);
return;
}
if (vRound == BUBBLE) {
fragColour = bubbleColour(d, vColour.a);
return;
}
if (vRound == GLOW) {
fragColour = vec4(thrusterGlow(d, vColour.rgb), 0.0);
return;
}
if (vRound == BLAZE) {
fragColour = blazeColour(0.88 * (vLocal * vec2(1.0, 2.0) - vec2(0.0, 1.0)), vColour.x, vColour.y);
return;
}
if (vRound == SHAPED) {
fragColour = vec4(shapedGlow(d, vColour.rgb, vColour.a), 0.0);
return;
}
if (vRound == WAKE) {
fragColour = vec4(wakeGlow(vLocal, vColour.x) * vColour.y, 0.0);
return;
}
if (vRound == FLAME) {
fragColour = vec4(flameGlow(vLocal, vColour.rgb, vPlace), 0.0);
return;
}
fragColour = vec4(vColour.rgb * glow, 0.0);
}
`;

/** ground-blob.frag */
export const GROUND_BLOB_FRAG = `${FRAGMENT_GLSL}
in vec2 vAt;
flat in vec4 vShape;
void main() {
if (classMode()) discard;
float round = min(vShape.x, vShape.y) * 0.7;
float beyond = length(max(abs(vAt) - vShape.xy + round, vec2(0.0))) - round;
float near = max(1.0 - max(beyond, 0.0) / vShape.z, 0.0);
fragColour = vec4(0.0, 0.0, 0.0, vShape.w * near * near);
}
`;

/** include/plate-at.glsl */
export const PLATE_AT_GLSL = `const float PLATE_LIFT = 1.0;
vec2 plateCorner(int index, int cells) {
const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
int cell = index / 6;
return vec2(ivec2(cell % cells, cell / cells) + corners[index % 6]) / float(cells) * 2.0 - 1.0;
}
vec4 plateAt(vec3 place, vec4 sides, vec2 corner) {
vec2 offset = corner * sides.zw;
vec2 p = place.xz + sides.xy * offset.x + vec2(-sides.y, sides.x) * offset.y;
float height = max(terrainAt(p.x, p.y), min(place.y, 0.0));
return clipOf(vec3(p.x, height + PLATE_LIFT, p.y));
}
`;

/** ground-blob.vert */
export const GROUND_BLOB_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
${PLATE_AT_GLSL}
layout(location = 0) in vec4 place;
layout(location = 1) in vec4 sides;
layout(location = 2) in vec4 shape;
out vec2 vAt;
flat out vec4 vShape;
void main() {
vec2 corner = plateCorner(gl_VertexID, SCENE_PLATE_CELLS);
gl_Position = plateAt(place.xyz, sides, corner);
vAt = corner * sides.zw;
float height = shape.w;
float sunk = terrainAt(place.x, place.z) - place.y;
vShape = vec4(shape.xyz, place.w * (1.0 - smoothstep(height * 0.4, height * 0.8, sunk)));
}
`;

/** ground-contact.frag */
export const GROUND_CONTACT_FRAG = `${FRAGMENT_GLSL}
${NOISE_GLSL}
uniform sampler2D contacts;
uniform sampler2D groundPicture;
in vec2 vWorld;
flat in int vContact;
flat in float vStrength;
const int CONTACT_TEXELS = 5;
const vec3 EARTH = vec3(1.16, 0.98, 0.78);
const float EARTHY = 0.45;
const float SOILED = 0.78;
const float PICTURE_LEVEL = 2.0;
vec4 contactTexel(int contact, int texel) {
return tableTexel(contacts, contact * CONTACT_TEXELS + texel);
}
vec3 soil(vec2 world) {
vec3 ground = max(textureLod(groundPicture, world / mapSize(), PICTURE_LEVEL).rgb, vec3(0.02));
return min(SOILED * mix(ground, dot(ground, LUMA) * EARTH, EARTHY) / ground, vec3(1.4));
}
float dirt(int contact, vec2 world, float ragged) {
vec4 place = contactTexel(contact, 0);
vec2 side = contactTexel(contact, 1).xy;
vec3 shape = contactTexel(contact, 2).xyz;
vec2 off = world - place.xz;
vec2 at = vec2(dot(off, side), dot(off, vec2(-side.y, side.x)));
float round_ = min(min(shape.x, shape.y) * 0.6, 20.0);
vec2 corner = max(abs(at) - shape.xy + round_, vec2(0.0));
float beyond = max(length(corner) - round_, 0.0) / shape.z;
return place.w * (1.0 - smoothstep(0.0, 0.85, beyond + 1.1 * (ragged - 0.45))) * (1.0 - smoothstep(0.8, 1.0, beyond));
}
bool covered(float much, float ragged) {
for (int i = 0; i < 8; i++) {
float other = contactTexel(vContact, 3 + i / 4)[i % 4];
if (other < 0.0) return false;
float theirs = dirt(int(other), vWorld, ragged);
if (theirs > much || (theirs == much && int(other) < vContact)) return true;
}
return false;
}
void main() {
float ragged = 0.55 * noise(vWorld * 0.13) + 0.45 * noise(vWorld * 0.37);
float much = dirt(vContact, vWorld, ragged);
if (classMode() || much < 0.02 || covered(much, ragged)) discard;
fragColour = vec4(0.5 * mix(vec3(1.0), soil(vWorld), much * vStrength), 1.0);
}
`;

/** ground-contact.vert */
export const GROUND_CONTACT_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
${PLATE_AT_GLSL}
layout(location = 0) in vec4 place;
layout(location = 1) in vec4 sides;
out vec2 vWorld;
flat out int vContact;
flat out float vStrength;
void main() {
vec2 corner = plateCorner(gl_VertexID, SCENE_PLATE_CELLS);
vec2 at = corner * sides.zw;
gl_Position = plateAt(place.xyz, sides, corner);
vWorld = place.xz + sides.xy * at.x + vec2(-sides.y, sides.x) * at.y;
vContact = gl_InstanceID;
vStrength = 1.0 - smoothstep(6.0, 16.0, abs(place.y - terrainAt(place.x, place.z)));
}
`;

/** include/ground-block.glsl */
export const GROUND_BLOCK_GLSL = `layout(std140) uniform Ground {
uvec4 flags;
uvec4 flips;
vec4 pages;
vec4 splatScales;
vec4 splatMults;
vec4 ambient;
vec4 diffuse;
vec4 specular;
uvec4 specularTex;
} ground;
`;

/** include/soft-noise.glsl */
export const SOFT_NOISE_GLSL = `float hash(vec2 p) {
uvec2 q = uvec2(ivec2(p) + 32768);
uint h = q.x * 374761393u + q.y * 668265263u;
h = (h ^ (h >> 13u)) * 1274126177u;
return float((h ^ (h >> 16u)) & 0xffffu) / 65535.0;
}
float softNoise(vec2 p) {
vec2 i = floor(p);
vec2 f = fract(p);
vec2 u = f * f * (3.0 - 2.0 * f);
return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y) * 2.0 - 1.0;
}
`;

/** include/matters.glsl */
export const MATTERS_GLSL = `const int SAND = 0;
const int GRAVEL = 1;
const int GRASS = 2;
const int ROCK = 3;
const int SNOW = 4;
const int EARTH = 5;
const float BENT = 110.0;
`;

/** ground-matter-map.frag */
export const GROUND_MATTER_MAP_FRAG = `${SHARED_GLSL}
${GROUND_BLOCK_GLSL}
${SOFT_NOISE_GLSL}
${MATTERS_GLSL}
uniform sampler2D mapTexture;
uniform sampler2D distribution;
uniform sampler2DArray splatNormals;
uniform sampler2D groundNormals;
in vec2 vUv;
layout(location = 0) out vec4 first;
layout(location = 1) out vec4 second;
float steepness(vec2 uv) {
vec2 xz = textureLod(groundNormals, uv, 0.0).xy;
return length(xz) / max(sqrt(max(1.0 - dot(xz, xz), 0.0)), 0.05);
}
const vec2 OWN = vec2(0.03, 0.11);
const float LEFT = 0.5;
const float LAST_LEVEL = 99.0;
float besideOwn(vec2 uv) {
if (ground.flags.y == 0u) return 1.0;
vec2 place = ground.flips.x == 1u ? vec2(uv.x, 1.0 - uv.y) : uv;
vec4 cofac = textureLod(distribution, place, 0.0) * ground.splatMults;
float rough = 0.0;
for (int i = 0; i < 4; i++) {
vec3 mean = textureLod(splatNormals, vec3(0.0, 0.0, i), LAST_LEVEL).xyz * 2.0 - 1.0;
rough += cofac[i] * max(1.0 - length(mean), 0.0);
}
return mix(1.0, LEFT, smoothstep(OWN.x, OWN.y, rough));
}
float[6] matterShares(vec2 uv, vec2 world, float slope) {
vec3 c = textureLod(mapTexture, uv, 1.0).rgb;
float top = max(max(c.r, max(c.g, c.b)), 0.02);
float saturation = (top - min(c.r, min(c.g, c.b))) / top;
float bright = dot(c, LUMA);
float steep = smoothstep(0.3, 0.65, slope);
float green = smoothstep(-0.1, 0.03, (c.g - c.r) / top) * smoothstep(0.02, 0.15, (c.g - c.b) / top) * smoothstep(0.25, 0.42, saturation);
float pale = smoothstep(0.45, 0.62, bright) * (1.0 - smoothstep(0.12, 0.25, saturation)) * smoothstep(-0.1, -0.03, (c.b - c.r) / top);
float shaded = smoothstep(0.36, 0.5, bright) * (1.0 - smoothstep(0.05, 0.1, saturation));
float white = max(pale, shaded);
float warm = smoothstep(0.2, 0.32, (c.r - c.b) / top) * smoothstep(0.26, 0.38, bright) * (1.0 - green);
vec2 turned = vec2(world.x * 0.6 + world.y * 0.8, world.y * 0.6 - world.x * 0.8);
float patches = 0.6 * softNoise(turned / 340.0) + 0.4 * softNoise(world / 130.0);
float stony = 0.85 * smoothstep(0.12, 0.4, patches);
float soft = min(green + white + warm, 1.0) * (1.0 - steep);
float bare = max(1.0 - soft, 0.0);
float rough = max(steep, 1.0 - smoothstep(-0.3, 0.0, patches));
float shares[6];
shares[SAND] = warm * (1.0 - steep) * (1.0 - stony);
shares[GRASS] = green * (1.0 - steep) * (1.0 - 0.6 * stony);
shares[SNOW] = white * (1.0 - steep) * (1.0 - 0.15 * stony);
shares[ROCK] = bare * rough;
shares[EARTH] = bare * (1.0 - rough) * (1.0 - stony);
shares[GRAVEL] = max(1.0 - shares[SAND] - shares[GRASS] - shares[SNOW] - shares[ROCK] - shares[EARTH], 0.0);
return shares;
}
void main() {
vec2 world = vUv * mapSize();
float shares[6] = matterShares(vUv, world, steepness(vUv));
vec2 far = world / 520.0;
vec2 moved = vec2(softNoise(far), softNoise(far.yx + 71.3)) * 0.5 + 0.5;
first = vec4(shares[SAND], shares[GRAVEL], shares[GRASS], shares[ROCK]);
second = vec4(shares[SNOW], moved, besideOwn(vUv));
}
`;

/** ground-matter-map.vert */
export const GROUND_MATTER_MAP_VERT = `${PRECISION_GLSL}
out vec2 vUv;
void main() {
vUv = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0);
gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** ground-plate.frag */
export const GROUND_PLATE_FRAG = `${FRAGMENT_GLSL}
uniform sampler2D atlas;
in vec2 vUv;
flat in float vAlpha;
void main() {
if (classMode()) discard;
vec4 plate = texture(atlas, vUv);
float glow = max(-0.2, sin(frame.waterFresnel.z * 2.0 / 30.0)) + 1.2;
fragColour = vec4(plate.rgb * glow, plate.a * vAlpha);
}
`;

/** ground-plate.vert */
export const GROUND_PLATE_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
${PLATE_AT_GLSL}
layout(location = 0) in vec4 place;
layout(location = 1) in vec4 sides;
layout(location = 2) in vec4 rect;
out vec2 vUv;
flat out float vAlpha;
void main() {
vec2 corner = plateCorner(gl_VertexID, SCENE_BUILDING_PLATE_CELLS);
gl_Position = plateAt(place.xyz, sides, corner);
vUv = mix(rect.xw, rect.yz, corner * 0.5 + 0.5);
vAlpha = place.w;
}
`;

/** ground-track.frag */
export const GROUND_TRACK_FRAG = `${FRAGMENT_GLSL}
${NOISE_GLSL}
in vec2 vAt;
in vec2 vWorld;
flat in vec4 vShape;
flat in float vStrength;
const float FEET = 1.0;
const vec3 PRESSED = vec3(0.68, 0.65, 0.63);
float feet(vec2 at, float along, float half_, float pixel) {
float step_ = max(half_ * 1.1, 5.0);
float foot = along / step_;
float side = fract(foot * 0.5) >= 0.5 ? 1.0 : -1.0;
vec2 off = vec2(at.x - side * half_ * 0.55, (fract(foot) - 0.5) * step_) / vec2(half_ * 0.22, step_ * 0.38);
return 1.0 - smoothstep(0.7 - pixel / half_, 1.0 + pixel / half_, length(off));
}
float bands(vec2 at, float along, float half_, float pixel) {
float wide = half_ * 0.32;
float off = abs(abs(at.x) - half_ + wide) / wide;
float links = smoothstep(0.2, 0.5, abs(fract(along / 5.0) - 0.5) * 2.0);
return (1.0 - smoothstep(0.65, 1.0, off)) * mix(links, 0.75, smoothstep(0.6, 1.8, pixel));
}
void main() {
float pixel_ = length(fwidth(vAt));
if (classMode()) discard;
float half_ = vShape.x;
float along = vShape.z + vAt.y + vShape.y;
float print = vShape.w == FEET ? feet(vAt, along, half_, pixel_) : bands(vAt, along, half_, pixel_);
float uneven = 0.6 + 0.4 * noise(vWorld * 0.11);
fragColour = vec4(0.5 * mix(vec3(1.0), PRESSED, print * uneven * vStrength), 1.0);
}
`;

/** ground-track.vert */
export const GROUND_TRACK_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
${PLATE_AT_GLSL}
layout(location = 0) in vec4 place;
layout(location = 1) in vec4 sides;
layout(location = 2) in vec4 shape;
out vec2 vAt;
out vec2 vWorld;
flat out vec4 vShape;
flat out float vStrength;
void main() {
vec2 corner = plateCorner(gl_VertexID, SCENE_PLATE_CELLS);
gl_Position = plateAt(place.xyz, sides, corner);
vAt = corner * sides.zw;
vWorld = place.xz + sides.xy * vAt.x + vec2(-sides.y, sides.x) * vAt.y;
vShape = shape;
vStrength = place.w;
}
`;

/** health-bar.frag */
export const HEALTH_BAR_FRAG = `${FRAGMENT_GLSL}
in vec3 vColour;
flat in uint vTeam;
in vec2 vUv;
flat in uint vGlyph;
void main() {
if (vGlyph != 0u) {
uvec2 cell = uvec2(min(vec2(2.0, 4.0), floor(vUv * vec2(3.0, 5.0))));
if (((vGlyph >> (14u - (cell.y * 3u + cell.x))) & 1u) == 0u) discard;
}
fragColour = classMode() ? classColour(CLASS_BAR, vTeam) : vec4(vColour, 1.0);
}
`;

/** health-bar.vert */
export const HEALTH_BAR_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 bar;
layout(location = 1) in vec4 extra;
out vec3 vColour;
flat out uint vTeam;
out vec2 vUv;
flat out uint vGlyph;
const int ORDER[6] = int[6](0, 1, 2, 0, 2, 3);
const float MIN_PIXELS = 16.0;
const float MAX_PIXELS = 80.0;
const float GLYPH_HEIGHT = 2.6;
const float GLYPH_MIN_BAR = 40.0;
const uint FONT[14] = uint[14](
0x7B6Fu, 0x2C97u, 0x73E7u, 0x73CFu, 0x5BC9u, 0x79CFu, 0x79EFu, 0x7249u, 0x7BEFu, 0x7BCFu, 0x54A5u, 0x079Eu,
0x2E92u, 0x7EBFu
);
const float BUILD = 1.0;
const float EMP = 2.0;
const float PARALYSED = 3.0;
const float SHIELD = 4.0;
const float RELOAD = 5.0;
const float STOCKPILE = 6.0;
const vec3 EMPTY[10] = vec3[10](vec3(0.0), vec3(1.0), vec3(0.4, 0.4, 0.67), vec3(0.6, 0.6, 1.0),
vec3(0.15, 0.4, 0.4), vec3(0.03, 0.4, 0.4), vec3(0.6), vec3(0.5, 0.25, 0.0),
vec3(0.0, 1.0, 0.0), vec3(0.75, 0.15, 0.75));
const vec3 FULL[10] = vec3[10](vec3(0.0), vec3(1.0), vec3(0.6, 0.6, 1.0), vec3(0.6, 0.6, 1.0),
vec3(0.3, 0.8, 0.8), vec3(0.05, 0.6, 0.6), vec3(0.8), vec3(1.0, 0.5, 0.0),
vec3(0.85, 1.0, 0.85), vec3(1.0, 0.2, 1.0));
const float DECLINE_SECONDS = 40.0;
uint signOf(float kind) {
if (kind == PARALYSED) return FONT[11];
if (kind == STOCKPILE) return FONT[12];
return kind == RELOAD ? FONT[13] : FONT[10];
}
uint glyphOf(int slot, uint number, float kind) {
if (slot == 0) return signOf(kind);
if (kind == RELOAD) return 0u;
if (slot == 1) return FONT[number % 10u];
return number >= 10u ? FONT[number / 10u % 10u] : 0u;
}
void main() {
int index = gl_VertexID;
vec4 centre = frame.viewProjection * vec4(bar.xyz, 1.0);
float pixels = clamp(extra.x * frame.viewport.w / max(centre.w, 1e-3), MIN_PIXELS, MAX_PIXELS) * frame.ui.x;
float high = max(3.0, frame.viewport.z * 0.6) * frame.ui.x * frame.ui.y;
bool stunned = extra.w == PARALYSED;
bool stocked = extra.w == STOCKPILE;
float value = stocked ? fract(bar.w) : clamp(bar.w, 0.0, 1.0);
float number = stunned ? (bar.w - 1.0) * DECLINE_SECONDS : value * 100.0;
if (stocked) number = min(floor(bar.w), 99.0);
bool isGlyph = index >= 12;
bool fill = index >= 6 && !isGlyph;
int c = ORDER[index % 6];
float u = c == 1 || c == 2 ? 1.0 : 0.0;
float vUp = c >= 2 ? 1.0 : 0.0;
float tall = high * GLYPH_HEIGHT;
bool numbered = pixels >= GLYPH_MIN_BAR;
float down = -extra.z * (numbered && extra.w >= SHIELD ? tall + 2.0 : high + 2.0);
float inset = fill ? 1.0 : 0.0;
float x = -0.5 * pixels + inset + u * (fill ? (pixels - 2.0) * value : pixels);
float y = (vUp - 0.5) * (high - 2.0 * inset) + down;
uint glyph = 0u;
if (isGlyph) {
int slot = (index - 12) / 6;
float wide = tall * 0.62;
x = -0.5 * pixels - 3.0 - wide * float(slot + 1) + u * wide * 0.8;
y = (vUp - 0.5) * tall + down;
bool untold = stunned && bar.w == 1.0;
if (extra.w >= BUILD && numbered && !untold) glyph = glyphOf(slot, uint(number), extra.w);
}
vec2 offset = vec2(x, y) * 2.0 / frame.viewport.xy;
gl_Position = centre.w <= 0.0 || (isGlyph && glyph == 0u) ? HIDDEN : vec4(centre.xy + offset * centre.w, 0.0, centre.w);
vec3 warm = mix(vec3(0.9, 0.1, 0.05), vec3(0.95, 0.85, 0.1), clamp(value * 2.0, 0.0, 1.0));
vec3 colour = mix(warm, vec3(0.15, 0.85, 0.2), clamp(value * 2.0 - 1.0, 0.0, 1.0));
if (extra.w >= BUILD) colour = mix(EMPTY[int(extra.w)], FULL[int(extra.w)], value);
if (isGlyph && extra.w >= EMP) colour = vec3(1.0);
bool flash = stunned && mod(frame.shots.x, 10.0) > 4.0;
vColour = fill || isGlyph ? colour : vec3(flash ? 0.55 : 0.05);
vTeam = uint(extra.y) % 256u;
vUv = vec2(u, 1.0 - vUp);
vGlyph = glyph;
}
`;

/** icon.frag */
export const ICON_FRAG = `${FRAGMENT_GLSL}
uniform sampler2D atlas;
in vec2 vUv;
in vec4 vColour;
flat in uint vTeam;
flat in vec3 vCell;
const float ATLAS_CELLS = float(SCENE_ATLAS_CELLS);
void main() {
vec2 uv = (vCell.xy + clamp(vUv, vec2(vCell.z), vec2(1.0 - vCell.z))) / ATLAS_CELLS;
vec4 texel = textureGrad(atlas, uv, dFdx(vUv) / ATLAS_CELLS, dFdy(vUv) / ATLAS_CELLS);
if (texel.a <= 0.05) discard;
if (classMode()) {
if (texel.a < 0.5) discard;
fragColour = classColour(CLASS_ICON, vTeam);
return;
}
fragColour = vec4(texel.rgb * vColour.rgb, texel.a * vColour.a);
}
`;

/** icon.vert */
export const ICON_VERT = `${VERTEX_GLSL}
uniform sampler2D teams;
layout(location = 0) in vec4 place;
layout(location = 1) in vec4 drawn;
out vec2 vUv;
out vec4 vColour;
flat out uint vTeam;
flat out vec3 vCell;
const float ATLAS_CELLS = float(SCENE_ATLAS_CELLS);
const float CELL = float(SCENE_CELL);
const float SELECTED_WHITE = 0.8;
const vec2 CORNERS[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, 1.0));
float inset(float pixels) {
return 0.5 * exp2(ceil(log2(max(1.0, CELL / pixels)))) / CELL;
}
void main() {
vec4 centre = frame.viewProjection * vec4(place.xyz, 1.0);
vec2 corner = CORNERS[gl_VertexID];
vec2 offset = corner * drawn.x * 2.0 / frame.viewport.xy;
uint team = uint(place.w) % 256u;
uint cell = uint(drawn.z);
vec2 at = vec2(float(cell % uint(ATLAS_CELLS)), float(cell / uint(ATLAS_CELLS)));
gl_Position = centre.w <= 0.0 ? HIDDEN : vec4(centre.xy + offset * centre.w, 0.0, centre.w);
vUv = vec2(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5);
vCell = vec3(at, inset(drawn.x * 2.0));
vec3 colour = texelFetch(teams, ivec2(int(team), 0), 0).rgb;
vColour = vec4(mix(colour, vec3(1.0), min(1.0, SELECTED_WHITE * drawn.w)), drawn.y);
vTeam = team;
}
`;

/** include/build-grid.glsl */
export const BUILD_GRID_GLSL = `const float GRID = 8.0;
float unfinished(float built) {
return smoothstep(0.0, 0.05, 1.0 - built);
}
float gridLine(vec3 place, vec3 perPixel) {
vec3 away = abs(fract(place / GRID - 0.5) - 0.5) * GRID / max(perPixel, vec3(1e-4));
vec3 lines = (1.0 - away) * step(vec3(1e-3), perPixel);
float seen = smoothstep(-0.5, 1.0, 1.0 / max(dot(perPixel, vec3(1.0)), 1e-4));
return clamp(max(max(lines.x, lines.y), lines.z), 0.0, 1.0) * seen;
}
vec4 wavering(vec4 levels, vec3 place, float built) {
if (!effect(FX_UNIT_STATE_NOISE)) return levels;
float still = spaceNoise(place * 0.1) * 2.0 - 1.0;
float moving = spaceNoise(place * 0.05 + 31.0) * 2.0 - 1.0;
float noise = still + moving * sin(frame.shots.x * 0.042342);
return mix(levels, vec4(noise), 0.05 * unfinished(built));
}
`;

/** include/cloud-noise.glsl */
export const CLOUD_NOISE_GLSL = `float cloudCell(vec2 i) {
vec2 q = fract(i * vec2(0.1031, 0.1137));
vec2 r = q + dot(q, q.yx + 33.33);
return fract((r.x + r.y) * r.x * 7.13);
}
float cloudNoise(vec2 p) {
vec2 i = floor(p);
vec2 f = p - i;
vec2 u = f * f * (3.0 - 2.0 * f);
float a = mix(cloudCell(i), cloudCell(i + vec2(1.0, 0.0)), u.x);
float b = mix(cloudCell(i + vec2(0.0, 1.0)), cloudCell(i + vec2(1.0, 1.0)), u.x);
return mix(a, b, u.y);
}
`;

/** include/foam.glsl */
export const FOAM_GLSL = `const uint FOAM = 0u;
const uint LACE = 1u;
const uint PLUME = 2u;
const uint WAVE = 3u;
const uint STREAK = 4u;
const uint DROPS = 5u;
const uint FLASH = 6u;
const uint FLARE = 7u;
const uint SPRAY = 9u;
const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);
float specksOf(vec2 p, float seed) {
vec2 q = TURN * p;
return 0.6 * noise(p + seed * 41.0) + 0.4 * noise(q * 2.3 + seed * 23.0);
}
vec2 foamOf(vec2 p, float seed) {
float clumps = noise(p * 2.6 + seed * 97.0);
float r = length(p) + 0.3 * (clumps - 0.5);
float thick = 0.58 + 0.4 * exp(-10.0 * r * r) + 0.26 * smoothstep(0.35, 0.65, r);
float cover = thick * (1.0 - smoothstep(0.66, 0.92, r));
float holes = smoothstep(0.2, 0.7, 0.55 * clumps + 0.45 * noise(p * 6.5 + seed * 41.0));
float specks = specksOf(p * 11.0, seed);
float a = cover * holes;
return vec2(a * (0.7 + 0.75 * specks), a);
}
vec2 laceOf(vec2 p, float seed) {
float r = length(p);
float bend = noise(p * 2.7 + seed * 61.0);
vec2 q = TURN * p * 4.0 + bend * 2.2 + seed * 97.0;
float veins = 1.0 - abs(2.0 * noise(q) - 1.0);
float fine = 1.0 - abs(2.0 * noise(p * 9.0 + bend * 3.0 + seed * 31.0) - 1.0);
float net = 0.55 * veins * veins * veins + 0.45 * fine * fine * fine;
float specks = specksOf(p * 14.0, seed);
float edge = 1.0 - smoothstep(0.5, 0.95, r + 0.35 * (bend - 0.5));
float c = edge * (0.08 + net * (0.5 + 0.35 * smoothstep(0.3, 0.7, r)) * (0.35 + 1.1 * specks));
return vec2(c, edge * 0.3 + 0.5 * c);
}
vec2 plumeOf(vec2 p, float seed) {
float up = 0.5 * (p.y + 1.0);
float width = 0.1 + 0.42 * up;
float across = abs(p.x + 0.25 * (noise(vec2(up * 2.5, seed * 53.0)) - 0.5)) / width;
float body = (1.0 - smoothstep(0.35, 1.0, across)) * smoothstep(0.03, 0.2, up) * (1.0 - smoothstep(0.55, 0.95, up));
float torn = noise(vec2(p.x * 6.0, p.y * 2.5) + seed * 97.0);
float specks = specksOf(vec2(p.x * 12.0, p.y * 7.0), seed);
float c = body * smoothstep(0.15, 0.75, torn) * (0.45 + 1.1 * specks);
return vec2(c, body);
}
vec2 sprayOf(vec2 p, float seed) {
float clumps = noise(p * 3.2 + seed * 97.0);
float r = length(p) + 0.75 * (clumps - 0.5);
float body = exp(-3.0 * r * abs(r)) * (1.0 - smoothstep(0.5, 0.95, length(p)));
float c = body * (0.3 + 1.1 * specksOf(p * 9.0, seed));
return vec2(0.8 * c, 0.7 * body);
}
vec2 waveOf(vec2 p) {
float x = p.x + 0.45 * p.y * p.y;
float c = smoothstep(-0.65, 0.1, x) * (1.0 - smoothstep(0.1, 0.4, x)) * (1.0 - smoothstep(0.45, 0.85, abs(p.y)));
return vec2(0.9 * c, c);
}
vec2 streakOf(vec2 p, float seed) {
float width = 0.05 + 0.2 * (1.0 - smoothstep(-0.8, 0.7, p.x));
float across = p.y / width;
float line = exp(-1.5 * across * across) * smoothstep(-1.0, -0.65, p.x) * (1.0 - smoothstep(-0.2, 1.0, p.x));
float c = line * (0.75 + 0.5 * noise(p * vec2(5.0, 16.0) + seed * 97.0));
return vec2(c, line);
}
vec2 dropsOf(vec2 p, float seed) {
float c = smoothstep(0.86, 0.94, noise(p * 7.0 + seed * 97.0)) * (1.0 - smoothstep(0.8, 1.0, length(p)));
return vec2(c, c);
}
vec2 foamTexel(uint shape, vec2 p, float seed) {
float r = length(p);
if (shape == FOAM) return foamOf(p, seed);
if (shape == LACE) return laceOf(p, seed);
if (shape == PLUME) return plumeOf(p, seed);
if (shape == WAVE) return waveOf(p);
if (shape == STREAK) return streakOf(p, seed);
if (shape == DROPS) return dropsOf(p, seed);
if (shape == FLASH) return vec2(1.0 - smoothstep(0.35, 0.92, r), 0.0);
if (shape == FLARE) return vec2(0.95 * (1.0 - r), 0.7 * smoothstep(0.0, 0.2, r) * (1.0 - r));
if (shape == SPRAY) return sprayOf(p, seed);
return vec2(smoothstep(0.4, 0.85, r) * (1.0 - smoothstep(0.88, 1.0, r)));
}
`;

/** include/fog-shade.glsl */
export const FOG_SHADE_GLSL = `uniform sampler2D fogField;
const float FOG_DARK = 0.45;
const float FOG_RADAR = 0.65;
const vec3 COVERAGE_SIGHT = vec3(0.25, 1.0, 0.35);
const vec3 COVERAGE_RADAR = vec3(0.3, 0.55, 1.0);
const int FOG_PER_CELL = int(SCENE_FOG_TEXELS_PER_CELL);
vec4 fogTexel(ivec2 i) {
ivec2 size = ivec2(frame.view.yz) * FOG_PER_CELL;
return texelFetch(fogField, clamp(i, ivec2(0), size - 1), 0);
}
vec2 fogLevels(vec2 world) {
vec2 c = world / frame.view.w * float(FOG_PER_CELL) - 0.5;
ivec2 i = ivec2(floor(c));
vec2 f = c - floor(c);
vec4 v = mix(mix(fogTexel(i), fogTexel(i + ivec2(1, 0)), f.x),
mix(fogTexel(i + ivec2(0, 1)), fogTexel(i + ivec2(1, 1)), f.x), f.y);
return vec2(mix(v.r, v.b, frame.fog.x), mix(v.g, v.a, frame.fog.x));
}
float fogShade(vec2 world) {
if (frame.view.x == 0.0) return 1.0;
vec2 levels = fogLevels(world);
return mix(mix(FOG_DARK, FOG_RADAR, levels.y), 1.0, levels.x);
}
vec3 coverageShade(vec3 colour, vec2 levels) {
vec3 tint = mix(COVERAGE_RADAR, COVERAGE_SIGHT, levels.x);
vec3 lit = colour * 0.55 + tint * 0.45;
return mix(colour * FOG_DARK, lit, max(levels.x, levels.y));
}
vec3 fogged(vec3 colour, vec2 world) {
if (frame.view.x == 0.0) return colour;
if (frame.fog.y == 0.0) return colour * fogShade(world);
return coverageShade(colour, fogLevels(world));
}
`;

/** include/ground-look.glsl */
export const GROUND_LOOK_GLSL = `${SOFT_NOISE_GLSL}
const uint LOOK_RELIEF = 2u;
const uint LOOK_VARIETY = 4u;
const uint LOOK_CLIFFS = 8u;
const vec2 CLIFF = vec2(0.5, 0.8);
vec3 tileLevel(vec2 world, float lod) {
vec2 p = world / ground.pages.z;
vec2 page = clamp(floor(p), vec2(0.0), ground.pages.xy - 1.0);
return textureLod(tiles, vec3(p - page, page.y * ground.pages.x + page.x), lod).rgb;
}
vec3 mapLevel(vec2 world, float lod) {
return textureLod(mapTexture, world / mapSize(), lod).rgb;
}
vec2 slopeOf(vec4 h) {
return (h.xz - h.yw) / (0.25 * dot(h, vec4(1.0)) + 0.04);
}
vec2 tileSlope(vec2 world, float reach, float lod) {
vec2 x = vec2(reach, 0.0);
return slopeOf(vec4(dot(tileLevel(world + x, lod), LUMA), dot(tileLevel(world - x, lod), LUMA),
dot(tileLevel(world + x.yx, lod), LUMA), dot(tileLevel(world - x.yx, lod), LUMA)));
}
vec2 mapSlope(vec2 world, float reach, float lod) {
vec2 x = vec2(reach, 0.0);
return slopeOf(vec4(dot(mapLevel(world + x, lod), LUMA), dot(mapLevel(world - x, lod), LUMA),
dot(mapLevel(world + x.yx, lod), LUMA), dot(mapLevel(world - x.yx, lod), LUMA)));
}
vec3 relief(vec3 normal, vec2 world, float footprint) {
vec2 shown = 1.0 - smoothstep(vec2(1.5, 5.0), vec2(4.0, 12.0), vec2(footprint));
vec2 slope = 0.9 * shown.x * tileSlope(world, 5.0, 2.0) + 1.35 * shown.y * tileSlope(world, 16.0, 3.0) + 0.6 * mapSlope(world, 48.0, 1.5);
vec2 bounded = 0.75 * slope / (1.0 + length(slope));
return normalize(normal - vec3(bounded.x, 0.0, bounded.y));
}
vec3 variety(vec2 world) {
float near = dot(mapLevel(world, 1.0), LUMA);
float around = dot(mapLevel(world, 5.0), LUMA);
float own = pow(clamp((near + 0.04) / (around + 0.04), 0.6, 1.25), 0.6);
vec2 turned = vec2(world.x * 0.8 - world.y * 0.6, world.x * 0.6 + world.y * 0.8);
float large = softNoise(turned / 900.0) * 0.6 + softNoise(turned / 370.0) * 0.4;
float small = softNoise(world / 140.0) * 0.6 + softNoise(turned / 55.0) * 0.4;
float warm = softNoise(world / 620.0 + 40.0);
vec3 gain = own * (1.0 + 0.16 * large + 0.12 * small) * (1.0 + 0.05 * warm * vec3(1.0, 0.1, -1.0));
float room = 1.0 - smoothstep(0.3, 0.55, around);
return min(gain, mix(vec3(1.0), gain, room));
}
struct Place {
vec3 at;
vec3 dx;
vec3 dy;
};
float cliffAt(vec3 surface) {
if (!look(LOOK_CLIFFS) || ground.flags.y == 0u) return 0.0;
return 1.0 - smoothstep(CLIFF.x, CLIFF.y, surface.y);
}
vec2 sideShares(vec3 surface) {
vec2 w = pow(abs(surface.xz), vec2(4.0));
return w / max(w.x + w.y, 1e-6);
}
const float SLABS = 0.27;
vec4 sideSplat(vec2 uv, vec2 dx, vec2 dy, vec4 cofac) {
vec4 sum = vec4(0.0);
for (int i = 0; i < 4; i++) {
if (cofac[i] <= 0.02) continue;
float k = ground.splatScales[i];
float l = k * SLABS;
vec4 small = textureGrad(splatNormals, vec3(uv * k, i), dx * k, dy * k) * 2.0 - 1.0;
vec4 large = textureGrad(splatNormals, vec3(uv * l, i), dx * l, dy * l) * 2.0 - 1.0;
sum += cofac[i] * (0.35 * small + 0.65 * large) * vec4(2.4, 2.4, 1.0, 1.0);
}
return sum;
}
vec4 cliffDetail(Place p, vec3 surface, vec4 cofac) {
vec2 share = sideShares(surface);
vec3 bend = vec3(0.0);
float bright = 0.0;
if (share.x > 0.03) {
vec4 s = sideSplat(p.at.zy, p.dx.zy, p.dy.zy, cofac);
bend += share.x * vec3(0.0, s.y, s.x) / max(s.z, 0.2);
bright += share.x * s.w;
}
if (share.y > 0.03) {
vec4 s = sideSplat(p.at.xy, p.dx.xy, p.dy.xy, cofac);
bend += share.y * vec3(s.x, s.y, 0.0) / max(s.z, 0.2);
bright += share.y * s.w;
}
return vec4(normalize(surface + bend * min(1.0, dot(cofac, vec4(1.0)))), clamp(bright, -1.0, 1.0));
}
float cliffSky(vec3 normal, vec3 surface, float cliff) {
return mix(1.0, clamp((0.45 + normal.y) / (0.45 + surface.y), 0.45, 1.7), cliff);
}
`;

/** include/ground-matter.glsl */
export const GROUND_MATTER_GLSL = `${MATTERS_GLSL}
uniform sampler2DArray matterMap;
const uint LOOK_MATTER = 2097152u;
const uint LOOK_DRIFTS = 4194304u;
const float MATTER_SLOPE = 1.5;
const float MATTER_LEVELS = 9.0;
const float MATTER_DEPTH = -12.0;
const vec2 MATTER_FAR = vec2(6.0, 11.0);
const vec2 CLOSE_FAR = vec2(0.7, 1.1);
const float CLOSE[6] = float[6](170.0, 130.0, 100.0, 240.0, 260.0, 190.0);
const float WIDE[6] = float[6](610.0, 310.0, 330.0, 900.0, 940.0, 720.0);
const float CLOSE_STRENGTH[6] = float[6](0.8, 0.8, 0.7, 0.7, 0.5, 0.6);
const float WIDE_STRENGTH[6] = float[6](0.4, 0.55, 0.7, 0.35, 0.3, 0.35);
const vec2 WIDE_TURN = vec2(0.83, 0.5577);
struct Matter {
vec2 bend;
float shade;
};
float matterShown(float height, float cliff, float footprint) {
if (!look(LOOK_MATTER | LOOK_DRIFTS)) return 0.0;
return (1.0 - cliff) * smoothstep(MATTER_DEPTH, 0.0, height) * (1.0 - smoothstep(MATTER_FAR.x, MATTER_FAR.y, footprint));
}
struct Largest {
ivec2 layers;
vec3 shares;
};
Largest withShare(Largest l, int layer, float share) {
if (share > l.shares.x) return Largest(ivec2(layer, l.layers.x), vec3(share, l.shares.xy));
if (share > l.shares.y) return Largest(ivec2(l.layers.x, layer), vec3(l.shares.x, share, l.shares.y));
return Largest(l.layers, vec3(l.shares.xy, max(l.shares.z, share)));
}
Largest largestShares(vec4 first, float snow) {
Largest l = Largest(ivec2(SAND, GRAVEL), vec3(first.x, 0.0, 0.0));
l = withShare(l, GRAVEL, first.y);
l = withShare(l, GRASS, first.z);
l = withShare(l, ROCK, first.w);
l = withShare(l, SNOW, snow);
return withShare(l, EARTH, 1.0 - dot(first, vec4(1.0)) - snow);
}
vec2 turnedBy(vec2 v, vec2 turn) {
return vec2(v.x * turn.x - v.y * turn.y, v.x * turn.y + v.y * turn.x);
}
vec4 matterLayer(int layer, vec2 world, float size, float level) {
return textureLod(matterTexture, vec3(world / size, layer), level - log2(size)) * 2.0 - 1.0;
}
vec4 matterSample(int layer, vec2 world, float level, float close) {
vec4 sum = vec4(0.0);
if (close > 0.0) sum += close * CLOSE_STRENGTH[layer] * matterLayer(layer, world, CLOSE[layer], level);
if (look(LOOK_DRIFTS)) {
vec4 wide = matterLayer(layer, turnedBy(world, WIDE_TURN), WIDE[layer], level);
sum += WIDE_STRENGTH[layer] * vec4(turnedBy(wide.xy, vec2(WIDE_TURN.x, -WIDE_TURN.y)), wide.zw);
}
return sum;
}
const float MEETING = 0.35;
const float LEAST = 0.1;
Matter matterAt(Place p, vec2 uv, float footprint) {
vec4 second = textureLod(matterMap, vec3(uv, 1.0), 0.0);
Largest l = largestShares(textureLod(matterMap, vec3(uv, 0.0), 0.0), second.x);
vec2 world = p.at.xz + BENT * (second.yz * 2.0 - 1.0);
float level = MATTER_LEVELS + 0.25 * log2(max(dot(p.dx.xz, p.dx.xz) * dot(p.dy.xz, p.dy.xz), 1e-12));
float close = look(LOOK_MATTER) ? 1.0 - smoothstep(CLOSE_FAR.x, CLOSE_FAR.y, footprint) : 0.0;
vec2 ahead = l.shares.xy - l.shares.z;
vec2 weights = ahead * ahead;
float least = LEAST * weights.x;
vec4 texel = matterSample(l.layers.x, world, level, close);
if (weights.y > least) {
vec4 other = matterSample(l.layers.y, world, level, close);
float over = (weights.y - least) * exp2((other.z - texel.z) / MEETING);
texel = mix(texel, other, over / (weights.x + over));
}
return Matter(texel.xy * MATTER_SLOPE * second.w, 0.4 * texel.w * second.w);
}
`;

/** include/ground-shade.glsl */
export const GROUND_SHADE_GLSL = `uniform highp sampler2D groundShade;
const float SHADE_EDGE = 6.0;
float sunOverHills(vec3 world) {
vec2 size = vec2(textureSize(groundShade, 0));
vec2 uv = (world.xz / mapSize() * (size - 1.0) + 0.5) / size;
float edge = look(LOOK_SHADOWS) ? 4.0 * SHADE_EDGE : SHADE_EDGE;
return 1.0 - smoothstep(0.0, edge, textureLod(groundShade, uv, 0.0).r - world.y);
}
`;

/** include/light-falloff.glsl */
export const LIGHT_FALLOFF_GLSL = `float lightFalloff(float share) {
float near = clamp(1.0 - share, 0.0, 1.0);
float near2 = near * near;
return min(mix(near2 * sqrt(near), near2 * (3.0 - 2.0 * near), 0.17) * (1.0 + 0.22 * near2), 1.0);
}
`;

/** include/lights-at.glsl */
export const LIGHTS_AT_GLSL = `${LIGHT_FALLOFF_GLSL}
uniform sampler2DArray lightMap;
const float LIGHT_STRENGTH = 1.8;
const vec2 LIGHT_TINT = vec2(0.3, 0.8);
const vec2 LIGHT_MOST = vec2(0.8, 0.3);
const vec2 LIGHT_LARGE = vec2(200.0, 600.0);
const float LIGHT_RIM = 0.9;
vec3 lightsAt(vec3 p, vec3 normal, vec3 albedo) {
if (frame.lights.z == 0.0) return vec3(0.0);
vec2 across = (p.xz - frame.lights.xy) * frame.lights.zw;
float rim = max(abs(across.x), abs(across.y));
if (rim >= 1.0) return vec3(0.0);
vec2 uv = across * 0.5 + 0.5;
vec4 place = textureLod(lightMap, vec3(uv, 1.0), 0.0);
if (place.w < 1e-4) return vec3(0.0);
vec4 colour = textureLod(lightMap, vec3(uv, 0.0), 0.0);
vec3 mean = place.xyz / place.w;
float radius = max(colour.a / place.w, 1.0);
vec3 towards = vec3(mean.x, mean.y - p.y, mean.z);
float away = max(length(towards), 1.0);
float height = min(lightFalloff(away / radius) / max(lightFalloff(length(mean.xz) / radius), 1e-3), 1.0);
float facing = clamp(dot(normal, towards) / away, 0.0, 1.0);
float large = smoothstep(LIGHT_LARGE.x, LIGHT_LARGE.y, radius);
vec3 tint = mix(vec3(1.0), 2.0 * max(albedo, vec3(0.2)), mix(LIGHT_TINT.x, LIGHT_TINT.y, large));
vec3 light = colour.rgb * tint * (LIGHT_STRENGTH * facing * height * (1.0 - smoothstep(LIGHT_RIM, 1.0, rim)));
if (look(LOOK_GLOW)) {
vec3 more = light * mix(1.8, 1.5, large);
return more / (1.0 + max(more.r, max(more.g, more.b)) / mix(0.9, 0.6, large));
}
float excess = max(light.r, max(light.g, light.b)) / mix(LIGHT_MOST.x, LIGHT_MOST.y, large);
return light / sqrt(1.0 + excess * excess);
}
`;

/** include/minimap.glsl */
export const MINIMAP_GLSL = `layout(std140) uniform Minimap {
vec4 rect;
vec4 map;
vec4 corners[2];
} minimap;
const vec2 QUAD[6] = vec2[6](vec2(0, 0), vec2(1, 0), vec2(0, 1), vec2(0, 1), vec2(1, 0), vec2(1, 1));
vec4 minimapClip(vec2 p) {
vec2 px = minimap.rect.xy + p;
return vec4(px.x / frame.viewport.x * 2.0 - 1.0, 1.0 - px.y / frame.viewport.y * 2.0, 0.0, 1.0);
}
vec2 toMinimap(vec2 world) {
return world / minimap.map.xy * minimap.rect.zw;
}
`;

/** include/ocean.glsl */
export const OCEAN_GLSL = `vec3 ocean() {
vec2 size = mapSize();
return vec3(size * 0.5, float(SCENE_OCEAN_RADIUS) * min(size.x, size.y));
}
`;

/** include/sea-floor.glsl */
export const SEA_FLOOR_GLSL = `const float SMF_INTENSITY_MULT = 210.0 / 256.0 + 1.0 / 256.0 - 1.0 / 2048.0 - 1.0 / 4096.0;
const float SHALLOW_DEPTH = 10.0;
vec3 seaFloor(vec3 shade, float light, float y) {
if (frame.water.w < 0.5 || y >= 0.0) return shade;
float depth = -y;
vec3 water = max(frame.waterMin.rgb, frame.waterBase.rgb - frame.waterAbsorb.rgb * min(depth, 1023.0));
float sun = min(light * 2.0 + 0.4, 1.0);
return mix(shade, water * SMF_INTENSITY_MULT * sun, min(depth / SHALLOW_DEPTH, 1.0));
}
`;

/** include/sunlight.glsl */
export const SUNLIGHT_GLSL = `${GROUND_SHADE_GLSL}
uniform highp sampler2DShadow shadowMap;
float shadowRead(vec2 uv, float depth) {
return texture(shadowMap, vec3(uv, depth));
}
float fourReads(vec2 uv, float depth, float near) {
return shadowRead(uv + vec2(-near, -near), depth) + shadowRead(uv + vec2(near, -near), depth)
+ shadowRead(uv + vec2(-near, near), depth) + shadowRead(uv + near, depth);
}
#ifdef LOOKS
uniform sampler2D shadowDepths;
uniform usampler2D shadowRange;
const float SUN_WIDTH = 0.02;
const float WIDEST = 6.0;
const int SEARCHED = 16;
const int TAPS = 12;
const float NARROW = 1.4;
const float SEARCHABLE = float(SCENE_SHADOW_TILE * SCENE_SHADOW_TILES_AROUND);
vec2 spiral(int i, int n) {
float angle = float(i) * 2.399963;
return vec2(cos(angle), -sin(angle)) * sqrt((float(i) + 0.5) / float(n));
}
vec2 depthsAround(vec2 uv) {
vec2 at = clamp(uv, vec2(0.0), vec2(0.99999)) * vec2(textureSize(shadowRange, 0));
return vec2(texelFetch(shadowRange, ivec2(at), 0).xy) / 65535.0;
}
vec2 castersAround(vec2 uv, float depth, float reach) {
float size = 1.0 / frame.shadowLook.w;
float sum = 0.0;
float found = 0.0;
for (int i = 0; i < SEARCHED; i++) {
ivec2 at = ivec2(clamp(uv + spiral(i, SEARCHED) * reach, vec2(0.0), vec2(0.99999)) * size);
float there = texelFetch(shadowDepths, at, 0).r;
if (there < depth) {
sum += depth - there;
found += 1.0;
}
}
return vec2(sum / max(found, 1.0), found / float(SEARCHED));
}
float softEdge(vec2 uv, float depth) {
float elmo = 0.5 * length(vec3(frame.shadow[0].x, frame.shadow[1].x, frame.shadow[2].x));
float deep = length(vec3(frame.shadow[0].z, frame.shadow[1].z, frame.shadow[2].z));
float texel = frame.shadowLook.w;
vec2 range = depthsAround(uv);
if (depth <= range.x) return 1.0;
if (depth > range.y) return 0.0;
vec2 casters = castersAround(uv, depth, clamp(WIDEST * elmo, 2.0 * texel, SEARCHABLE * texel));
if (casters.y == 0.0 || casters.y == 1.0) return 1.0 - casters.y;
float wide = min(casters.x / deep * SUN_WIDTH, WIDEST) * elmo;
if (wide < NARROW * texel) return fourReads(uv, depth, 0.7 * max(wide, texel)) / 4.0;
float lit = 0.0;
for (int i = 0; i < TAPS; i++) lit += shadowRead(uv + spiral(i, TAPS) * wide, depth);
return lit / float(TAPS);
}
#endif
float shadowEdge(vec2 uv, float depth) {
#ifdef LOOKS
if (look(LOOK_SHADOWS)) return softEdge(uv, depth);
#endif
return fourReads(uv, depth, frame.shadowLook.w * 0.75) / 4.0;
}
float sunlightAt(vec3 world, vec3 normal) {
vec4 shadows = frame.shadowLook;
if (shadows.x == 0.0) return 1.0;
if (look(LOOK_SHADOWS) && dot(normal, frame.sun.xyz) <= 0.0) return 1.0 - shadows.y;
vec3 at = (frame.shadow * vec4(world + normal * shadows.z, 1.0)).xyz;
float lit = shadowEdge(0.5 + 0.5 * at.xy, at.z);
float reached = clamp((1.0 - max(abs(at.x), abs(at.y))) * 16.0, 0.0, 1.0);
return mix(1.0, min(mix(1.0, lit, reached), sunOverHills(world)), shadows.y);
}
`;

/** include/unit-ground.glsl */
export const UNIT_GROUND_GLSL = `const uint LOOK_BOUNCE = 16777216u;
const uint LOOK_DUST = 33554432u;
const uint LOOK_CONTACT = 67108864u;
const uint LOOK_GROUNDED = LOOK_BOUNCE | LOOK_DUST;
#ifdef LOOKS
uniform sampler2D groundPicture;
#endif
const float PICTURE_LEVEL = 2.0;
const float BOUNCE = 1.15;
const float MIRRORED = 0.9;
const float TEAM_HELD = 0.9;
struct Around { vec3 ground; vec3 light; float open; };
vec3 groundUnder(vec3 world) {
#ifdef LOOKS
if (look(LOOK_GROUNDED)) return textureLod(groundPicture, world.xz / mapSize(), PICTURE_LEVEL).rgb;
#endif
return vec3(0.0);
}
Around around(vec3 ground, float mask, vec3 n, float sunlight) {
float sun = mix(0.3, 1.0, sunlight);
vec3 light = frame.modelAmbient.rgb * ambientTint() + frame.modelDiffuse.rgb * sunTint(sun) * frame.sun.y * sun;
float held = mix(TEAM_HELD, 1.0, smoothstep(0.0, 0.5, n.y));
return Around(ground, ground * light * BOUNCE, 1.0 - held * smoothstep(0.0, 0.5, mask));
}
vec3 groundedAmbient(vec3 plain, vec3 sky, vec3 n, Around near) {
if (!look(LOOK_BOUNCE)) { return plain; }
return mix(plain, mix(near.light, sky, clamp(n.y * 0.5 + 0.5, 0.0, 1.0)), near.open);
}
vec3 groundedReflection(vec3 plain, vec3 r, float roughness, Around near) {
if (!look(LOOK_BOUNCE)) { return plain; }
float share = mix(1.0 - smoothstep(-0.3, 0.1, r.y), 0.15, roughness);
return mix(plain, near.light * MIRRORED, share * near.open);
}
vec3 groundedTint(vec3 partly, vec3 tint, Around near) {
if (!look(LOOK_BOUNCE)) { return partly; }
return mix(partly, tint, near.open);
}
const float VEIL = 0.03;
const float HELD = 0.4;
vec3 groundedRange(vec3 colour, Around near) {
if (!look(LOOK_BOUNCE)) { return colour; }
float peak = max(colour.r, max(colour.g, colour.b));
float grey = min(colour.r, min(colour.g, colour.b)) / max(peak, 1e-3);
float over = max(peak - 0.5, 0.0);
vec3 held = colour * mix(1.0, (0.5 + 0.38 * over / (over + 0.38)) / max(peak, 1e-3), step(0.5, peak) * grey);
return mix(colour, held + near.light * VEIL * (1.0 - clamp(peak, 0.0, 1.0)), near.open * HELD);
}
vec3 dustOf(vec3 ground) {
return mix(vec3(dot(ground, LUMA)), ground, 1.1) * 0.46;
}
float footShade(float height) {
if (!look(LOOK_CONTACT)) { return 1.0; }
return 1.0 - 0.3 * exp(-max(height, 0.0) / 4.0);
}
`;

/** include/unit-states.glsl */
export const UNIT_STATES_GLSL = `float frameTime() { return frame.waterFresnel.z; }
vec4 permute4(vec4 x) { return mod((x * 34.0 + 1.0) * x, 289.0); }
float permute1(float x) { return mod((x * 34.0 + 1.0) * x, 289.0); }
vec4 gradient4(float j, vec3 ip) {
vec3 p = floor(fract(vec3(j) * ip) * 7.0) * ip.z - 1.0;
float w = 1.5 - dot(abs(p), vec3(1.0));
vec3 below = vec3(lessThan(p, vec3(0.0)));
return vec4(p + (below * 2.0 - 1.0) * (w < 0.0 ? 1.0 : 0.0), w);
}
float simplex4(vec4 v) {
const float SKEW = 0.309016994374947451;
const float UNSKEW = 0.138196601125010504;
vec4 cell = floor(v + dot(v, vec4(SKEW)));
vec4 x0 = v - cell + dot(cell, vec4(UNSKEW));
vec3 isX = step(x0.yzw, x0.xxx);
vec3 isYZ = step(x0.zww, x0.yyz);
vec4 rank = vec4(
isX.x + isX.y + isX.z,
1.0 - isX.x + isYZ.x + isYZ.y,
1.0 - isX.y + 1.0 - isYZ.x + isYZ.z,
1.0 - isX.z + 1.0 - isYZ.y + 1.0 - isYZ.z
);
vec4 i3 = clamp(rank, vec4(0.0), vec4(1.0));
vec4 i2 = clamp(rank - 1.0, vec4(0.0), vec4(1.0));
vec4 i1 = clamp(rank - 2.0, vec4(0.0), vec4(1.0));
vec4 x1 = x0 - i1 + UNSKEW;
vec4 x2 = x0 - i2 + 2.0 * UNSKEW;
vec4 x3 = x0 - i3 + 3.0 * UNSKEW;
vec4 x4 = x0 - 1.0 + 4.0 * UNSKEW;
vec4 i = cell - 289.0 * floor(cell / 289.0);
float j0 = permute1(permute1(permute1(permute1(i.w) + i.z) + i.y) + i.x);
vec4 j1 = permute4(i.w + vec4(i1.w, i2.w, i3.w, 1.0));
j1 = permute4(j1 + i.z + vec4(i1.z, i2.z, i3.z, 1.0));
j1 = permute4(j1 + i.y + vec4(i1.y, i2.y, i3.y, 1.0));
j1 = permute4(j1 + i.x + vec4(i1.x, i2.x, i3.x, 1.0));
vec3 ip = vec3(1.0 / 294.0, 1.0 / 49.0, 1.0 / 7.0);
vec4 p0 = normalize(gradient4(j0, ip));
vec4 p1 = normalize(gradient4(j1.x, ip));
vec4 p2 = normalize(gradient4(j1.y, ip));
vec4 p3 = normalize(gradient4(j1.z, ip));
vec4 p4 = normalize(gradient4(j1.w, ip));
vec3 m0 = max(0.6 - vec3(dot(x0, x0), dot(x1, x1), dot(x2, x2)), vec3(0.0));
vec2 m1 = max(0.6 - vec2(dot(x3, x3), dot(x4, x4)), vec2(0.0));
m0 = m0 * m0;
m1 = m1 * m1;
return 49.0 * (dot(m0 * m0, vec3(dot(p0, x0), dot(p1, x1), dot(p2, x2)))
+ dot(m1 * m1, vec2(dot(p3, x3), dot(p4, x4))));
}
float lightning(vec3 p, float scale, float speed, float width, float sharpness) {
vec4 at = scale * 0.025 * vec4(p, frameTime() * speed);
float noise = 0.45 * simplex4(at * 2.5) + 0.2025 * simplex4(at * 6.25)
+ 0.091125 * simplex4(at * 15.625) + 0.04100625 * simplex4(at * 39.0625);
return pow(clamp(1.0 - abs(noise) * width, 0.0, 1.0), sharpness);
}
const vec4 STUNNED_TINT = vec4(0.49, 0.43, 0.94, 0.35);
vec3 paralysed(vec3 colour, vec3 p, float paralysis) {
float level = paralysis * paralysis;
bool stunned = level >= 0.9999;
if (!effect(FX_UNIT_STATE_NOISE)) {
float pulse = 0.4 + 0.1 * sin(frameTime() * 0.3);
return mix(colour, STUNNED_TINT.rgb, stunned ? pulse : 0.25 * level);
}
if (!stunned) {
float bolt = lightning(p, 0.15, 0.14, 3.95, 12.8);
vec3 bolts = mix(vec3(0.1, 0.1, 0.5), vec3(0.9), bolt);
return mix(colour, bolts, min(1.0, bolt * level * 1.4));
}
float bolt = lightning(p, 0.31, 0.95, 3.8, 4.8);
vec4 over = max(STUNNED_TINT, vec4(mix(vec3(0.1, 0.1, 1.0), vec3(1.0), bolt), bolt));
return mix(colour, over.rgb, over.a);
}
vec4 cloaked(vec3 colour, vec3 team, vec3 p, float nDotV, float cloak) {
float lines = 0.0;
if (effect(FX_UNIT_STATE_NOISE)) {
float noise = simplex4(vec4(p * 0.1, 0.0)) * 0.5 + 0.5;
vec2 sweep = fract(frameTime() * 0.005 + vec2(0.0, 0.5));
vec2 near = clamp(1.0 - 20.0 * abs(noise - sweep), vec2(0.0), vec2(1.0));
lines = near.x + near.y;
}
float rim = (1.0 - nDotV) * (1.0 - nDotV);
return vec4(mix(colour + 0.85 * lines * cloak, team * 3.0, rim * cloak), 1.0 - 0.49 * cloak);
}
`;

/** include/unit-variety.glsl */
export const UNIT_VARIETY_GLSL = `const uint LOOK_WEAR = 65536u;
const uint LOOK_SHADE = 131072u;
const uint LOOK_DETAIL = 262144u;
const uint LOOK_DAMAGE = 524288u;
const uint LOOK_VARIETY = LOOK_WEAR | LOOK_SHADE | LOOK_DETAIL | LOOK_DAMAGE;
uniform sampler3D noiseVolume;
const float TEAM_KEPT = 0.9;
const float KEPT = 0.7;
const float KEPT_BURNT = 0.45;
const float SHADES = 0.5;
struct Plate { float dice; vec2 border; };
struct Spot {
vec3 at;
vec3 normal;
float height;
float bright;
float recess;
float relief;
float unit;
float pixel;
vec3 ground;
float tall;
vec4 dice;
vec3 plane;
Plate plate;
};
struct Paint {
vec3 base;
vec3 material;
vec3 normal;
};
vec4 volumeNoise(vec3 p) {
vec3 i = floor(p);
vec3 f = p - i;
return textureLod(noiseVolume, (i + f * f * (3.0 - 2.0 * f) + 0.5) / float(SCENE_NOISE_SIDE), 0.0);
}
float resolved(float size, float pixel) {
return smoothstep(1.0, 2.0, size / max(pixel, 1e-4));
}
vec4 resolvedNoise(vec3 p, float size, float pixel) {
float shown = resolved(0.5 * size, pixel);
if (shown <= 0.0) { return vec4(0.5); }
return mix(vec4(0.5), volumeNoise(p / size), shown);
}
vec4 unitDice(float unit) {
return vec4(spaceCell(vec3(unit, 3.0, 7.0)), spaceCell(vec3(unit, 19.0, 2.0)), spaceCell(vec3(5.0, unit, 31.0)), spaceCell(vec3(11.0, 23.0, unit)));
}
vec3 plane(vec3 p, vec3 n) {
vec3 a = abs(n);
if (a.y >= a.x && a.y >= a.z) { return vec3(p.xz, 1.0 + step(0.0, n.y)); }
if (a.x >= a.z) { return vec3(p.zy, 3.0 + step(0.0, n.x)); }
return vec3(p.xy, 5.0 + step(0.0, n.z));
}
const vec2 PLATE = vec2(9.0, 6.0);
Plate plateAt(vec3 p, float unit) {
float row = floor(p.y / PLATE.y + 0.37);
float shift = spaceCell(vec3(row, p.z, 13.0));
float width = PLATE.x * (0.7 + 0.8 * shift);
float across = p.x / width + shift * 7.0;
vec2 inside = vec2(fract(across), fract(p.y / PLATE.y + 0.37));
vec2 border = (0.5 - abs(inside - 0.5)) * vec2(width, PLATE.y);
return Plate(spaceCell(vec3(floor(across) + 0.5, row + 17.0 * p.z, unit)), border);
}
Paint shaded(Paint paint, Spot spot, float bare) {
Paint made = paint;
vec4 dice = spot.dice;
float plate = spot.plate.dice * 2.0 - 1.0;
float odd = sign(plate) * smoothstep(0.35, 0.6, abs(plate)) * resolved(PLATE.y * 0.5, spot.pixel);
float warmth = mix(-0.03, 0.07, dice.y);
vec3 tint = vec3(1.0 + warmth, 1.0, 1.0 - 1.3 * warmth);
float luma = dot(paint.base, LUMA);
float light = smoothstep(0.25, 0.7, luma);
float darker = exp2(-light * (SHADES * dice.x + 0.25 * max(-odd, 0.0)));
float lighter = (1.0 - light) * (0.08 * dice.x + 0.03 * odd);
vec3 own = max(paint.base * darker + lighter, vec3(0.0)) * tint;
made.base = mix(paint.base, own, bare);
made.material.z = clamp(paint.material.z + (0.36 * (dice.z - 0.5) + 0.12 * odd) * bare, 0.0, 1.0);
return made;
}
const float SCRATCH_CELL = 7.0;
float scratches(vec3 p, float pixel) {
float shown = resolved(0.35, pixel);
if (shown <= 0.0) { return 0.0; }
vec2 cell = floor(p.xy / SCRATCH_CELL);
vec2 place = (fract(p.xy / SCRATCH_CELL) - 0.5) * SCRATCH_CELL;
float turn = spaceCell(vec3(cell, p.z)) * 6.2832;
vec2 along = vec2(cos(turn), sin(turn));
float reach = 1.0 - smoothstep(1.5, 3.3, abs(dot(place, along)));
float off = abs(dot(place, vec2(-along.y, along.x)) + 0.25 * sin(dot(place, along)));
float some = step(0.55, spaceCell(vec3(cell + 0.5, p.z + 9.0)));
return shown * some * reach * (1.0 - smoothstep(0.06, 0.06 + max(pixel, 0.08), off));
}
const vec3 DUST = vec3(0.34, 0.29, 0.23);
const vec3 BARE_METAL = vec3(0.62, 0.60, 0.57);
Paint weathered(Paint paint, Spot spot, float bare) {
Paint made = paint;
float age = 0.1 + 1.1 * spot.dice.w * spot.dice.w;
vec3 p = spot.at + spot.unit * 3.7;
float broad = volumeNoise(p * 0.12).x;
float middle = resolvedNoise(p, 2.2, spot.pixel).x;
float fine = resolvedNoise(p, 0.6, spot.pixel).x;
float patchy = 0.5 * broad + 0.32 * middle + 0.18 * fine;
float low = exp(-max(spot.height, 0.0) / 9.0);
float up = look(LOOK_DUST) ? 0.0 : max(spot.normal.y, 0.0);
float seam = clamp(-spot.relief * 5.0, 0.0, 1.0);
float gathers = 0.5 * low + 0.2 * up + 0.5 * spot.recess + 0.3 * seam;
float dust = 0.5 * smoothstep(0.42, 0.85, gathers * (0.35 + 1.1 * age) + 1.6 * (patchy - 0.5) + 0.2 * age) * bare;
float soot = 0.75 * age * smoothstep(0.44, 0.62, 0.6 * volumeNoise(p * 0.17).y + 0.4 * middle) * bare;
made.base = mix(made.base, made.base * 0.35, soot);
vec3 dirt = look(LOOK_DUST) ? dustOf(spot.ground) : DUST;
made.base = mix(made.base, dirt * (0.75 + 0.5 * patchy), dust);
made.material = mix(made.material, vec3(made.material.x, 0.05, 0.9), max(dust, 0.7 * soot));
float edge = smoothstep(0.02, 0.09, spot.relief) * smoothstep(0.38, 0.56, patchy);
float worn = max(edge, scratches(plane(p, spot.normal), spot.pixel)) * age * bare * (1.0 - dust);
made.base = mix(made.base, BARE_METAL, 0.7 * worn);
made.material = mix(made.material, vec3(made.material.x, 0.85, 0.35), 0.7 * worn);
return made;
}
const float UNKNOWN_HEIGHT = 30.0;
const vec2 DUSTY = vec2(8.0, 36.0);
Paint dusted(Paint paint, Spot spot, float bare) {
Paint made = paint;
vec3 p = spot.at + spot.unit * 2.9;
float patchy = 0.65 * volumeNoise(p * 0.21).z + 0.35 * resolvedNoise(p, 1.2, spot.pixel).z;
float share = max(spot.height, 0.0) / spot.tall;
float foot = 1.0 - clamp(max(spot.height, 0.0) / clamp(spot.tall / 3.0, DUSTY.x, DUSTY.y), 0.0, 1.0);
float film = 0.95 * foot * sqrt(foot) + 0.4 * spot.recess * (1.0 - smoothstep(0.45, 0.7, share));
float much = 0.7 + 0.6 * spot.dice.y;
float dust = clamp(film * much * (0.35 + 1.3 * patchy), 0.0, 0.8) * bare;
made.base = mix(made.base, dustOf(spot.ground) * (0.8 + 0.4 * patchy), dust);
made.material = mix(made.material, vec3(made.material.x, 0.02, 0.95), dust);
return made;
}
Paint grained(Paint paint, Spot spot, float much, float bumpy) {
Paint made = paint;
vec3 p = spot.plane;
float grain = volumeNoise(vec3(p.x * 0.8, p.y * 5.0, p.z * 9.0)).x + volumeNoise(vec3(p.xy * 3.1, p.z * 5.0)).y - 1.0;
made.base *= 1.0 + 0.28 * much * grain;
made.material.z = clamp(made.material.z + 0.3 * much * grain, 0.0, 1.0);
made.normal = normalize(paint.normal + 0.22 * bumpy * (volumeNoise(spot.at * 2.3).xyz - 0.5));
return made;
}
Paint detailed(Paint paint, Spot spot, float bare) {
Paint made = paint;
float line = min(spot.plate.border.x, spot.plate.border.y);
float seam = (1.0 - smoothstep(0.08, 0.16 + spot.pixel, line)) * resolved(0.7, spot.pixel);
float hold = mix(0.35, 1.0, bare);
made.base *= 1.0 - hold * 0.5 * seam;
made.material.z = clamp(made.material.z + hold * 0.3 * seam, 0.0, 1.0);
float grainShown = resolved(0.35, spot.pixel);
if (grainShown > 0.0) { return grained(made, spot, hold * grainShown, grainShown); }
return made;
}
Paint scorched(Paint paint, Spot spot, float wear, float bare) {
if (wear < 0.05) { return paint; }
Paint made = paint;
vec3 p = spot.at + spot.unit * 5.3;
float ragged = 0.62 * volumeNoise(p * 0.2).x + 0.26 * volumeNoise(p * 0.7).y + 0.12 * volumeNoise(p * 2.1).z;
float depth = min(wear, 1.0) * 0.62 + 0.12 - ragged;
float burn = smoothstep(0.0, 0.05, depth) * mix(0.45, 1.0, bare);
float rim = smoothstep(-0.05, -0.01, depth) * (1.0 - smoothstep(0.0, 0.03, depth)) * bare;
made.base = mix(made.base, vec3(0.018, 0.016, 0.015), 0.65 * burn);
made.base = mix(made.base, BARE_METAL, 0.55 * rim);
made.material = mix(made.material, vec3(0.3 * made.material.x, 0.1, 0.95), burn);
return made;
}
vec3 noDarker(vec3 colour, float least) {
return colour * max(1.0, least / max(dot(colour, LUMA), 1e-4));
}
Paint varied(Paint paint, Spot spot, float wear, float mask) {
Paint made = paint;
float bare = (1.0 - TEAM_KEPT * smoothstep(0.0, 0.5, mask)) * (1.0 - 0.9 * paint.material.x);
if (look(LOOK_SHADE)) { made = shaded(made, spot, bare); }
if (look(LOOK_DETAIL)) { made = detailed(made, spot, bare); }
if (look(LOOK_WEAR)) { made = weathered(made, spot, bare); }
if (look(LOOK_DUST)) { made = dusted(made, spot, bare); }
if (look(LOOK_DAMAGE)) { made = scorched(made, spot, wear, bare); }
made.base = noDarker(made.base, mix(KEPT, KEPT_BURNT, min(wear, 1.0)) * spot.bright);
return made;
}
`;

/** include/unit-wear.glsl */
export const UNIT_WEAR_GLSL = `float spaceCell(vec3 i) {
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
const float DENT = 2.5;
const float DENT_SHARE = 0.12;
vec3 dented(vec3 at, Worn worn) {
if (worn.wear < 0.05 || dot(at, at) < 0.01) { return at; }
float bump = spaceNoise(at * 0.1 + worn.pattern) * 2.0 - 1.0;
float reach = min(DENT, DENT_SHARE * length(at));
return at + normalize(at) * bump * reach * min(worn.wear * 0.8, 1.0);
}
float burnt(vec3 at, vec2 worn) {
float resistance = 0.35 + 1.3 * spaceNoise(at * 0.1 + worn.y);
return 0.8 * smoothstep(0.0, resistance, worn.x);
}
float teamThroughSoot(float burn) {
return 1.0 - 0.5 * burn;
}
vec3 sooty(vec3 base, float burn) {
vec3 soot = 0.25 * dot(base, LUMA) + vec3(0.024, 0.021, 0.018);
return mix(base, soot, burn);
}
vec3 burntSurface(vec3 other, float burn) {
return mix(other, vec3(0.0, 0.25, 0.83), burn) + vec3(0.0, 0.0, 0.5 * burn);
}
`;

/** include/water-depth.glsl */
export const WATER_DEPTH_GLSL = `${CLOUD_NOISE_GLSL}
${WATER_BODY_GLSL}
const float FOAM_WIDTH = 46.0;
float foamAt(vec2 world, float shore, float footprint) {
if (shore < 0.0 || shore > FOAM_WIDTH) return 0.0;
float t = frame.waterFresnel.z;
float broad = cloudNoise(world / 85.0 + 7.0);
float middle = cloudNoise(world / 23.0 + vec2(t * 0.004, 0.0));
vec2 turned = vec2(dot(world, vec2(0.8, 0.6)), dot(world, vec2(-0.6, 0.8)));
float fine = cloudNoise(turned / 9.0 - vec2(0.0, t * 0.01));
float finest = cloudNoise(turned.yx / 3.7 + vec2(t * 0.006, 0.0));
float edge = 1.0 - smoothstep(0.0, 2.0 + 12.0 * broad, shore + 5.0 - 5.0 * (middle + finest));
float phase = shore / 20.0 + t * 0.02 + broad * 1.4 + middle * 0.5;
float off = 1.0 - shore / FOAM_WIDTH;
float roll = 0.5 * pow(0.5 + 0.5 * cos(phase * 6.2832 * 0.8), 5.0) * off * off;
float torn = smoothstep(0.36, 0.62, 0.4 * middle + 0.35 * fine + 0.25 * finest);
return clamp(max(edge, roll) * torn, 0.0, 1.0) * mix(1.0, 0.7, smoothstep(1.0, 4.0, footprint));
}
vec3 inWater(vec3 ground, vec2 world, float depth, float slope, float footprint) {
if (!look(LOOK_WATER) || frame.water.w < 0.5 || depth <= 0.0) return ground;
float foam = foamAt(world, depth / max(slope, 0.02), footprint);
return mix(waterBody(ground, depth, 1.0), vec3(0.80, 0.84, 0.86), 0.75 * foam);
}
`;

/** include/water-over.glsl */
export const WATER_OVER_GLSL = `const float SHORE_DEPTH = 3.0;
const vec3 WATER_SKY = vec3(0.55, 0.66, 0.80);
#ifdef WAVES_IN_MATTER
const float WAVE_LAYER = 6.0;
vec3 waveTexel(vec2 uv, float level) {
return textureLod(matterTexture, vec3(uv * 0.5, WAVE_LAYER), level).rgb;
}
#else
uniform sampler2D waveTexture;
vec3 waveTexel(vec2 uv, float level) {
return textureLod(waveTexture, uv, level).rgb;
}
#endif
const float WAVE_SIZE = 256.0;
const float WAVE_AMPLITUDE = 0.9;
const float WAVE_DRIFT = 0.001;
vec3 waveNormal(vec2 world, float footprint) {
if (!effect(FX_WATER_WAVES) && !look(LOOK_WATER)) return vec3(0.0, 1.0, 0.0);
float drift = frame.waterFresnel.z * WAVE_DRIFT;
vec3 sum = vec3(0.0);
float scale = 1.0 / 1024.0;
float strength = WAVE_AMPLITUDE;
for (int i = 0; i < 4; i++) {
vec2 uv = world * scale + vec2(i == 1 ? -drift : drift);
float level = max(log2(footprint * scale * WAVE_SIZE), 0.0);
sum += (waveTexel(uv, level) * 2.0 - 1.0) * strength;
scale *= 3.0;
strength *= WAVE_AMPLITUDE;
}
return normalize(sum).xzy;
}
float shoreCover(float depth, float change) {
return clamp(depth / max(change, 1e-4) + 0.5, 0.0, 1.0);
}
float shallowScale(float depth, vec3 v) {
return clamp(depth / max(v.y, 0.05) / SHORE_DEPTH, 0.0, 1.0);
}
vec4 livelyWater(vec3 colour, float below, vec3 v, vec3 n, float fresnel, float shallow) {
float facing = dot(n.xz, normalize(frame.sun.xz + 1e-4));
float share = clamp(fresnel + shallow * (0.02 + 0.25 * max(facing, 0.0)), 0.0, 0.6);
vec3 h = normalize(frame.sun.xyz + v);
float glitter = pow(max(dot(n, h), 0.0), 60.0) * shallow;
float lee = 1.0 - 0.6 * max(-facing, 0.0) * shallow;
vec3 lit = mix(colour, airColour(), share) + frame.waterSpecular.rgb * glitter * 0.6;
return vec4(lit, 1.0 - below * (1.0 - share) * lee);
}
vec4 waterOver(vec3 v, vec3 n, float shallow) {
float cosine = max(dot(v, n), 0.0);
float angle = 1.0 - cosine;
float ambient = smoothstep(-1.3, 0.0, -cosine) * frame.waterBase.w;
float share = 0.1 + 0.1 * frame.waterAbsorb.w * shallow;
vec3 colour = (frame.water.rgb * 0.4 + vec3(ambient)) * share;
float below = 1.0 - share;
if (effect(FX_WATER_SKY)) {
float fresnel = clamp((frame.waterSpecular.w + frame.waterFresnel.x * pow(angle, frame.waterFresnel.y)) * shallow, 0.0, 1.0);
if (look(LOOK_WATER)) return livelyWater(colour, below, v, n, fresnel, shallow);
colour = mix(colour, WATER_SKY, fresnel);
below *= 1.0 - fresnel;
vec3 mirrored = reflect(-frame.sun.xyz, n);
float highlight = angle * pow(max(dot(mirrored, v), 0.0), frame.waterMin.w) * shallow;
colour += frame.waterSpecular.rgb * highlight;
}
return vec4(colour, 1.0 - below);
}
vec4 tonedOver(vec4 c) {
if (!look(LOOK_TONE)) return c;
float a = max(c.a, 1e-3);
return vec4(toned(c.rgb / a) * a, c.a);
}
vec4 waterWith(vec2 world, vec3 n, float depth, float cover) {
vec3 p = vec3(world.x, 0.0, world.y);
vec3 v = normalize(frame.eye.xyz - p);
vec4 c = tonedOver(waterOver(v, n, shallowScale(depth, v))) * cover;
return vec4(mix(c.rgb, HAZE_COLOUR * c.a, hazeAt(p)), c.a);
}
vec4 waterAt(vec2 world, float depth, float cover, float footprint) {
return waterWith(world, waveNormal(world, footprint), depth, cover);
}
`;

/** jet.frag */
export const JET_FRAG = `${FRAGMENT_GLSL}
${NOISE_GLSL}
in vec2 vPlace;
flat in vec3 vColour;
flat in float vFlow;
float flame(float across, float along) {
float flare = max(1.0 - along * 5.0, 0.0);
float width = 0.68 * (1.0 - 0.8 * smoothstep(0.4, 1.0, along)) + 0.3 * flare * flare;
float body = 1.0 - smoothstep(0.4 * width, width, abs(across));
return 0.92 * pow(1.0 - along, 1.3) * body;
}
void main() {
float across = vPlace.x;
float along = vPlace.y;
vec2 at = vec2(across * 0.5, vFlow - along);
float sway = 0.4 * (noise(at * 5.0) - 0.5);
float flicker = 0.04 + 0.07 * noise(at * 25.0);
float light = flame(across + sway, along * (1.0 - flicker));
if (classMode()) {
if (light < 0.5) discard;
fragColour = classColour(CLASS_EFFECT, 0u);
return;
}
fragColour = vec4(light * vColour + pow(light, 5.0), 0.0);
}
`;

/** jet.vert */
export const JET_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 startWidth;
layout(location = 1) in vec4 directionLength;
layout(location = 2) in vec4 colour;
out vec2 vPlace;
flat out vec3 vColour;
flat out float vFlow;
void main() {
int i = gl_VertexID;
float across = i == 2 || i == 4 || i == 5 ? 1.0 : -1.0;
float along = i == 1 || i == 2 || i == 4 ? 1.0 : 0.0;
vec3 forward = normalize(directionLength.xyz);
vec3 side = cross(forward, frame.eye.xyz - startWidth.xyz);
vec3 right = dot(side, side) > 1e-6 ? normalize(side) : vec3(1.0, 0.0, 0.0);
gl_Position = clipOf(startWidth.xyz + forward * along * directionLength.w + right * across * startWidth.w);
vPlace = vec2(across, along);
vColour = colour.rgb;
vFlow = mod(frame.waterFresnel.z, 512.0) * 0.1;
}
`;

/** light.frag */
export const LIGHT_FRAG = `${SHARED_GLSL}
${LIGHT_FALLOFF_GLSL}
in vec2 vGround;
flat in vec4 vStart;
flat in vec4 vEnd;
flat in vec4 vColour;
layout(location = 0) out vec4 colourSum;
layout(location = 1) out vec4 placeSum;
void main() {
vec3 line = vEnd.xyz - vStart.xyz;
float radius = vStart.w;
float t = clamp(dot(vGround - vStart.xz, line.xz) / max(dot(line.xz, line.xz), 1e-3), 0.0, 1.0);
vec3 nearest = vStart.xyz + line * t;
vec2 towards = nearest.xz - vGround;
vec3 colour = vColour.rgb * mix(vEnd.w, vColour.w, t) * lightFalloff(length(towards) / radius);
float weight = dot(colour, LUMA);
colourSum = vec4(colour, radius * weight);
placeSum = vec4(towards.x, nearest.y, towards.y, 1.0) * weight;
}
`;

/** light.vert */
export const LIGHT_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 startRadius;
layout(location = 1) in vec4 endStrength;
layout(location = 2) in vec4 colourStrength;
out vec2 vGround;
flat out vec4 vStart;
flat out vec4 vEnd;
flat out vec4 vColour;
const vec2 CORNERS[6] = vec2[6](vec2(0, -1), vec2(1, -1), vec2(0, 1), vec2(0, 1), vec2(1, -1), vec2(1, 1));
void main() {
vec2 line = endStrength.xz - startRadius.xz;
float reach = length(line);
vec2 along = reach > 1e-3 ? line / reach : vec2(1.0, 0.0);
vec2 side = vec2(-along.y, along.x);
vec2 corner = CORNERS[gl_VertexID];
float radius = startRadius.w * (look(LOOK_GLOW) ? 1.6 : 1.0);
vGround = mix(startRadius.xz - along * radius, endStrength.xz + along * radius, corner.x) + side * corner.y * radius;
vStart = vec4(startRadius.xyz, radius);
vEnd = endStrength;
vColour = colourStrength;
gl_Position = vec4((vGround - frame.lights.xy) * frame.lights.zw, 0.0, 1.0);
}
`;

/** minimap-dot.frag */
export const MINIMAP_DOT_FRAG = `${FRAGMENT_GLSL}
in vec2 vLocal;
flat in vec3 vColour;
flat in float vHollow;
flat in float vHalf;
void main() {
float inside = vHalf - max(abs(vLocal.x), abs(vLocal.y));
if (vHollow > 0.0 && inside > vHollow) discard;
fragColour = vec4(vColour, 1.0);
}
`;

/** minimap-dot.vert */
export const MINIMAP_DOT_VERT = `${VERTEX_GLSL}
${MINIMAP_GLSL}
uniform sampler2D teams;
layout(location = 0) in vec4 dot_;
out vec2 vLocal;
flat out vec3 vColour;
flat out float vHollow;
flat out float vHalf;
const uint DOT_RADAR = 1u;
const uint DOT_GHOST = 2u;
const uint DOT_SELECTED = 3u;
const vec3 RADAR_COLOUR = vec3(0.75, 0.75, 0.75);
void main() {
uint code = uint(dot_.w);
uint kind = code / 256u;
float ratio = minimap.map.z;
float perElmo = minimap.rect.z / minimap.map.x;
float size = clamp(dot_.z * 2.0 * perElmo, 2.0 * ratio, 9.0 * ratio);
if (kind == DOT_RADAR) size = 2.0 * ratio;
vec2 corner = QUAD[gl_VertexID] * 2.0 - 1.0;
vHalf = size * 0.5;
vLocal = corner * vHalf;
gl_Position = minimapClip(toMinimap(dot_.xy) + vLocal);
vColour = texelFetch(teams, ivec2(int(code % 256u), 0), 0).rgb;
if (kind == DOT_RADAR) vColour = RADAR_COLOUR;
if (kind == DOT_SELECTED) vColour = vec3(1.0);
vHollow = kind == DOT_GHOST ? ratio : 0.0;
}
`;

/** minimap-line.frag */
export const MINIMAP_LINE_FRAG = `${FRAGMENT_GLSL}
void main() {
fragColour = vec4(1.0, 1.0, 1.0, 0.85);
}
`;

/** minimap-line.vert */
export const MINIMAP_LINE_VERT = `${VERTEX_GLSL}
${MINIMAP_GLSL}
vec2 outlineCorner(int k) {
vec4 pair = minimap.corners[(k % 4) / 2];
return k % 2 == 1 ? pair.zw : pair.xy;
}
void main() {
vec2 a = toMinimap(outlineCorner(gl_InstanceID));
vec2 b = toMinimap(outlineCorner(gl_InstanceID + 1));
vec2 along = b - a;
float span = max(length(along), 1e-6);
vec2 normal = vec2(-along.y, along.x) / span;
vec2 q = QUAD[gl_VertexID];
gl_Position = minimapClip(a + along * q.x + normal * (q.y - 0.5) * minimap.map.z);
}
`;

/** minimap-order-line.frag */
export const MINIMAP_ORDER_LINE_FRAG = `${FRAGMENT_GLSL}
in vec4 vColour;
void main() {
fragColour = vColour;
}
`;

/** minimap-order-line.vert */
export const MINIMAP_ORDER_LINE_VERT = `${VERTEX_GLSL}
${MINIMAP_GLSL}
layout(location = 0) in vec4 a;
layout(location = 1) in vec4 b;
layout(location = 2) in vec4 colour;
out vec4 vColour;
void main() {
vec2 p = toMinimap(a.xz);
vec2 q = toMinimap(b.xz);
vec2 along = q - p;
float span = max(length(along), 1e-6);
vec2 normal = vec2(-along.y, along.x) / span;
vec2 c = QUAD[gl_VertexID];
gl_Position = minimapClip(p + along * c.x + normal * (c.y - 0.5) * minimap.map.z);
vColour = vec4(colour.rgb, 0.9);
}
`;

/** minimap-shape.frag */
export const MINIMAP_SHAPE_FRAG = `${FRAGMENT_GLSL}
in vec2 vLocal;
flat in vec2 vHalf;
flat in vec4 vFill;
flat in vec4 vLine;
flat in vec2 vParams;
float outside() {
if (vParams.x == 1.0) {
vec2 q = abs(vLocal) - vHalf;
return max(q.x, q.y);
}
return (length(vLocal / vHalf) - 1.0) * min(vHalf.x, vHalf.y);
}
void main() {
float d = outside();
if (d > 0.0) discard;
fragColour = d > -vParams.y ? vLine : vFill;
}
`;

/** minimap-shape.vert */
export const MINIMAP_SHAPE_VERT = `${VERTEX_GLSL}
${MINIMAP_GLSL}
layout(location = 0) in vec4 geometry;
layout(location = 1) in vec4 fill;
layout(location = 2) in vec4 line;
layout(location = 3) in vec4 params;
out vec2 vLocal;
flat out vec2 vHalf;
flat out vec4 vFill;
flat out vec4 vLine;
flat out vec2 vParams;
void main() {
vec2 half_ = geometry.zw * minimap.rect.zw / minimap.map.xy;
float width = params.y * minimap.map.z;
vLocal = (QUAD[gl_VertexID] * 2.0 - 1.0) * (half_ + width);
gl_Position = minimapClip(toMinimap(geometry.xy) + vLocal);
vHalf = half_;
vFill = fill;
vLine = line;
vParams = vec2(params.x, width);
}
`;

/** minimap.frag */
export const MINIMAP_FRAG = `${FRAGMENT_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
${SEA_FLOOR_GLSL}
${MINIMAP_GLSL}
${FOG_SHADE_GLSL}
uniform sampler2D mapTexture;
in vec2 vUv;
void main() {
vec2 world = vUv * minimap.map.xy;
vec3 picture = texture(mapTexture, vUv).rgb;
vec3 c = picture * seaFloor(vec3(1.0), 1.0, terrainAt(world.x, world.y));
fragColour = vec4(fogged(c, world), 1.0);
}
`;

/** minimap.vert */
export const MINIMAP_VERT = `${VERTEX_GLSL}
${MINIMAP_GLSL}
out vec2 vUv;
void main() {
vUv = QUAD[gl_VertexID];
gl_Position = minimapClip(vUv * minimap.rect.zw);
}
`;

/** model-shadow.frag */
export const MODEL_SHADOW_FRAG = `${PRECISION_GLSL}
uniform sampler2D tex2;
in vec2 vUv;
void main() {
#ifndef WHOLE
if (texture(tex2, vUv).a < 0.5) discard;
#endif
}
`;

/** model.frag */
export const MODEL_FRAG = `${FRAGMENT_GLSL}
${SUNLIGHT_GLSL}
${LIGHTS_AT_GLSL}
${UNIT_STATES_GLSL}
${UNIT_WEAR_GLSL}
${UNIT_GROUND_GLSL}
${BUILD_GRID_GLSL}
#if defined(LOOKS) && !defined(FEATURES)
#define VARIETY
${UNIT_VARIETY_GLSL}
#endif
const float MIN_ROUGHNESS = 0.04;
const float ENV_AMBIENT = 0.23;
#ifdef FEATURES
const float BRIGHTNESS = 1.3;
const bool UNITS = false;
#else
const float BRIGHTNESS = 1.5;
const bool UNITS = true;
#endif
const float LIGHTS_ON_MODELS = 1.6;
const vec3 ENV_ZENITH = vec3(0.70, 0.66, 0.58);
const vec3 ENV_HORIZON = vec3(0.62, 0.58, 0.50);
const vec3 ENV_GROUND = vec3(0.30, 0.27, 0.22);
const float NANO_LINE = 100.0;
const vec4 GHOST_FREE = vec4(0.7, 1.0, 1.0, 0.4);
const vec4 GHOST_BLOCKED = vec4(1.0, 0.5, 0.5, 0.4);
const vec4 GHOST_QUEUED = vec4(0.9, 0.9, 0.9, 0.3);
const float CLOAKED = 3.0;
vec3 mappedNormal(vec3 n, vec3 dpx, vec3 dpy, vec2 duvx, vec2 duvy, vec3 texel) {
vec3 dp2perp = cross(dpy, n);
vec3 dp1perp = cross(n, dpx);
vec3 t = dp2perp * duvx.x + dp1perp * duvy.x;
vec3 b = dp2perp * duvx.y + dp1perp * duvy.y;
float scale = inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-20));
vec3 local = texel * 2.0 - 1.0;
return normalize(t * scale * local.x + b * scale * local.y + n * local.z);
}
const vec3 BRIGHT_ZENITH = vec3(1.10, 1.14, 1.22);
const vec3 BRIGHT_HORIZON = vec3(0.74, 0.72, 0.68);
const vec3 BRIGHT_GROUND = vec3(0.16, 0.14, 0.12);
vec3 brightEnvironment(vec3 r, float roughness) {
vec3 sharp = r.y >= 0.0 ? mix(BRIGHT_HORIZON, BRIGHT_ZENITH, smoothstep(0.0, 0.7, r.y))
: mix(BRIGHT_HORIZON, BRIGHT_GROUND, smoothstep(0.0, 0.3, -r.y));
return mix(sharp, (BRIGHT_ZENITH + BRIGHT_HORIZON + BRIGHT_GROUND) / 3.0, roughness);
}
vec3 shoulder(vec3 c) {
float peak = max(c.r, max(c.g, c.b));
if (peak <= 0.7) return c;
float over = peak - 0.7;
return c * (0.7 + 0.3 * over / (over + 0.3)) / peak;
}
const float RIM = 0.35;
const float TEAM_GLOW = 0.14;
vec3 standingOut(vec3 colour, vec3 team, float mask, vec3 n, vec3 v) {
if (!UNITS || !look(LOOK_UNITS)) return colour;
float up = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
vec3 shaped = colour * mix(0.62, 1.22, up * up) + team * mask * mask * TEAM_GLOW;
vec3 rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0) * up * RIM * vec3(0.80, 0.95, 1.15);
return shoulder(shaped + rim);
}
vec3 hazedModel(vec3 colour, vec3 p) {
return mix(mix(colour, toned(colour), 0.5), HAZE_COLOUR, hazeAt(p));
}
vec3 unitTint(vec3 tint) {
return UNITS ? mix(vec3(1.0), tint, 0.5) : tint;
}
vec3 environment(vec3 r, float roughness) {
if (UNITS && look(LOOK_UNITS)) return brightEnvironment(r, roughness);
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
vec3 barShading(vec3 albedo, vec3 other, vec3 n, vec3 v, float ao, float sunlight, Around near) {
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
vec3 brighter = dot(diffuseSun, LUMA) >= dot(specularSun, LUMA) ? diffuseSun : specularSun;
vec3 light = brighter * groundedTint(unitTint(sunTint(sunlight)), sunTint(sunlight), near);
vec3 highlight = fresnel * visibility * distribution * light * nDotL * shadow * compensation;
vec3 direct = light * ((1.0 - fresnel) * (1.0 - metal) * albedo) * nDotL * shadow + highlight;
vec3 fresnelAmbient = f0 + (max(f90 - vec3(roughness), f0) - f0) * pow(1.0 - nDotV, 5.0);
vec3 kD = (1.0 - fresnelAmbient) * (1.0 - metal);
vec3 plain = frame.modelAmbient.rgb * (1.0 - ENV_AMBIENT);
vec3 ambient = groundedAmbient(plain * skyLight(n) * unitTint(ambientTint()), plain * SKY_ABOVE * ambientTint(), n, near);
vec3 rv = mix(reflect(-v, n), n, r4);
vec3 reflection = groundedReflection(environment(rv, roughness), rv, roughness, near) * (1.0 - roughness);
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
#ifdef VARIETY
flat in float vUnit;
in vec3 vRestNormal;
flat in vec4 vTurn;
Spot spotOf(float luma, vec3 ground) {
float broad = dot(texture(tex1, vUv, 3.0).rgb, LUMA);
vec3 normal = normalize(dot(vRestNormal, vRestNormal) > 0.0 ? vRestNormal : vec3(0.0, 1.0, 0.0));
float pixel = length(fwidth(vRest)) * 0.6;
float tall = vDrawHeight < 0.0 ? -vDrawHeight : UNKNOWN_HEIGHT;
vec3 at = plane(vRest, normal);
return Spot(vRest, normal, vModel.y, luma, 1.0 - vAo, luma - broad, vUnit, pixel, ground, tall, unitDice(vUnit), at, plateAt(at, vUnit));
}
#endif
vec3 treeLuma(vec3 c, float id) {
float saturation = clamp(dot(abs(c - c.gbr), vec3(1.0)), 0.0, 1.0);
return fract(id * vec3(0.01, 0.013, 0.017) - 0.5) * saturation + 1.0;
}
vec3 shadingNormal(vec3 facing) {
if (!effect(FX_NORMAL_MAPS)) return facing;
vec3 bump = texture(normalTex, vUv).xyz;
return mappedNormal(facing, dFdx(vWorld), -dFdy(vWorld), dFdx(vUv), -dFdy(vUv), bump);
}
const float SHOT_BRIGHTNESS = 0.8;
vec3 shotShading(vec3 lit, vec3 albedo, float nDotL, float sunlight) {
return max(lit, albedo * (frame.modelAmbient.rgb + frame.modelDiffuse.rgb * nDotL * sunlight) * SHOT_BRIGHTNESS);
}
void main() {
vec4 c = texture(tex1, vUv);
vec4 other = texture(tex2, vUv);
bool building = vDrawHeight >= 0.0 && vDrawHeight < 1e8;
#ifndef WHOLE
float threshold = dither(pixel());
bool shown = vFade > 1.0 ? threshold >= vFade - 1.0 : threshold < vFade;
if (!shown || other.a < 0.5) discard;
#endif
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
float burn = burnt(vRest, vWorn) * (1.0 - 0.9 * other.r);
base = sooty(base, burn);
mask *= teamThroughSoot(burn);
material = burntSurface(material, burn);
}
vec3 facing = normalize(dot(vNormal, vNormal) > 0.0 ? vNormal : vec3(0.0, 1.0, 0.0));
vec3 n = shadingNormal(facing);
vec3 ground = groundUnder(vWorld);
#ifdef VARIETY
if (look(LOOK_VARIETY)) {
Spot spot = spotOf(dot(c.rgb, LUMA), ground);
Paint paint = varied(Paint(base, material, spot.normal), spot, vWorn.x, mask);
if (vBuilt >= 0.0) {
base = paint.base;
material = paint.material;
n = normalize(n + rotateBy(vTurn, paint.normal - spot.normal));
}
}
#endif
vec3 albedo = mix(base, team, mask);
vec3 perPixel = fwidth(vWorld);
vec3 v = normalize(frame.eye.xyz - vWorld);
float nDotL = clamp(dot(n, frame.sun.xyz), 0.0, 1.0);
float sunlight = sunlightAt(vWorld, facing);
Around near = around(ground, mask, n, sunlight);
vec3 shade = barShading(albedo, material, n, v, vAo * footShade(vModel.y), sunlight, near);
shade = groundedRange(standingOut(shade, team, mask, n, v), near);
#ifndef FEATURES
if (vBuilt < 0.0) shade = shotShading(shade, albedo, nDotL, sunlight);
#endif
#ifdef GHOST
if (vBuilt > CLOAKED) {
vec4 veiled = cloaked(shade, team, vModel, clamp(dot(n, v), 0.0, 1.0), vBuilt - CLOAKED);
fragColour = vec4(hazedModel(veiled.rgb, vWorld), veiled.a);
return;
}
vec4 tint = vBuilt > 1.5 ? GHOST_QUEUED : (vBuilt > 0.5 ? GHOST_BLOCKED : GHOST_FREE);
fragColour = vec4(hazedModel(shade, vWorld) * tint.rgb, tint.a);
return;
#endif
shade += lightsAt(vWorld, n, albedo) * LIGHTS_ON_MODELS;
if (building) {
float h = clamp(vModel.y / vDrawHeight, 0.0, 1.0);
float line = gridLine(vWorld, perPixel);
shade = nanoframe(shade, team, h, clamp(vBuilt, 0.0, 1.0), nDotL, vModel, line);
}
#ifndef FEATURES
if (vBuilt > 1.0) shade = paralysed(shade, vModel, vBuilt - 1.0);
#endif
fragColour = vec4(hazedModel(shade, vWorld), 1.0);
}
`;

/** model.vert */
export const MODEL_VERT = `${VERTEX_GLSL}
${UNIT_WEAR_GLSL}
#if defined(LOOKS) && !defined(FEATURES) && !defined(SHADOW)
#define VARIETY
#endif
uniform sampler2D palette;
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec2 uv;
layout(location = 3) in uint piece;
layout(location = 4) in vec4 place;
layout(location = 5) in vec4 turn;
layout(location = 6) in vec4 extra;
#ifdef LOOKS
invariant gl_Position;
#endif
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUv;
flat out uint vTeam;
flat out float vFade;
out float vAo;
flat out float vDrawHeight;
out vec3 vModel;
flat out float vBuilt;
out vec3 vRest;
flat out vec2 vWorn;
#ifdef VARIETY
flat out float vUnit;
out vec3 vRestNormal;
flat out vec4 vTurn;
vec4 turnedBy(vec4 then, vec4 first) {
return vec4(then.w * first.xyz + first.w * then.xyz + cross(then.xyz, first.xyz), then.w * first.w - dot(then.xyz, first.xyz));
}
#endif
#ifdef FEATURES
uniform vec4 surface;
#endif
float modelScale(float id) {
#ifdef FEATURES
if (surface.w > 0.5) return fract(id * 0.01) * 0.2 + 0.9;
#endif
return 1.0;
}
void main() {
int p = (int(extra.z) + int(piece)) * 4;
vec4 q0 = tableTexel(palette, p);
vec4 t0 = tableTexel(palette, p + 1);
vec4 q1 = tableTexel(palette, p + 2);
vec4 t1 = tableTexel(palette, p + 3);
float a = frame.pieces.x;
vec4 q = normalize(mix(dot(q0, q1) < 0.0 ? -q0 : q0, q1, a));
Worn worn = wornTeam(place.w);
vec3 model = (rotateBy(q, dented(position, worn)) + mix(t0.xyz, t1.xyz, a)) * modelScale(extra.w);
vec3 world = place.xyz + rotateBy(turn, model);
#ifdef SHADOW
vec4 clip = toGl(frame.shadow * vec4(world, 1.0));
#else
vec4 clip = clipOf(world);
#endif
gl_Position = t1.w > 0.5 ? HIDDEN : clip;
vWorld = world;
vNormal = rotateBy(turn, rotateBy(q, normal));
vUv = vec2(uv.x, 1.0 - uv.y);
vTeam = worn.team;
vWorn = vec2(worn.wear, worn.pattern);
vRest = position;
#ifdef VARIETY
vUnit = worn.unit;
vRestNormal = normal;
vTurn = turnedBy(turn, q);
#endif
vFade = extra.x;
vDrawHeight = extra.y;
vBuilt = extra.w;
vModel = model;
#ifdef FEATURES
vAo = 1.0;
#else
vAo = clamp(fract(uv.x * 16384.0), 0.1, 1.0);
#endif
}
`;

/** orb.frag */
export const ORB_FRAG = `${FRAGMENT_GLSL}
in vec3 vOut;
in vec3 vToEye;
flat in vec3 vRim;
flat in vec3 vHeart;
flat in vec3 vState;
const float PI = 3.14159265;
float cell(vec2 p, float seed) {
vec3 q = fract(vec3(p, seed) * 44.38975);
q += dot(q, q.yzx + 19.19);
return fract((q.x + q.y) * q.z);
}
float noise(vec2 p, float seed) {
vec2 i = floor(p);
vec2 f = fract(p);
vec2 u = f * f * (3.0 - 2.0 * f);
float low = mix(cell(i, seed), cell(i + vec2(1.0, 0.0), seed), u.x);
float high = mix(cell(i + vec2(0.0, 1.0), seed), cell(i + vec2(1.0, 1.0), seed), u.x);
return mix(low, high, u.y);
}
float cloud(vec2 p, float seed) {
float coarse = 0.64 * noise(p, seed) + 0.512 * noise(p * 1.8, seed);
if (!effect(FX_UNIT_STATE_NOISE)) { return coarse + 0.3686; }
return coarse + 0.4096 * noise(p * 3.24, seed) + 0.32768 * noise(p * 5.832, seed);
}
float arcs(float around, float height, vec3 state) {
float time = state.y;
float seed = state.z;
float mirrored = 1.0 - abs(fract(around) * 2.0 - 1.0);
vec2 bend = vec2(mirrored, height) * 3.0 + vec2(time * 0.3, time * 0.17);
vec2 at = vec2(mirrored + cloud(bend, seed) * 0.04, height + cloud(bend + vec2(7.3, 3.1), seed) * 0.03) * 2.0 - 1.0;
float strength = 0.06 + 0.18 * state.x;
int count = effect(FX_UNIT_STATE_NOISE) ? 4 : 2;
float light = 0.1;
for (int k = -count; k <= count; k++) {
float x = at.x - 0.16 * float(k);
float y = at.y + 2.0 * float(k);
light += abs(strength / (x + 3.0 * cloud(vec2(x + time, y + 0.3 * time), seed) - 1.9));
}
return light;
}
vec2 globe(vec3 n) {
return vec2(atan(n.z, n.x) / (2.0 * PI) + 0.5, 1.0 - acos(clamp(n.y, -1.0, 1.0)) / PI);
}
void main() {
if (classMode()) {
fragColour = vec4(float(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
return;
}
vec3 n = normalize(vOut);
float time = vState.y;
float facing = clamp(dot(n, normalize(vToEye)), 0.0, 1.0);
vec3 base = mix(vRim, vHeart, facing);
vec2 spin = vec2(cos(time * 0.5), sin(time * 0.5));
vec3 turned = vec3(n.x * spin.x + n.z * spin.y, n.y, n.z * spin.x - n.x * spin.y);
float pole = smoothstep(0.45, 0.85, abs(n.y));
float light = 0.0;
if (pole < 1.0) { vec2 at = globe(turned); light += arcs(at.x, at.y, vState) * (1.0 - pole); }
if (pole > 0.0) { vec2 at = globe(vec3(turned.x, -turned.z, turned.y)); light += arcs(at.x, at.y, vState) * pole; }
float peak = clamp(light, 0.0, 3.0) / 3.0;
vec3 colour = base * light * mix(vec3(1.0), mix(base, vec3(1.0), 0.35) / (base + 0.001), peak);
colour += base * (pow(1.0 - facing, 2.5) * 0.8 + facing * facing * 0.6);
colour *= 1.2 * (1.0 + 0.08 * sin(time * 2.3) + 0.05 * sin(time * 5.7));
float alpha = min(length(colour), 1.0);
fragColour = vec4(min(colour, vec3(1.0)) * alpha, alpha);
}
`;

/** orb.vert */
export const ORB_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 centreRadius;
layout(location = 1) in vec4 rimDamage;
layout(location = 2) in vec4 heartPhase;
out vec3 vOut;
out vec3 vToEye;
flat out vec3 vRim;
flat out vec3 vHeart;
flat out vec3 vState;
const float PI = 3.14159265;
void main() {
int c = gl_VertexID % 6;
int cell = gl_VertexID / 6;
float side = float(cell % SCENE_ORB_SIDES) + (c == 2 || c == 4 || c == 5 ? 1.0 : 0.0);
float ring = float(cell / SCENE_ORB_SIDES) + (c == 1 || c == 2 || c == 4 ? 1.0 : 0.0);
float seconds = mod(frame.waterFresnel.z / 30.0, 1024.0);
float radius = centreRadius.w * 0.99 + sin(seconds) - 1.0;
vec3 eye = frame.eye.xyz - centreRadius.xyz;
float away = max(length(eye), radius);
vec3 ahead = eye / away;
vec3 right = normalize(cross(vec3(0.0, 1.0, 1e-3), ahead));
vec3 up = cross(ahead, right);
float turn = side / float(SCENE_ORB_SIDES) * 2.0 * PI;
float tilt = ring / float(SCENE_ORB_RINGS) * acos(radius / away);
vOut = ahead * cos(tilt) + (right * cos(turn) + up * sin(turn)) * sin(tilt);
vec3 world = centreRadius.xyz + vOut * radius;
gl_Position = clipOf(world);
vToEye = frame.eye.xyz - world;
vRim = rimDamage.rgb;
vHeart = heartPhase.rgb;
vState = vec3(rimDamage.w, seconds + heartPhase.w * 120.0, heartPhase.w * 5.2);
}
`;

/** order.frag */
export const ORDER_FRAG = `${FRAGMENT_GLSL}
in vec4 vColour;
in float vAlong;
flat in float vDashed;
const float DASH = 16.0;
const float GAP = 0.25;
void main() {
if (vDashed > 0.5) {
float time = frame.shots.x > -1e30 ? frame.shots.x : 0.0;
if (fract((vAlong - time) / DASH) < GAP) discard;
}
fragColour = classMode() ? classColour(CLASS_ORDER, 0u) : vColour;
}
`;

/** order.vert */
export const ORDER_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 a;
layout(location = 1) in vec4 b;
layout(location = 2) in vec4 colour;
out vec4 vColour;
out float vAlong;
flat out float vDashed;
const float NEAR = 1e-3;
const vec2 CORNERS[6] = vec2[6](vec2(0, -1), vec2(1, -1), vec2(1, 1), vec2(0, -1), vec2(1, 1), vec2(0, 1));
vec4 inFront(vec4 p, vec4 q) {
return p.w >= NEAR ? p : mix(p, q, (NEAR - p.w) / (q.w - p.w));
}
void main() {
vColour = colour;
vDashed = b.w;
vec4 ca = frame.viewProjection * vec4(a.xyz, 1.0);
vec4 cb = frame.viewProjection * vec4(b.xyz, 1.0);
vAlong = 0.0;
if (ca.w < NEAR && cb.w < NEAR) { gl_Position = HIDDEN; return; }
vec4 pa = inFront(ca, cb);
vec4 pb = inFront(cb, ca);
vec2 half_ = frame.viewport.xy * 0.5;
vec2 sa = pa.xy / pa.w * half_;
vec2 sb = pb.xy / pb.w * half_;
float len = length(sb - sa);
vec2 dir = len > 1e-4 ? (sb - sa) / len : vec2(1.0, 0.0);
vec2 normal = vec2(-dir.y, dir.x);
vec2 c = CORNERS[gl_VertexID];
vec4 end = c.x > 0.5 ? pb : pa;
vec2 s = (c.x > 0.5 ? sb : sa) + (normal * c.y + dir * (c.x * 2.0 - 1.0)) * a.w * 0.5;
gl_Position = toGl(vec4(s / half_ * end.w, end.z, end.w));
vAlong = c.x * len;
}
`;

/** projectile.vert */
export const PROJECTILE_VERT = `${VERTEX_GLSL}
${SHOT_VERTEX_GLSL}
${VIEW_GRID_GLSL}
layout(location = 0) in vec4 positionFrame;
layout(location = 1) in vec4 velocityBorn;
layout(location = 2) in vec3 acceleration;
layout(location = 3) in uint kindWeapon;
vec3 predicted(float k) {
return positionFrame.xyz + k * velocityBorn.xyz + (k * (k + 1.0) * 0.5) * acceleration;
}
float tailFrames(uint kind, float speed) {
return kind == 3u ? 1.4 + max(speed - 50.0, 0.0) * 0.035 : 3.0;
}
float shotWidth(uint weapon, uint kind) {
vec4 size = weaponSize(weapon);
if (kind == 3u && size.y > 0.0) return 3.2 * size.y;
return clamp(size.x, 1.5, 6.0) * 2.0;
}
const float MOST_TAIL = 10.0;
const float HIT_FRAMES = 2.0;
const float STREAK_WIDER = 3.4;
const float STREAK_FRAMES = 6.0;
void comet(uint weapon, uint kind, vec3 head, float k, bool streak, int corner) {
vec3 motion = velocityBorn.xyz + (k + 0.5) * acceleration;
float speed = length(motion);
if (kind == 3u && speed < 1e-3 && k > HIT_FRAMES) {
hide();
return;
}
float width = visibleWidth(shotWidth(weapon, kind), head, 7.0);
float most = (streak ? 2.0 * MOST_TAIL * width : kind == 3u ? 1e4 : MOST_TAIL * width) / max(speed, 1e-3);
float longest = streak ? STREAK_FRAMES : tailFrames(kind, speed);
float frames = min(min(longest, frame.shots.x - velocityBorn.w), most);
vRound = streak ? STREAK : COMET;
vColour.rgb = weaponColour(weapon, kind);
cometCorner(head - motion * frames, head, width * (streak ? STREAK_WIDER : 1.0), corner);
}
const uint CANNON = 1u;
const float LEAST_SHELL_PIXELS = 8.5;
void shell(uint weapon, vec3 head, float k, int corner) {
vec4 flame = weaponFlame(weapon);
vec3 motion = velocityBorn.xyz + (k + 0.5) * acceleration;
float speed = length(motion);
vec3 forward = speed > 1e-3 ? motion / speed : vec3(0.0, 1.0, 0.0);
float radius = 0.5 * visibleWidth(2.0 * flame.y, head, LEAST_SHELL_PIXELS);
float longer = mix(2.2, 6.5, min(speed / 25.0, 1.0));
float trail = min(flame.x, frame.shots.x - velocityBorn.w) * speed;
shellCorner(head, forward, radius, longer, trail, corner);
vRound = SHELL;
vColour = vec4(weaponColour(weapon, CANNON), fract(float(gl_InstanceID) * 0.618));
vPlace.yz = vec2(flame.z / flame.y, shellGrain(radius, head));
}
void shellGlow(uint weapon, vec3 head, int corner) {
float size = weaponFlame(weapon).y;
discCorner(head, 5.5 * size, corner);
vRound = SHELL_GLOW;
vColour = vec4(weaponColour(weapon, CANNON) * (look(LOOK_SHOTS) ? 0.24 : 0.08) * min(size / 5.0, 1.0), 1.0);
}
const float BLAZE_WIDTH = 0.17;
const float LOW_BLAZE_WIDTH = 0.145;
const float LOW_BLAZE_END = 0.88;
const float BLAZE_RISE = 0.09;
const float BLAZE_HALF_STEP = 0.8;
void blaze(float range, float k, float second, int corner) {
float age = frame.shots.x - velocityBorn.w - second * BLAZE_HALF_STEP;
float speed = length(velocityBorn.xyz);
float t = age * speed / max(range, 1.0);
bool fine = effect(FX_FINE_FIRE);
float width = range * mix(0.025, fine ? BLAZE_WIDTH : LOW_BLAZE_WIDTH, sqrt(max(t, 0.0)));
float left = 1.0 - second * smoothstep(1.3, 2.1, width / max(2.0 * speed, 1e-3));
if (age < 0.0 || t >= (fine ? 1.0 : LOW_BLAZE_END) || left < 0.4) {
hide();
return;
}
float seed = fract(float(gl_InstanceID) * 0.618 + 0.37 * second);
vec3 at = predicted(k - second * BLAZE_HALF_STEP) + vec3(0.0, BLAZE_RISE * (0.4 + 1.2 * seed) * range * t * t, 0.0);
vec3 forward = normalize(velocityBorn.xyz + vec3(0.0, 1e-4, 0.0));
vec3 way = mix(forward, vec3(0.0, 1.0, 0.0), (fine ? 0.7 : 0.45) * smoothstep(0.15, 0.7, t));
float size = visibleWidth(width * (0.75 + 0.5 * fract(seed * 7.0)), at, 3.0);
tongueCorner(at, way, size * left, mix(2.6, 1.3, smoothstep(0.0, 0.4, t)), corner);
vRound = BLAZE;
vColour = vec4(t, seed, 0.0, 1.0);
}
void torpedoWake(float radius, vec3 head, float k, int corner) {
float since = min(fract(frame.shots.x), frame.shots.x - velocityBorn.w);
if (since <= 0.0 || radius <= 0.0 || head.y > 0.0) {
hide();
return;
}
wakeCorner(predicted(k - since), head, vec2(since, 0.0), radius, float(gl_InstanceID % 64), corner);
}
float flicker() {
float seed = float(gl_InstanceID % 512) + 0.37 * floor(mod(frame.shots.x, 1024.0));
return 1.0 + 0.3 * fract(sin(seed * 12.9898) * 43758.5453);
}
bool isRocket(uint kind) {
return kind == 5u || kind == 6u;
}
void main() {
uint kind = kindWeapon & 0xffffu;
uint weapon = kindWeapon >> 16u;
float now = frame.shots.x;
float k = now - positionFrame.w;
int corner = gl_VertexID % 6;
bool second = gl_VertexID >= 6;
vClass = CLASS_SHOT;
vRound = 0u;
vPlace = vec3(0.0);
vec3 head = predicted(k);
if (kind == 0u || kind == 12u || now < velocityBorn.w || !inSight(head)) {
hide();
return;
}
if (isRocket(kind)) {
vec4 flame = weaponFlame(weapon);
vec3 motion = velocityBorn.xyz + (k + 0.5) * acceleration;
vec3 along = dot(motion, motion) > 1e-8 ? normalize(motion) : vec3(0.0, 1.0, 0.0);
vec3 root = head - along * flame.w;
if (second) {
if (flame.z <= 0.0) {
hide();
return;
}
discCorner(root - along * flame.x * 0.4, flame.z * 2.2, corner);
vRound = GLOW;
vColour = vec4(weaponFlameColour(weapon, 2), 1.0);
return;
}
segmentCorner(root - along * flame.x * flicker(), root, visibleWidth(flame.y * 2.0, head, 2.0), corner);
vRound = FLAME;
vColour = vec4(weaponFlameColour(weapon, 0), 1.0);
vPlace = weaponFlameColour(weapon, 1);
return;
}
if (kind == 8u) {
blaze(weaponFlame(weapon).x, k, second ? 1.0 : 0.0, corner);
return;
}
bool isShell = kind == CANNON && weaponFlame(weapon).y > 0.0;
if (isShell) {
if (second) shellGlow(weapon, head, corner);
else shell(weapon, head, k, corner);
return;
}
bool streak = second && look(LOOK_SHOTS) && kind != 7u;
if ((second && !streak) || (kind == CANNON && weaponHarmless(weapon))) {
hide();
return;
}
if (kind == 7u) torpedoWake(weaponFlame(weapon).y, head, k, corner);
else comet(weapon, kind, head, k, streak, corner);
}
`;

/** range-ring.frag */
export const RANGE_RING_FRAG = `${FRAGMENT_GLSL}
in vec4 vColour;
void main() {
fragColour = classMode() ? classColour(CLASS_SELECTION, 0u) : vColour;
}
`;

/** range-ring.vert */
export const RANGE_RING_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${GROUND_AT_GLSL}
layout(location = 0) in vec4 ring;
layout(location = 1) in vec4 tint;
layout(location = 2) in vec4 arc;
out vec4 vColour;
const uint SEGMENTS = uint(SCENE_RANGE_SEGMENTS);
const float LIFT = float(SCENE_RANGE_LIFT);
const float LIFT_PER_DISTANCE = float(SCENE_RANGE_LIFT_PER_DISTANCE);
void main() {
const uvec2 corners[6] = uvec2[6](uvec2(0, 0), uvec2(1, 0), uvec2(0, 1), uvec2(1, 0), uvec2(1, 1), uvec2(0, 1));
uint index = uint(gl_VertexID);
uvec2 c = corners[index % 6u];
uint segment = index / 6u + c.x;
float angle = mix(arc.x, arc.y, float(segment) / float(SEGMENTS));
vec2 direction = vec2(cos(angle), sin(angle));
vec2 middle = ring.xy + direction * ring.z;
float ground = groundAt(middle.x, middle.y);
float away = distance(frame.eye.xyz, vec3(middle.x, ground, middle.y));
float height = ground + LIFT + away * LIFT_PER_DISTANCE;
float reach = 0.5 * ring.w * away / frame.viewport.w;
vec2 p = middle + direction * reach * (c.y == 1u ? 1.0 : -1.0);
gl_Position = clipOf(vec3(p.x, height, p.y));
vColour = tint;
if (arc.w > 0.0) {
float centre = distance(frame.eye.xyz, vec3(ring.x, groundAt(ring.x, ring.y), ring.y));
vColour.a *= clamp((arc.w - centre) / max(arc.w - arc.z, 1.0), 0.0, 1.0);
}
}
`;

/** selection.frag */
export const SELECTION_FRAG = `${FRAGMENT_GLSL}
in vec4 vColour;
void main() {
fragColour = classMode() ? classColour(CLASS_SELECTION, 0u) : vColour;
}
`;

/** selection.vert */
export const SELECTION_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${GROUND_AT_GLSL}
uniform sampler2D teams;
layout(location = 0) in vec4 ring;
out vec4 vColour;
const uint SEGMENTS = uint(SCENE_RING_SEGMENTS);
const float INNER = float(SCENE_RING_INNER);
const float LIFT = float(SCENE_RING_LIFT);
void main() {
const uvec2 corners[6] = uvec2[6](uvec2(0, 0), uvec2(1, 0), uvec2(0, 1), uvec2(1, 0), uvec2(1, 1), uvec2(0, 1));
uint index = uint(gl_VertexID);
uvec2 c = corners[index % 6u];
uint segment = index / 6u + c.x;
float angle = float(segment % SEGMENTS) / float(SEGMENTS) * 6.2831853;
float r = ring.z * (c.y == 1u ? 1.0 : INNER);
float x = ring.x + cos(angle) * r;
float z = ring.y + sin(angle) * r;
gl_Position = clipOf(vec3(x, groundAt(x, z) + LIFT, z));
vColour = vec4(texelFetch(teams, ivec2(int(uint(ring.w) % 256u), 0), 0).rgb, 0.9);
}
`;

/** shadow-around.frag */
export const SHADOW_AROUND_FRAG = `${PRECISION_GLSL}
uniform usampler2D tiles;
out uvec4 range;
const int AROUND = SCENE_SHADOW_TILES_AROUND;
void main() {
ivec2 last = textureSize(tiles, 0) - 1;
uvec2 found = uvec2(65535u, 0u);
for (int y = -AROUND; y <= AROUND; y++)
for (int x = -AROUND; x <= AROUND; x++) {
uvec2 tile = texelFetch(tiles, clamp(ivec2(gl_FragCoord.xy) + ivec2(x, y), ivec2(0), last), 0).xy;
found = uvec2(min(found.x, tile.x), max(found.y, tile.y));
}
range = uvec4(found, 0u, 0u);
}
`;

/** shadow-shape.frag */
export const SHADOW_SHAPE_FRAG = `${FRAGMENT_GLSL}
in vec2 vLocal;
flat in vec2 vSweep;
flat in vec2 vHalf;
flat in float vGround;
const float DARKNESS = 0.5;
const float SOFT = 4.0;
const float HALO = 0.8;
float halo(vec2 p, vec2 halfSize) {
float near = 1.0 - clamp((length(p / halfSize) - 0.7) / HALO, 0.0, 1.0);
return near * near * (3.0 - 2.0 * near);
}
float outside(vec2 p, vec2 halfSize, vec2 sweep) {
vec2 sides = abs(p) - halfSize - abs(sweep);
vec2 across = vec2(-sweep.y, sweep.x) / max(length(sweep), 1e-3);
return max(max(sides.x, sides.y), abs(dot(p, across)) - dot(halfSize, abs(across)));
}
void main() {
float shade = 1.0 - smoothstep(-SOFT, SOFT, outside(vLocal, vHalf, vSweep));
if (look(LOOK_SHADOWS)) shade = vGround * halo(vLocal, vHalf);
if (classMode() || shade <= 0.0) discard;
fragColour = vec4(0.0, 0.0, 0.0, DARKNESS * shade);
}
`;

/** shadow-shape.vert */
export const SHADOW_SHAPE_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${GROUND_AT_GLSL}
layout(location = 0) in vec4 place;
layout(location = 1) in vec4 sides;
out vec2 vLocal;
flat out vec2 vSweep;
flat out vec2 vHalf;
flat out float vGround;
const float FILLED = 0.8;
const float SOFT = 4.0;
const float LIFT = 1.0;
const float HALO = 0.8;
const float HALO_DARKNESS = 1.35;
float leaning(float height) {
return frame.shadowLook.x == 1.0 ? 0.0 : 0.45 * height;
}
vec2 gridCorner(int index) {
const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
int n = SCENE_SHADOW_SHAPE_CELLS;
int cell = index / 6;
return vec2(ivec2(cell % n, cell / n) + corners[index % 6]) / float(n) * 2.0 - 1.0;
}
vec2 alongSides(vec2 v, vec2 x) {
return vec2(dot(v, x), dot(v, vec2(-x.y, x.x)));
}
void main() {
vec2 halfSize = sides.zw * FILLED;
vec2 fall = -frame.sun.xz / max(frame.sun.y, float(SCENE_LOWEST_SUN));
float above = max(place.y - groundAt(place.x, place.z), 0.0);
vec2 sweep = look(LOOK_SHADOWS) ? vec2(0.0) : fall * place.w * FILLED / 2.0;
vec2 middle = place.xz + fall * (look(LOOK_SHADOWS) ? leaning(place.w) : above) + sweep;
vec2 along = dot(sweep, sweep) > 0.0 ? normalize(sweep) : vec2(1.0, 0.0);
float reach = length(halfSize) * (look(LOOK_SHADOWS) ? 1.0 + HALO : 1.0) + SOFT;
vec2 corner = gridCorner(gl_VertexID) * vec2(reach + length(sweep), reach);
vec2 offset = along * corner.x + vec2(-along.y, along.x) * corner.y;
vec2 p = middle + offset;
gl_Position = clipOf(vec3(p.x, groundAt(p.x, p.y) + (look(LOOK_SHADOWS) ? LIFT + 0.08 * reach : LIFT), p.y));
vLocal = alongSides(offset, sides.xy);
vSweep = alongSides(sweep, sides.xy);
vHalf = halfSize;
vGround = HALO_DARKNESS * (1.0 - smoothstep(5.0, 30.0, above));
}
`;

/** shadow-tile.frag */
export const SHADOW_TILE_FRAG = `${PRECISION_GLSL}
uniform sampler2D shadowDepths;
out uvec4 range;
void main() {
ivec2 first = ivec2(gl_FragCoord.xy) * SCENE_SHADOW_TILE;
vec2 found = vec2(1.0, 0.0);
for (int y = 0; y < SCENE_SHADOW_TILE; y++)
for (int x = 0; x < SCENE_SHADOW_TILE; x++) {
float depth = texelFetch(shadowDepths, first + ivec2(x, y), 0).r;
found = vec2(min(found.x, depth), max(found.y, depth));
}
range = uvec4(uvec2(found * 65535.0 + 0.5), 0u, 0u);
}
`;

/** shape.frag */
export const SHAPE_FRAG = `${FRAGMENT_GLSL}
uniform sampler2D teams;
in vec3 vNormal;
flat in uint vTeam;
flat in uint vMarker;
in vec2 vLocal;
flat in float vFade;
flat in uint vShape;
in vec3 vWorld;
void main() {
if (vMarker == 1u && dither(pixel()) < vFade) discard;
#ifdef FEATURES
if (classMode()) {
fragColour = classColour(CLASS_FEATURE, vTeam);
return;
}
vec3 c = vShape == 1u ? vec3(0.18, 0.42, 0.16) : vec3(0.42, 0.36, 0.28);
fragColour = vec4(hazed(lit(c, vNormal, 0.45), vWorld), 1.0);
#else
if (classMode()) {
fragColour = classColour(vMarker == 1u ? CLASS_MARKER : CLASS_UNIT, vTeam);
return;
}
vec3 team = texelFetch(teams, ivec2(int(vTeam), 0), 0).rgb;
if (vMarker == 1u) {
bool rim = max(abs(vLocal.x), abs(vLocal.y)) > 0.7;
fragColour = vec4(rim ? team * 0.25 : team, 1.0);
return;
}
fragColour = vec4(hazed(lit(team, vNormal, 0.45), vWorld), 1.0);
#endif
}
`;

/** shape.vert */
export const SHAPE_VERT = `${VERTEX_GLSL}
uniform sampler2D defs;
layout(location = 0) in vec4 place;
layout(location = 1) in vec4 turn;
layout(location = 2) in vec4 extra;
out vec3 vNormal;
flat out uint vTeam;
flat out uint vMarker;
out vec2 vLocal;
flat out float vFade;
flat out uint vShape;
out vec3 vWorld;
const vec3 NORMALS[6] = vec3[6](vec3(1, 0, 0), vec3(-1, 0, 0), vec3(0, 1, 0), vec3(0, -1, 0), vec3(0, 0, 1), vec3(0, 0, -1));
const int ORDER[6] = int[6](0, 1, 2, 0, 2, 3);
const uint TREE = 1u;
vec2 square(int c) {
return vec2(c == 1 || c == 2 ? 1.0 : -1.0, c >= 2 ? 1.0 : -1.0);
}
vec3 corner(int f, int c) {
vec3 n = NORMALS[f];
vec3 u = (f == 2 || f == 3) ? vec3(0, 0, 1) : vec3(0, 1, 0);
vec3 v = cross(n, u);
vec2 q = square(c);
return n + u * q.x + v * q.y;
}
vec4 markerVertex(int index, vec4 centre) {
if (index >= 6) return HIDDEN;
vec2 offset = square(ORDER[index]) * frame.viewport.z / frame.viewport.xy;
return toGl(vec4(centre.xy + offset * centre.w, centre.z - 0.002 * centre.w, centre.w));
}
void main() {
int index = gl_VertexID;
vec4 def = tableTexel(defs, int(extra.x));
vec3 size = def.xyz;
vec4 centre = frame.viewProjection * vec4(place.xyz + rotateBy(turn, vec3(0.0, size.y * 0.5, 0.0)), 1.0);
float extent = max(max(size.x, size.z), size.y * 0.5);
float pixels = extent * frame.viewport.w / max(centre.w, 1e-3);
vTeam = uint(place.w) % 256u;
vFade = extra.z;
vShape = uint(def.w);
#ifndef FEATURES
if (extra.y == 1.0 || (frame.mode.z == 1u && pixels < frame.viewport.z * 0.5)) {
gl_Position = markerVertex(index, centre);
vNormal = vec3(0, 1, 0);
vMarker = 1u;
vLocal = square(ORDER[index % 6]);
vWorld = place.xyz;
return;
}
#endif
int face = index / 6;
vec3 local = corner(face, ORDER[index % 6]);
if (vShape == TREE && local.y > 0.0) local = vec3(0.0, local.y, 0.0);
vec3 scaled = vec3(size.x, size.y * 0.5, size.z) * local + vec3(0.0, size.y * 0.5, 0.0);
vWorld = place.xyz + rotateBy(turn, scaled);
gl_Position = clipOf(vWorld);
vNormal = rotateBy(turn, NORMALS[face]);
vMarker = 0u;
vLocal = vec2(0.0);
}
`;

/** shards.frag */
export const SHARDS_FRAG = `${FRAGMENT_GLSL}
in vec3 vWorld;
flat in vec3 vColour;
void main() {
if (classMode()) {
fragColour = classColour(CLASS_EFFECT, 0u);
return;
}
fragColour = vec4(hazed(vColour, vWorld), 1.0);
}
`;

/** shards.vert */
export const SHARDS_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 placeSize;
layout(location = 1) in vec4 state;
out vec3 vWorld;
flat out vec3 vColour;
const float FLAT = 0.45;
const vec3 HOT = vec3(1.7, 0.62, 0.1);
const vec3 CORNERS[4] = vec3[4](vec3(1.0, 1.0, 1.0), vec3(1.0, -1.0, -1.0), vec3(-1.0, 1.0, -1.0), vec3(-1.0, -1.0, 1.0));
float some(float seed, float k) {
return fract(seed * (91.7 + k * 37.3) + k * 0.371);
}
vec3 corner(float seed, int c) {
float k = float(c) * 3.0;
vec3 uneven = vec3(some(seed, k), some(seed, k + 1.0), some(seed, k + 2.0)) * 0.8 + 0.3;
return CORNERS[c] * uneven * vec3(1.0, FLAT, 0.7);
}
void main() {
float seed = state.y;
int face = gl_VertexID / 3;
vec3 a = corner(seed, (face + 1) % 4);
vec3 b = corner(seed, (face + 2) % 4);
vec3 c = corner(seed, (face + 3) % 4);
vec3 axis = normalize(vec3(some(seed, 13.0), some(seed, 14.0), some(seed, 15.0)) - 0.5 + vec3(0.0, 0.01, 0.0));
float turned = state.x * 0.5 + seed * 3.0;
vec4 q = vec4(axis * sin(turned), cos(turned));
vec3 across = cross(b - a, c - a);
vec3 n = rotateBy(q, normalize(across * sign(dot(across, a))));
int which = gl_VertexID % 3;
vec3 at = which == 0 ? a : which == 1 ? b : c;
vWorld = placeSize.xyz + rotateBy(q, at) * placeSize.w;
gl_Position = clipOf(vWorld);
vec3 steel = vec3(0.32, 0.33, 0.35) * (0.6 + 0.8 * some(seed, 16.0));
vec3 v = normalize(frame.eye.xyz - placeSize.xyz);
float glint = pow(max(dot(n, normalize(v + frame.sun.xyz)), 0.0), 12.0);
vec3 light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(dot(n, frame.sun.xyz), 0.0);
vec3 cold = steel * light + frame.modelDiffuse.rgb * glint * 0.3;
vColour = cold * (1.0 - state.z) + HOT * state.z * state.z * (0.35 + 0.65 * abs(dot(n, v)));
}
`;

/** sky.frag */
export const SKY_FRAG = `${FRAGMENT_GLSL}
in vec3 vDirection;
void main() {
if (classMode()) discard;
fragColour = vec4(skyAt(normalize(vDirection)), 1.0);
}
`;

/** sky.vert */
export const SKY_VERT = `${VERTEX_GLSL}
out vec3 vDirection;
void main() {
const uint faces[36] = uint[36](0u, 1u, 3u, 0u, 3u, 2u, 4u, 6u, 7u, 4u, 7u, 5u, 0u, 4u, 5u, 0u, 5u, 1u, 2u, 3u, 7u, 2u, 7u, 6u, 0u, 2u, 6u, 0u, 6u, 4u, 1u, 5u, 7u, 1u, 7u, 3u);
uint c = faces[gl_VertexID];
vec3 corner = vec3(float(c & 1u), float((c >> 1u) & 1u), float((c >> 2u) & 1u)) * 2.0 - 1.0;
vec4 clip = frame.viewProjection * vec4(frame.eye.xyz + corner * 16.0, 1.0);
gl_Position = clip.xyww;
vDirection = corner;
}
`;

/** snow.frag */
export const SNOW_FRAG = `${FRAGMENT_GLSL}
in vec2 vLocal;
flat in float vLight;
const vec3 COLOUR = vec3(0.8, 0.8, 0.9);
void main() {
if (classMode()) discard;
float soft = 1.0 - smoothstep(0.2, 0.7, length(vLocal));
fragColour = vec4(COLOUR * vLight * soft, 0.0);
}
`;

/** snow.vert */
export const SNOW_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 sideSunkDrift;
layout(location = 1) in vec4 number;
out vec2 vLocal;
flat out float vLight;
const float FLAKE = 3.8;
const float LEAST = 2.0;
const float OPACITY = 0.66;
float strewn(vec2 flake, float k) {
return fract(sin(dot(flake, vec2(12.9898, 78.233)) + k * 37.719) * 43758.5453);
}
void main() {
int corner = gl_VertexID % 6;
vec2 flake = vec2(float(gl_VertexID / 6), number.x);
float side = sideSunkDrift.x;
vec3 strewnAt = vec3(strewn(flake, 0.0), strewn(flake, 1.0), strewn(flake, 2.0)) * side;
vec3 moved = strewnAt + vec3(sideSunkDrift.z, -sideSunkDrift.y, sideSunkDrift.w) - frame.eye.xyz;
vec3 fromEye = moved - floor(moved / side) * side - 0.5 * side;
vec3 toEye = -normalize(fromEye);
vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toEye) + vec3(1e-5, 0.0, 0.0));
vec3 up = cross(toEye, right);
vLocal = vec2(
corner == 2 || corner == 4 || corner == 5 ? 1.0 : -1.0,
corner == 1 || corner == 2 || corner == 4 ? 1.0 : -1.0
);
float drawn = max(FLAKE, LEAST * length(fromEye) / frame.viewport.w);
float thinned = FLAKE / drawn;
gl_Position = clipOf(frame.eye.xyz + fromEye + (right * vLocal.x + up * vLocal.y) * drawn);
vLight = OPACITY * cos(1.5 * strewn(flake, 3.0)) * thinned * thinned;
}
`;

/** sparks.frag */
export const SPARKS_FRAG = `${FRAGMENT_GLSL}
in float vAcross;
flat in vec2 vLight;
void main() {
float x = abs(vAcross);
float core = 1.0 - smoothstep(0.07, 0.2, x);
float glow = (1.0 - x) * (1.0 - x) * 0.7;
if (classMode()) {
if (core * vLight.x < 0.5) discard;
fragColour = classColour(CLASS_EFFECT, 0u);
return;
}
vec3 colour = mix(vec3(1.0, 0.55, 0.2), vec3(0.4, 0.6, 1.0), vLight.y);
vec3 heart = mix(vec3(1.0, 0.85, 0.6), vec3(0.8, 0.9, 1.0), vLight.y);
fragColour = vec4((colour * glow + heart * core) * vLight.x, 0.0);
}
`;

/** sparks.vert */
export const SPARKS_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 placeReach;
layout(location = 1) in vec4 state;
out float vAcross;
flat out vec2 vLight;
const float EDGE = 7.0;
const float TAIL = 0.45;
const float FALL = 0.35;
const float JAGGED = 0.13;
float random(uint n) {
uint x = n;
x = (x ^ (x >> 16u)) * 0x7feb352du;
x = (x ^ (x >> 15u)) * 0x846ca68bu;
return float((x ^ (x >> 16u)) >> 8u) / 16777216.0;
}
vec3 random3(uint n) {
return vec3(random(n), random(n + 1u), random(n + 2u)) * 2.0 - 1.0;
}
vec3 joint(vec3 way, float t, uint n) {
float reach = placeReach.w;
if (state.z > 0.5) return way * t + random3(n) * reach * JAGGED * min(t * 2.0, 1.0);
float head = 1.0 - (1.0 - state.x) * (1.0 - state.x);
float at = mix(max(head - TAIL, 0.0), head, t);
return way * at - vec3(0.0, reach * FALL * at * at, 0.0);
}
void main() {
int c = gl_VertexID % 6;
int piece = (gl_VertexID / 6) % SCENE_SPARK_PIECES;
int streak = gl_VertexID / 6 / SCENE_SPARK_PIECES;
float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
float far = c == 1 || c == 2 || c == 4 ? 1.0 : 0.0;
float age = state.x;
float lightning = state.z;
float reach = placeReach.w;
uint n = uint(state.y * 65536.0) * 256u + uint(streak) * 32u;
vec3 eye = frame.eye.xyz - placeReach.xyz;
float away = length(eye);
vec3 out3 = normalize(random3(n) + vec3(0.0, 0.6, 0.0) + eye / away * 0.5);
vec3 way = out3 * reach * (0.5 + 0.5 * random(n + 3u));
float pieces = float(SCENE_SPARK_PIECES);
vec3 start = joint(way, float(piece) / pieces, n + 4u + uint(piece) * 3u);
vec3 end = joint(way, float(piece + 1) / pieces, n + 7u + uint(piece) * 3u);
float t = (float(piece) + far) / pieces;
float width = mix(min(reach * 0.035, 0.9) * t, reach * 0.024 * (1.0 - 0.7 * t), lightning) * 0.5;
float least = 0.6 * away / frame.viewport.w;
float drawn = max(width, least);
vec3 right = normalize(cross(end - start, eye) + vec3(1e-4, 0.0, 0.0));
vec3 world = placeReach.xyz + mix(start, end, far) + right * side * drawn * EDGE;
float flicker = mix(1.0, step(0.25, random(n + 28u + uint(age * 4.0))), lightning);
gl_Position = clipOf(world);
vAcross = side;
vLight = vec2(state.w * (1.0 - age * age) * flicker * width / drawn, lightning);
}
`;

/** terrain.frag */
export const TERRAIN_FRAG = `${FRAGMENT_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
#ifdef LOOKS
uniform sampler2DArray matterTexture;
#define WAVES_IN_MATTER
#endif
${WATER_OVER_GLSL}
${SEA_FLOOR_GLSL}
${WATER_DEPTH_GLSL}
${GROUND_BLOCK_GLSL}
${FOG_SHADE_GLSL}
${SUNLIGHT_GLSL}
${LIGHTS_AT_GLSL}
uniform sampler2D mapTexture;
uniform sampler2DArray tiles;
uniform sampler2D distribution;
uniform sampler2DArray splatNormals;
uniform sampler2D blendNormals;
uniform sampler2D groundNormals;
uniform sampler2D specularTex;
#ifdef LOOKS
${GROUND_LOOK_GLSL}
${GROUND_MATTER_GLSL}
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
vec3 groundSpecular(float height, vec3 normal, vec4 spec) {
if (!effect(FX_GROUND_SPECULAR)) return vec3(0.0);
vec3 v = normalize(frame.eye.xyz - vec3(vWorld.x, height, vWorld.y));
vec3 h = normalize(frame.sun.xyz + v);
bool mapped = ground.specularTex.x == 1u;
vec3 colour = mapped ? spec.rgb : ground.specular.rgb;
float exponent = mapped ? spec.a * 16.0 : frame.modelAmbient.w;
return colour * pow(clamp(dot(normal, h), 0.001, 1.0), exponent);
}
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
vec3 underWater(vec3 seen, float depth, float cover, float footprint) {
if (frame.water.w < 0.5 || vHeight <= 0.0 || cover <= 0.0) return seen;
vec4 water = waterAt(vWorld, depth, cover, footprint);
return seen * (1.0 - water.a) + water.rgb;
}
void main() {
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
if (outsideHas(OUTSIDE_VOID_WATER) && height < 0.0) discard;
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
`;

/** terrain.vert */
export const TERRAIN_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
layout(location = 0) in uvec4 tile;
out float vHeight;
out vec2 vUv;
out vec2 vWorld;
out vec3 vNormal;
uint sideStep(uint side, bool on) {
uint neighbour = (tile.w >> (8u * side)) & 0xffu;
return on ? max(tile.z, neighbour) : tile.z;
}
uint snapped(uint v, uint e) {
return (v + e / 2u) / e * e;
}
ivec3 patchVertex(uint index) {
uint step = tile.z;
uint n = uint(SCENE_TILE_CELLS) / step;
uint i = index % (n + 1u);
uint j = index / (n + 1u);
uint alongZ = max(sideStep(0u, i == 0u), sideStep(1u, i == n));
uint alongX = max(sideStep(2u, j == 0u), sideStep(3u, j == n));
uint x = min(snapped(tile.x + i * step, alongX), frame.terrain.x - 1u);
uint z = min(snapped(tile.y + j * step, alongZ), frame.terrain.y - 1u);
return ivec3(int(x), int(z), int(max(alongX, alongZ)));
}
void main() {
ivec3 v = patchVertex(uint(gl_VertexID));
int x = v.x;
int z = v.y;
float s = frame.terrainScale.x;
vNormal = effect(FX_GROUND_NORMALS) ? vec3(0.0, 1.0, 0.0) : gridNormal(x, z, v.z);
vHeight = heightAt(x, z);
vec3 world = vec3(float(x) * s, vHeight, float(z) * s);
gl_Position = clipOf(world);
vUv = world.xz / mapSize();
vWorld = world.xz;
}
`;

/** trail.vert */
export const TRAIL_VERT = `${VERTEX_GLSL}
${SHOT_VERTEX_GLSL}
${VIEW_GRID_GLSL}
layout(location = 0) in vec4 fromFrame;
layout(location = 1) in vec3 to;
layout(location = 2) in uint word;
const uint FIRST_PIECE = 1u;
const uint BUBBLE_PIECE = 2u;
const uint WAKE_PIECE = 4u;
float smokeFade(float t, vec3 e, vec3 dir) {
return clamp((1.0 - t) * (0.7 + abs(dot(e, dir))), 0.0, 1.0);
}
void bubbleCorner(float age, int c) {
vec3 at = fromFrame.xyz + vec3(0.0, 0.2 * age, 0.0);
if (age > to.x || at.y > 0.0 || !inSight(at)) {
hide();
return;
}
float size = to.y * (1.0 - 0.6 * pow(0.8, age)) + 0.01 * age;
discCorner(at, visibleWidth(size * 2.0, at, 1.0), c);
vRound = BUBBLE;
vColour = vec4(1.0, 1.0, 1.0, to.z);
}
void smokeCorner(uint weapon, float age, int c) {
vec4 smoke = weaponSmoke(weapon);
float life = max(smoke.x, 1.0);
if (age > life + 1.0 || !inSight(to)) {
hide();
return;
}
bool newer = c == 1 || c == 2 || c == 4;
float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
vec3 end = newer ? to : fromFrame.xyz;
float t = (newer ? age : age + 1.0) / life;
vec3 dir = to - fromFrame.xyz;
dir = dot(dir, dir) > 1e-8 ? normalize(dir) : vec3(0.0, 1.0, 0.0);
vec3 e = normalize(end - frame.eye.xyz);
vec3 across = cross(e, dir);
across = dot(across, across) > 1e-8 ? normalize(across) : vec3(1.0, 0.0, 0.0);
float half_ = visibleWidth((1.0 + t * smoke.y) * 2.0, end, 1.0) * 0.5;
if (look(LOOK_SMOKE)) half_ = visibleWidth((2.5 + sqrt(t) * smoke.y * 1.5) * 2.0, end, 3.0) * 0.5;
vPlace = end + across * side * half_;
gl_Position = clipOf(vPlace);
vLocal = vec2(side, newer ? 1.0 : 0.0);
float fade = smokeFade(t, e, dir) * smoke.w;
if (!newer && (word & FIRST_PIECE) != 0u) fade = 0.0;
vColour = vec4(vec3(smoke.z), fade);
vRound = SMOKE;
}
void wakePiece(uint weapon, float age, int c) {
if (age >= WAKE_FRAMES || !inSight(to)) {
hide();
return;
}
vClass = CLASS_SHOT;
wakeCorner(fromFrame.xyz, to, vec2(age + 1.0, age), weaponFlame(weapon).y, float((word >> 8u) & 63u), c);
}
void main() {
uint weapon = word >> 16u;
float age = frame.shots.x - fromFrame.w;
vClass = CLASS_EFFECT;
vRound = 0u;
vPlace = vec3(0.0);
if (age < 0.0) {
hide();
return;
}
if ((word & BUBBLE_PIECE) != 0u) bubbleCorner(age, gl_VertexID);
else if ((word & WAKE_PIECE) != 0u) wakePiece(weapon, age, gl_VertexID);
else smokeCorner(weapon, age, gl_VertexID);
}
`;

/** water-particle.frag */
export const WATER_PARTICLE_FRAG = `${FRAGMENT_GLSL}
${NOISE_GLSL}
${FOAM_GLSL}
in vec4 vColour;
in vec2 vLocal;
in float vEmerged;
flat in uint vShape;
flat in float vSeed;
void main() {
if (classMode() || vEmerged < 0.0 || dot(vLocal, vLocal) >= 1.0) discard;
vec2 t = foamTexel(vShape, vLocal, vSeed);
fragColour = vec4(vColour.rgb * t.x, vColour.a * t.y) * min(vEmerged, 1.0);
}
`;

/** water-particle.vert */
export const WATER_PARTICLE_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 positionSize;
layout(location = 1) in vec4 colour;
layout(location = 2) in uint shape;
layout(location = 3) in vec3 seedAxis;
out vec4 vColour;
out vec2 vLocal;
out float vEmerged;
flat out uint vShape;
flat out float vSeed;
const uint LIE_FLAT = 1u;
const uint LIE_ALONG = 2u;
const uint AXIS_DOWN = 0x40u;
const float EMERGES = 0.4;
vec3 unitOr(vec3 v, vec3 otherwise) {
return dot(v, v) > 1e-6 ? normalize(v) : otherwise;
}
void main() {
int i = gl_VertexID;
float sx = i == 2 || i == 4 || i == 5 ? 1.0 : -1.0;
float sy = i == 1 || i == 2 || i == 4 ? 1.0 : -1.0;
uint lie = (shape >> 4u) & 3u;
vec2 a = seedAxis.yz;
float level = sqrt(max(1.0 - dot(a, a), 0.0));
vec3 axis = vec3(a.x, (shape & AXIS_DOWN) != 0u ? -level : level, a.y);
vec3 toEye = normalize(frame.eye.xyz - positionSize.xyz);
vec3 right = axis;
vec3 up = vec3(-axis.z, 0.0, axis.x);
if (lie == LIE_ALONG) {
up = unitOr(cross(toEye, axis), vec3(0.0, 0.0, 1.0));
right = cross(up, toEye);
} else if (lie != LIE_FLAT) {
right = unitOr(cross(vec3(0.0, 1.0, 0.0), toEye), vec3(1.0, 0.0, 0.0));
up = cross(toEye, right);
}
vec3 at = positionSize.xyz + (right * sx + up * sy) * positionSize.w;
gl_Position = clipOf(at);
vColour = colour;
vLocal = vec2(sx, sy);
vEmerged = lie == LIE_FLAT ? 1.0 : at.y / (EMERGES * positionSize.w);
vShape = shape & 0xfu;
vSeed = seedAxis.x;
}
`;

/** water.frag */
export const WATER_FRAG = `${FRAGMENT_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
${EDGE_AT_GLSL}
${WATER_OVER_GLSL}
${OCEAN_GLSL}
in vec2 vWorld;
uniform sampler2D refraction;
vec3 refracted(vec3 n, float depth) {
vec3 v = normalize(frame.eye.xyz - vec3(vWorld.x, 0.0, vWorld.y));
vec2 size = vec2(textureSize(refraction, 0));
float pixels = 60.0 * size.y / 1080.0 * (1.0 - pow(gl_FragCoord.z, 80.0)) * shallowScale(depth, v);
return textureLod(refraction, (gl_FragCoord.xy + vec2(n.x, -n.z) * pixels) / size, 0.0).rgb;
}
void main() {
bool onMap = all(equal(outsideMap(vWorld), vec2(0.0)));
float depth = onMap ? -terrainAt(vWorld.x, vWorld.y) : -extendedHeight(vWorld);
float cover = shoreCover(depth, fwidth(depth));
float footprint = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
vec3 disc = ocean();
if (cover <= 0.0 || distance(vWorld, disc.xy) > disc.z) discard;
if (classMode()) {
if (!onMap) discard;
fragColour = classColour(CLASS_WATER, 0u);
return;
}
vec3 n = waveNormal(vWorld, footprint);
vec4 water = waterWith(vWorld, n, depth, cover);
if (effect(FX_WATER_REFRACTION)) water = vec4(water.rgb + refracted(n, depth) * (cover - water.a), cover);
fragColour = water;
}
`;

/** water.vert */
export const WATER_VERT = `${VERTEX_GLSL}
${OCEAN_GLSL}
out vec2 vWorld;
void main() {
const vec2 corners[6] = vec2[6](vec2(0, 0), vec2(1, 0), vec2(0, 1), vec2(1, 0), vec2(1, 1), vec2(0, 1));
vec3 disc = ocean();
vec2 world = corners[gl_VertexID] * mapSize();
if (outsideHas(OUTSIDE_ENDLESS_OCEAN)) world = disc.xy + (corners[gl_VertexID] * 2.0 - 1.0) * disc.z;
gl_Position = clipOf(vec3(world.x, 0.0, world.y));
vWorld = world;
}
`;

/** wreck-beam.frag */
export const WRECK_BEAM_FRAG = `${FRAGMENT_GLSL}
in vec2 vLocal;
flat in vec4 vColour;
void main() {
if (classMode()) discard;
float one = vColour.a * (1.0 - sqrt(clamp(vLocal.y, 0.0, 1.0)));
float both = 1.0 - (1.0 - one) * (1.0 - one);
float a = both * (1.0 - smoothstep(0.7, 1.0, abs(vLocal.x)));
fragColour = vec4(vColour.rgb * a, a);
}
`;

/** wreck-beam.vert */
export const WRECK_BEAM_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 place;
layout(location = 1) in vec4 colour;
out vec2 vLocal;
flat out vec4 vColour;
const float RADIUS = 5.0;
const float HEIGHT = 500.0;
const float SUNK = 50.0;
const float FAR = 4500.0;
const float OPACITY = 0.5;
void main() {
int i = gl_VertexID;
float side = i == 2 || i == 4 || i == 5 ? 1.0 : -1.0;
float up = i == 1 || i == 2 || i == 4 ? 1.0 : 0.0;
vec3 foot = place.xyz - vec3(0.0, SUNK, 0.0);
vec3 eye = frame.eye.xyz - foot;
float away = length(eye) / FAR;
vec3 right = normalize(vec3(eye.z, 0.0, -eye.x) + vec3(1e-3, 0.0, 0.0));
gl_Position = clipOf(foot + vec3(0.0, up * HEIGHT, 0.0) + right * side * RADIUS * clamp(away, 1.0, 2.5));
vLocal = vec2(side, up);
vColour = vec4(colour.rgb, OPACITY * clamp(away, 0.25, 1.1));
}
`;
