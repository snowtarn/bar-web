// Generated from the shader files in this folder; do not edit.
// After changing a shader file: npm --prefix renderer/ts/shader-gen run generate

/** include/precision.glsl */
export const PRECISION_GLSL = `precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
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
} frame;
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
const int TABLE_WIDTH = 1024;
bool effect(uint bit) {
return (frame.quality.x & bit) != 0u;
}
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
float hazeAt(vec3 p) {
if (!effect(FX_HAZE)) return 0.0;
return clamp((distance(frame.eye.xyz, p) - frame.haze.x) * frame.haze.y, 0.0, 1.0) * frame.haze.z;
}
vec3 hazed(vec3 colour, vec3 p) {
return mix(colour, HAZE_COLOUR, hazeAt(p));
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

/** blob-shadow.frag */
export const BLOB_SHADOW_FRAG = `${FRAGMENT_GLSL}
in vec2 vLocal;
flat in float vStrength;
void main() {
if (classMode()) discard;
float d = dot(vLocal, vLocal);
if (d > 1.0) discard;
fragColour = vec4(0.0, 0.0, 0.0, vStrength * (1.0 - d) * (1.0 - d));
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

/** include/heights.glsl */
export const HEIGHTS_GLSL = `uniform sampler2D heights;
float heightAt(int x, int z) {
int w = int(frame.terrain.x);
int h = int(frame.terrain.y);
return texelFetch(heights, ivec2(clamp(x, 0, w - 1), clamp(z, 0, h - 1)), 0).r;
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

/** blob-shadow.vert */
export const BLOB_SHADOW_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${GROUND_AT_GLSL}
layout(location = 0) in vec4 blob;
out vec2 vLocal;
flat out float vStrength;
const float DARKEST = 0.45;
const float SIZE = 0.8;
const float LIFT = 1.0;
void main() {
const vec2 corners[6] = vec2[6](vec2(-1, -1), vec2(1, -1), vec2(-1, 1), vec2(1, -1), vec2(1, 1), vec2(-1, 1));
vec2 c = corners[gl_VertexID];
vec3 sun = frame.sun.xyz;
float above = max(blob.y - groundAt(blob.x, blob.z), 0.0);
vec2 centre = vec2(blob.x, blob.z) - sun.xz / max(sun.y, 0.2) * above;
float r = blob.w * SIZE;
vec2 p = centre + c * r;
gl_Position = clipOf(vec3(p.x, groundAt(p.x, p.y) + LIFT, p.y));
vLocal = c;
vStrength = DARKEST * clamp(1.0 - above / (6.0 * r), 0.2, 1.0);
}
`;

/** include/shot-vertex.glsl */
export const SHOT_VERTEX_GLSL = `uniform sampler2D weapons;
uniform int weaponCount;
out vec4 vColour;
out vec2 vLocal;
flat out uint vClass;
flat out uint vRound;
const uint ROUND = 1u;
const uint SHAPED = 2u;
const uint FLAME = 3u;
const uint GLOW = 4u;
const uint SMOKE = 5u;
const uint BUBBLE = 6u;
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
void discCorner(vec3 p, float size, int c) {
float sx = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
float sy = c == 1 || c == 2 || c == 4 ? 1.0 : -1.0;
vec3 toEye = normalize(frame.eye.xyz - p);
vec3 right = cross(vec3(0.0, 1.0, 0.0), toEye);
if (dot(right, right) < 1e-6) right = vec3(1.0, 0.0, 0.0);
right = normalize(right);
vec3 up = cross(toEye, right);
vec3 world = p + (right * sx + up * sy) * size * 0.5;
gl_Position = clipOf(world);
vLocal = vec2(sx, (sy + 1.0) * 0.5);
}
vec4 weaponTexel(uint weapon, int k) {
return tableTexel(weapons, int(weapon) * 4 + k);
}
vec4 weaponFlame(uint weapon) {
return int(weapon) < weaponCount ? weaponTexel(weapon, 2) : vec4(0.0);
}
vec4 weaponSmoke(uint weapon) {
return int(weapon) < weaponCount ? weaponTexel(weapon, 3) : vec4(0.0);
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
const float PERIOD = 24.0;
const uint RECLAIM = 3u;
const uint PARTICLES = uint(SCENE_STREAM_PARTICLES);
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
uint builder = uint(gl_InstanceID) / PARTICLES;
uint k = uint(gl_InstanceID) % PARTICLES;
uint action = uint(goal.w);
vec3 a = origin.xyz;
vec3 b = goal.xyz;
if (action == RECLAIM) {
a = goal.xyz;
b = origin.xyz;
}
uint seed = builder * 7919u + k;
float phase = fract(frame.shots.x / PERIOD + hash(seed));
vec3 spread = normalize(vec3(hash(seed + 1u) - 0.5, hash(seed + 2u) - 0.5, hash(seed + 3u) - 0.5) + vec3(1e-4));
float open = action == RECLAIM ? 1.0 - phase : phase;
vec3 p = mix(a, b, phase) + spread * extra.x * 0.5 * open;
discCorner(p, visibleWidth(3.0, p, 3.0), gl_VertexID % 6);
vec3 team = texelFetch(teams, ivec2(int(uint(origin.w) % 256u), 0), 0).rgb;
vColour = vec4(team, 0.9 * sin(3.14159 * phase));
}
`;

/** cloud-ground.vert */
export const CLOUD_GROUND_VERT = `${VERTEX_GLSL}
${HEIGHTS_GLSL}
${GROUND_AT_GLSL}
layout(location = 0) in vec4 positionSize;
layout(location = 1) in vec4 colour;
layout(location = 2) in uint shape;
layout(location = 3) in float seed;
out vec4 vColour;
out vec2 vLocal;
flat out uint vShape;
flat out float vSeed;
const uint GROUND_CELLS = uint(SCENE_GROUND_CELLS);
const float GROUND_LIFT = 2.0;
void main() {
const uvec2 corners[6] = uvec2[6](uvec2(0, 0), uvec2(1, 0), uvec2(1, 1), uvec2(0, 0), uvec2(1, 1), uvec2(0, 1));
uint index = uint(gl_VertexID);
uint k = index / 6u;
uvec2 c = corners[index % 6u] + uvec2(k % GROUND_CELLS, k / GROUND_CELLS);
vec2 local = vec2(c) / float(GROUND_CELLS) * 2.0 - 1.0;
float x = positionSize.x + local.x * positionSize.w;
float z = positionSize.z + local.y * positionSize.w;
gl_Position = clipOf(vec3(x, groundAt(x, z) + GROUND_LIFT, z));
vColour = colour;
vLocal = local;
vShape = shape & 0xffu;
vSeed = seed;
}
`;

/** cloud.frag */
export const CLOUD_FRAG = `${FRAGMENT_GLSL}
in vec4 vColour;
in vec2 vLocal;
flat in uint vShape;
flat in float vSeed;
const uint SHAPE_SMOKE = 0u;
const uint SHAPE_PUFF = 1u;
const uint SHAPE_FIRE = 2u;
const uint SHAPE_GLOW = 3u;
const uint SHAPE_FLASH = 4u;
const uint SHAPE_SOFT = 5u;
const uint SHAPE_FLARE = 6u;
float cell(vec2 i) {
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
void main() {
float r = length(vLocal);
if (r >= 1.0) discard;
float n = 0.5;
if (uneven(vShape)) n = noise(vLocal * 2.5 + vSeed * 97.0) * 0.6 + noise(vLocal * 5.0 + vSeed * 41.0) * 0.4;
vec2 t = texel(vShape, r, n);
float a = vColour.a * t.y;
if (a <= 0.002 && max(vColour.r, vColour.g) * t.x <= 0.002) discard;
if (frame.mode.x == 1u) {
if (t.y < 0.25 || vShape == SHAPE_SMOKE || vShape == SHAPE_PUFF || vShape == SHAPE_SOFT) discard;
fragColour = vec4(float(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
return;
}
fragColour = vec4(vColour.rgb * t.x, a);
}
`;

/** cloud.vert */
export const CLOUD_VERT = `${VERTEX_GLSL}
layout(location = 0) in vec4 positionSize;
layout(location = 1) in vec4 colour;
layout(location = 2) in uint shape;
layout(location = 3) in float seed;
out vec4 vColour;
out vec2 vLocal;
flat out uint vShape;
flat out float vSeed;
const uint SHAPE_FLAT = 0x100u;
void main() {
int c = gl_VertexID % 6;
float sx = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
float sy = c == 1 || c == 2 || c == 4 ? 1.0 : -1.0;
vec3 p = positionSize.xyz;
vec3 right = vec3(1.0, 0.0, 0.0);
vec3 up = vec3(0.0, 0.0, 1.0);
if ((shape & SHAPE_FLAT) == 0u) {
vec3 toEye = normalize(frame.eye.xyz - p);
right = cross(vec3(0.0, 1.0, 0.0), toEye);
right = dot(right, right) > 1e-6 ? normalize(right) : vec3(1.0, 0.0, 0.0);
up = cross(toEye, right);
}
gl_Position = clipOf(p + (right * sx + up * sy) * positionSize.w);
vColour = colour;
vLocal = vec2(sx, sy);
vShape = shape & 0xffu;
vSeed = seed;
}
`;

/** crater.frag */
export const CRATER_FRAG = `${FRAGMENT_GLSL}
uniform sampler2D atlas;
uniform sampler2D normals;
in vec2 vUv;
flat in vec2 vAlphaHeat;
flat in float vGlowAdd;
const float MODULATION = 1.6;
vec3 temperature(float kelvin) {
float t = clamp(kelvin, 1000.0, 40000.0) / 100.0;
vec3 c = t <= 66.0
? vec3(1.0, 0.39008157 * log(t) - 0.63184144, 0.0)
: vec3(1.29293619 * pow(t - 60.0, -0.13320476), 1.12989086 * pow(t - 60.0, -0.07551485), 1.0);
if (t > 19.0 && t < 66.0) c.z = 0.54320679 * log(t - 10.0) - 1.19625409;
return clamp(c, 0.0, 1.0) * clamp((kelvin - 300.0) * 0.0005, 0.0, 1.0);
}
void main() {
if (classMode()) discard;
vec4 tex = texture(atlas, vUv);
float a = tex.a * tex.a * vAlphaHeat.x;
if (a < 0.003 && vAlphaHeat.y < 300.0) discard;
float brightness = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
float glowChannel = texture(normals, vUv).a * tex.a;
vec3 hot = temperature(vAlphaHeat.y * glowChannel);
vec3 glow = hot * glowChannel * 12.0 * vAlphaHeat.x + vGlowAdd * dot(hot, vec3(1.0)) * hot * vAlphaHeat.x;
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
flat out vec2 vAlphaHeat;
flat out float vGlowAdd;
const int GRID = 8;
const float LIFT = 1.5;
vec2 gridCorner(int index) {
const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
int cell = index / 6;
ivec2 c = ivec2(cell % GRID, cell / GRID) + corners[index % 6];
return vec2(c) / float(GRID) * 2.0 - 1.0;
}
void main() {
vec2 c = gridCorner(gl_VertexID);
vec2 turn = vec2(cos(shape.w), sin(shape.w));
vec2 p = shape.xy + vec2(c.x * turn.x - c.y * turn.y, c.x * turn.y + c.y * turn.x) * shape.z * 0.5;
float life = frame.shots.x - fade.x;
float alpha = clamp(min(1.0, life / more.x) * fade.y - life * fade.z, 0.0, fade.w);
float hot = heat.x * exp(-0.033 * max(life - heat.z, 0.0) * heat.y);
gl_Position = clipOf(vec3(p.x, groundAt(p.x, p.y) + LIFT, p.y));
vUv = mix(rect.xz, rect.yw, c * 0.5 + 0.5);
vAlphaHeat = life < 0.0 ? vec2(0.0) : vec2(alpha, hot);
vGlowAdd = heat.w;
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

/** edge.frag */
export const EDGE_FRAG = `${FRAGMENT_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
${EDGE_AT_GLSL}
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
void main() {
vec3 minimap = texture(mapTexture, mirroredOnMap(vWorld) / mapSize()).rgb;
vec3 normal = edgeNormal(vWorld);
float alpha = edgeAlpha(vWorld);
if (classMode() || alpha <= 0.0) discard;
float luma = dot(minimap, LUMA);
vec3 dimmed = minimap - (luma - min(1.0, luma * float(SCENE_EDGE_BRIGHTNESS)));
vec3 lit = clamp(dimmed * (dot(normal, frame.sun.xyz) * 0.5 + 1.0), vec3(0.0), vec3(1.0));
vec3 p = vec3(vWorld.x, vHeight, vWorld.y);
vec3 seen = hazed(lit, p);
fragColour = vec4(mix(skyAt(normalize(p - frame.eye.xyz)), seen, alpha), 1.0);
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
void main() {
const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
int n = SCENE_EDGE_CELLS;
int quad = gl_VertexID / 6;
vec2 t = vec2(ivec2(quad % n, quad / n) + corners[gl_VertexID % 6]) / float(n);
ivec2 offset = copyOffset(gl_InstanceID);
vec2 size = mapSize();
vec2 world = vec2(copyAxis(t.x, offset.x, size.x), copyAxis(t.y, offset.y, size.y));
vHeight = extendedHeight(world);
vWorld = world;
gl_Position = clipOf(vec3(world.x, vHeight, world.y));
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
if (i < 0 || j < 0 || i >= w || j >= h) return 0u;
return texelFetch(viewGrid, ivec2(i, j), 0).r;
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
layout(location = 0) in vec4 positionFrame;
layout(location = 1) in vec4 endRadius;
layout(location = 2) in uvec3 typeKindWeapon;
layout(location = 3) in float duration;
const uint EXPLOSION = 1u;
const uint FIRED = 2u;
const uint BEAM = 3u;
float lifetime(uint type_, float radius) {
if (type_ == EXPLOSION) return clamp(8.0 + radius / 12.0, 8.0, 30.0);
if (type_ == BEAM) return duration + 6.0;
return 3.0;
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
if (type_ == 0u || age < 0.0 || age > life || (flash && weaponHarmless(weapon)) || !inSight(p)) {
hide();
return;
}
float fade = 1.0 - age / life;
if (type_ == BEAM) {
float width = visibleWidth(clamp(radius, 1.0, 8.0) * 2.0, p, 1.5);
segmentCorner(p, endRadius.xyz, width, gl_VertexID);
vColour = vec4(weaponColour(weapon, kind), fade);
return;
}
float size = 6.0;
vec3 colour = vec3(1.0, 0.9, 0.6);
if (type_ == EXPLOSION) {
size = max(radius, 6.0) * (0.35 + 0.65 * sqrt(age / life)) * 2.0;
colour = mix(vec3(1.0, 0.5, 0.15), vec3(1.0, 0.95, 0.8), fade);
}
discCorner(p, visibleWidth(size, p, type_ == EXPLOSION ? 5.0 : 3.0), gl_VertexID);
vRound = type_ == EXPLOSION && effect(FX_EXPLOSION_SHAPES) ? SHAPED : ROUND;
vColour = vec4(colour, fade);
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
in vec4 vColour;
in vec2 vLocal;
flat in uint vClass;
flat in uint vRound;
const uint SHAPED = 2u;
const uint FLAME = 3u;
const uint GLOW = 4u;
const uint SMOKE = 5u;
const uint BUBBLE = 6u;
const vec3 FLAME_ROOT = vec3(1.0, 0.7, 0.4);
const vec3 FLAME_TAIL = vec3(1.0, 0.4, 0.1);
vec3 flameGlow(vec2 local) {
float t = 1.0 - local.y;
float d = abs(local.x) / mix(1.0, 0.25, t);
if (d > 1.0) return vec3(0.0);
vec3 colour = mix(FLAME_ROOT, FLAME_TAIL, smoothstep(0.0, 0.7, t));
float blob = (1.0 - d * d) * pow(1.0 - t, 1.5);
return colour * 2.0 * blob * (1.0 - smoothstep(0.6, 1.0, t));
}
const vec3 GLOW_COLOUR = vec3(0.1, 0.06, 0.012) * 1.1 * 0.3;
vec3 thrusterGlow(float d) {
float g = 1.0 - d;
return GLOW_COLOUR * g * g;
}
vec4 smokeColour(vec2 local, vec4 colour) {
float a = colour.a * (1.0 - smoothstep(0.2, 1.0, abs(local.x)));
return vec4(colour.rgb * a, a);
}
vec4 bubbleColour(float d, float alpha) {
float rim = smoothstep(0.65, 0.9, d) * (1.0 - smoothstep(0.9, 1.0, d));
float a = alpha * (0.25 * rim + 0.08);
return vec4(vec3(0.8, 0.9, 1.0) * a * 1.2, a);
}
vec3 shapedGlow(float d, vec3 colour, float fade) {
float core = pow(max(1.0 - d / max(fade, 0.15), 0.0), 2.0);
float ring = smoothstep(0.55, 0.85, d) * (1.0 - smoothstep(0.85, 1.0, d));
float fill = (1.0 - d * d) * 0.35;
return (vec3(1.0, 0.95, 0.85) * core + colour * (ring * 0.9 + fill)) * fade;
}
void main() {
float d = abs(vLocal.x);
bool disc = vRound == 1u || vRound == SHAPED || vRound == GLOW || vRound == BUBBLE;
if (disc) d = length(vec2(vLocal.x, vLocal.y * 2.0 - 1.0));
if (d > 1.0) discard;
float glow = (1.0 - d * d) * vColour.a;
bool trail = vRound == SMOKE || vRound == BUBBLE || vRound == GLOW;
if (classMode()) {
if (glow < 0.25 || trail) discard;
fragColour = vec4(float(vClass) / 255.0, 0.0, 0.0, 1.0);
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
fragColour = vec4(thrusterGlow(d), 0.0);
return;
}
if (vRound == SHAPED) {
fragColour = vec4(shapedGlow(d, vColour.rgb, vColour.a), 0.0);
return;
}
if (vRound == FLAME) {
fragColour = vec4(flameGlow(vLocal), 0.0);
return;
}
fragColour = vec4(vColour.rgb * glow, 0.0);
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
const uint FONT[11] = uint[11](
0x7B6Fu, 0x2C97u, 0x73E7u, 0x73CFu, 0x5BC9u, 0x79CFu, 0x79EFu, 0x7249u, 0x7BEFu, 0x7BCFu, 0x54A5u
);
uint glyphOf(int slot, uint percent) {
if (slot == 0) return FONT[10];
if (slot == 1) return FONT[percent % 10u];
return percent >= 10u ? FONT[percent / 10u] : 0u;
}
void main() {
int index = gl_VertexID;
vec4 centre = frame.viewProjection * vec4(bar.xyz, 1.0);
float pixels = clamp(extra.x * frame.viewport.w / max(centre.w, 1e-3), MIN_PIXELS, MAX_PIXELS) * frame.ui.x;
float high = max(3.0, frame.viewport.z * 0.6) * frame.ui.x * frame.ui.y;
float value = clamp(bar.w, 0.0, 1.0);
bool isBuild = extra.w > 0.5;
bool isGlyph = index >= 12;
bool fill = index >= 6 && !isGlyph;
int c = ORDER[index % 6];
float u = c == 1 || c == 2 ? 1.0 : 0.0;
float vUp = c >= 2 ? 1.0 : 0.0;
float down = -extra.z * (high + 2.0);
float inset = fill ? 1.0 : 0.0;
float x = -0.5 * pixels + inset + u * (fill ? (pixels - 2.0) * value : pixels);
float y = (vUp - 0.5) * (high - 2.0 * inset) + down;
uint glyph = 0u;
if (isGlyph) {
int slot = (index - 12) / 6;
float tall = high * GLYPH_HEIGHT;
float wide = tall * 0.62;
x = -0.5 * pixels - 3.0 - wide * float(slot + 1) + u * wide * 0.8;
y = (vUp - 0.5) * tall + down;
if (isBuild && pixels >= GLYPH_MIN_BAR) glyph = glyphOf(slot, uint(value * 100.0));
}
vec2 offset = vec2(x, y) * 2.0 / frame.viewport.xy;
gl_Position = centre.w <= 0.0 || (isGlyph && glyph == 0u) ? HIDDEN : vec4(centre.xy + offset * centre.w, 0.0, centre.w);
vec3 warm = mix(vec3(0.9, 0.1, 0.05), vec3(0.95, 0.85, 0.1), clamp(value * 2.0, 0.0, 1.0));
vec3 colour = mix(warm, vec3(0.15, 0.85, 0.2), clamp(value * 2.0 - 1.0, 0.0, 1.0));
if (isBuild) colour = vec3(1.0);
vColour = fill || isGlyph ? colour : vec3(0.05);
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
void main() {
vec4 texel = texture(atlas, vUv);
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
layout(location = 1) in vec4 look;
out vec2 vUv;
out vec4 vColour;
flat out uint vTeam;
const float ATLAS_CELLS = float(SCENE_ATLAS_CELLS);
const float SELECTED_WHITE = 0.8;
const vec2 CORNERS[6] = vec2[6](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, 1.0));
void main() {
vec4 centre = frame.viewProjection * vec4(place.xyz, 1.0);
vec2 corner = CORNERS[gl_VertexID];
vec2 offset = corner * look.x * 2.0 / frame.viewport.xy;
uint team = uint(place.w) % 256u;
uint cell = uint(look.z);
vec2 at = vec2(float(cell % uint(ATLAS_CELLS)), float(cell / uint(ATLAS_CELLS)));
gl_Position = centre.w <= 0.0 ? HIDDEN : vec4(centre.xy + offset * centre.w, 0.0, centre.w);
vUv = (at + vec2(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5)) / ATLAS_CELLS;
vec3 colour = texelFetch(teams, ivec2(int(team), 0), 0).rgb;
vColour = vec4(mix(colour, vec3(1.0), look.w > 0.5 ? SELECTED_WHITE : 0.0), look.y);
vTeam = team;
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

/** include/water-over.glsl */
export const WATER_OVER_GLSL = `const float SHORE_DEPTH = 3.0;
const vec3 WATER_SKY = vec3(0.55, 0.66, 0.80);
uniform sampler2D waveTexture;
const float WAVE_SIZE = 256.0;
const float WAVE_AMPLITUDE = 0.9;
const float WAVE_DRIFT = 0.001;
vec3 waveNormal(vec2 world, float footprint) {
if (!effect(FX_WATER_WAVES)) return vec3(0.0, 1.0, 0.0);
float drift = frame.waterFresnel.z * WAVE_DRIFT;
vec3 sum = vec3(0.0);
float scale = 1.0 / 1024.0;
float strength = WAVE_AMPLITUDE;
for (int i = 0; i < 4; i++) {
vec2 uv = world * scale + vec2(i == 1 ? -drift : drift);
float level = max(log2(footprint * scale * WAVE_SIZE), 0.0);
sum += (textureLod(waveTexture, uv, level).rgb * 2.0 - 1.0) * strength;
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
vec4 waterOver(vec3 v, vec3 n, float shallow) {
float cosine = max(dot(v, n), 0.0);
float angle = 1.0 - cosine;
float ambient = smoothstep(-1.3, 0.0, -cosine) * frame.waterBase.w;
float share = 0.1 + 0.1 * frame.waterAbsorb.w * shallow;
vec3 colour = (frame.water.rgb * 0.4 + vec3(ambient)) * share;
float below = 1.0 - share;
if (effect(FX_WATER_SKY)) {
float fresnel = clamp((frame.waterSpecular.w + frame.waterFresnel.x * pow(angle, frame.waterFresnel.y)) * shallow, 0.0, 1.0);
colour = mix(colour, WATER_SKY, fresnel);
below *= 1.0 - fresnel;
vec3 mirrored = reflect(-frame.sun.xyz, n);
float highlight = angle * pow(max(dot(mirrored, v), 0.0), frame.waterMin.w) * shallow;
colour += frame.waterSpecular.rgb * highlight;
}
return vec4(colour, 1.0 - below);
}
vec4 waterAt(vec2 world, float depth, float cover, float footprint) {
vec3 p = vec3(world.x, 0.0, world.y);
vec3 v = normalize(frame.eye.xyz - p);
vec4 c = waterOver(v, waveNormal(world, footprint), shallowScale(depth, v)) * cover;
return vec4(mix(c.rgb, HAZE_COLOUR * c.a, hazeAt(p)), c.a);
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

/** model.frag */
export const MODEL_FRAG = `${FRAGMENT_GLSL}
const float MIN_ROUGHNESS = 0.04;
const float ENV_AMBIENT = 0.23;
#ifdef FEATURES
const float BRIGHTNESS = 1.3;
#else
const float BRIGHTNESS = 1.5;
#endif
const vec3 ENV_ZENITH = vec3(0.70, 0.66, 0.58);
const vec3 ENV_HORIZON = vec3(0.62, 0.58, 0.50);
const vec3 ENV_GROUND = vec3(0.30, 0.27, 0.22);
const float NANO_LINE = 100.0;
const vec4 GHOST_FREE = vec4(0.7, 1.0, 1.0, 0.4);
const vec4 GHOST_BLOCKED = vec4(1.0, 0.5, 0.5, 0.4);
const vec4 GHOST_QUEUED = vec4(0.9, 0.9, 0.9, 0.3);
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
vec3 barShading(vec3 albedo, vec3 other, vec3 n, vec3 v, float ao) {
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
float shadow = smoothstep(0.0, 0.35, nDotLu);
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
vec3 nanoframe(vec3 shaded, vec3 team, float h, float p, float nDotL) {
vec4 levels = pow(vec4(p), vec4(3.0, 1.5, 0.7, 0.35));
vec3 pulse = mix(team, team * 1.78, 0.5 + 0.5 * sin(frame.shots.x * 0.15));
vec3 c = shaded;
if (h > levels.y) c = mix(c, pulse, smoothstep(levels.y, levels.z, h));
if (h > levels.z) c = pulse * clamp(nDotL, 0.3, 1.0);
if (h > levels.w) {
float top = smoothstep(levels.w, 1.0, h);
float alpha = max(0.4, max(p, 1.0 - top));
c = pulse * (0.3 + 0.7 * clamp(nDotL * 0.5 + 0.5, top * 0.2, 1.0)) * alpha;
}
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
in float vHeight;
flat in float vBuilt;
vec3 treeLuma(vec3 c, float id) {
float saturation = clamp(dot(abs(c - c.gbr), vec3(1.0)), 0.0, 1.0);
return fract(id * vec3(0.01, 0.013, 0.017) - 0.5) * saturation + 1.0;
}
void main() {
vec4 c = texture(tex1, vUv);
vec4 other = texture(tex2, vUv);
vec3 bump = texture(normalTex, vUv).xyz;
vec3 dpx = dFdx(vWorld);
vec3 dpy = -dFdy(vWorld);
vec2 duvx = dFdx(vUv);
vec2 duvy = -dFdy(vUv);
bool building = vDrawHeight < 1e8;
if (dither(pixel()) >= vFade || other.a < 0.5) discard;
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
vec3 albedo = mix(base, team, c.a);
vec3 n = normalize(dot(vNormal, vNormal) > 0.0 ? vNormal : vec3(0.0, 1.0, 0.0));
if (effect(FX_NORMAL_MAPS)) n = mappedNormal(n, dpx, dpy, duvx, duvy, bump);
vec3 v = normalize(frame.eye.xyz - vWorld);
float nDotL = clamp(dot(n, frame.sun.xyz), 0.0, 1.0);
vec3 shaded = barShading(albedo, surface.w > 0.5 ? surface.xyz : other.rgb, n, v, vAo);
#ifdef GHOST
vec4 tint = vBuilt > 1.5 ? GHOST_QUEUED : (vBuilt > 0.5 ? GHOST_BLOCKED : GHOST_FREE);
fragColour = vec4(hazed(shaded, vWorld) * tint.rgb, tint.a);
return;
#endif
if (building) {
float h = clamp(vHeight / vDrawHeight, 0.0, 1.0);
shaded = nanoframe(shaded, team, h, clamp(vBuilt, 0.0, 1.0), nDotL);
}
fragColour = vec4(hazed(shaded, vWorld), 1.0);
}
`;

/** model.vert */
export const MODEL_VERT = `${VERTEX_GLSL}
uniform sampler2D palette;
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec2 uv;
layout(location = 3) in uint piece;
layout(location = 4) in vec4 place;
layout(location = 5) in vec4 turn;
layout(location = 6) in vec4 extra;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUv;
flat out uint vTeam;
flat out float vFade;
out float vAo;
flat out float vDrawHeight;
out float vHeight;
flat out float vBuilt;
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
vec3 model = (rotateBy(q, position) + mix(t0.xyz, t1.xyz, a)) * modelScale(extra.w);
vec3 world = place.xyz + rotateBy(turn, model);
gl_Position = t1.w > 0.5 ? HIDDEN : clipOf(world);
vWorld = world;
vNormal = rotateBy(turn, rotateBy(q, normal));
vUv = vec2(uv.x, 1.0 - uv.y);
vTeam = uint(place.w) % 256u;
vFade = extra.x;
vDrawHeight = extra.y;
vBuilt = extra.w;
vHeight = model.y;
#ifdef FEATURES
vAo = 1.0;
#else
vAo = clamp(fract(uv.x * 16384.0), 0.1, 1.0);
#endif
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
float trail(uint kind) {
switch (kind) {
case 3u: case 4u: return 2.5;
case 7u: return 8.0;
case 12u: return 0.5;
default: return 1.5;
}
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
vec3 head = predicted(k);
if (kind == 0u || now < velocityBorn.w || !inSight(head)) {
hide();
return;
}
if (isRocket(kind)) {
vec4 flame = weaponFlame(weapon);
vec3 motion = velocityBorn.xyz + (k + 0.5) * acceleration;
vec3 along = dot(motion, motion) > 1e-8 ? normalize(motion) : vec3(0.0, 1.0, 0.0);
vColour = vec4(1.0);
if (second) {
if (flame.z <= 0.0) {
hide();
return;
}
discCorner(head - along * flame.x * 0.4, flame.z * 2.2, corner);
vRound = GLOW;
return;
}
segmentCorner(head - along * flame.x, head, visibleWidth(flame.y * 2.0, head, 2.0), corner);
vRound = FLAME;
return;
}
if (second) {
hide();
return;
}
vec4 size = weaponSize(weapon);
float width = clamp(size.x, 1.5, 6.0) * 1.5;
vec3 colour = weaponColour(weapon, kind);
if (kind == 7u) {
width = 1.5;
colour = vec3(0.35, 0.65, 0.9);
}
segmentCorner(predicted(k - trail(kind)), head, visibleWidth(width, head, 2.0), corner);
vColour = vec4(colour, 1.0);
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

/** terrain.frag */
export const TERRAIN_FRAG = `${FRAGMENT_GLSL}
${HEIGHTS_GLSL}
${TERRAIN_AT_GLSL}
${WATER_OVER_GLSL}
${SEA_FLOOR_GLSL}
layout(std140) uniform Ground {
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
${FOG_SHADE_GLSL}
uniform sampler2D mapTexture;
uniform sampler2DArray tiles;
uniform sampler2D distribution;
uniform sampler2DArray splatNormals;
uniform sampler2D blendNormals;
uniform sampler2D groundNormals;
uniform sampler2D specularTex;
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
if (ground.flags.x == 0u) {
float d = max(dot(surface, frame.sun.xyz), 0.0);
return minimap * seaFloor(vec3(0.6 + 0.4 * d), d, height);
}
float near = 1.0 - smoothstep(TILE_FADE.x, TILE_FADE.y, log2(max(footprint, 1e-6)));
vec3 diffuse = mix(minimap, tile, near);
vec3 normal = surface;
if (ground.flags.z == 1u) normal = normalize(mix(normal, stn(surface, blend.xyz * 2.0 - 1.0), blend.a));
float detail = 0.0;
if (ground.flags.y == 1u) {
float strength = min(1.0, dot(cofac, vec4(1.0)));
vec4 splat = n0 * cofac.r + n1 * cofac.g + n2 * cofac.b + n3 * cofac.a;
splat.y = max(splat.y, 0.01);
if (ground.flags.w == 1u) detail = clamp(splat.a, -1.0, 1.0);
normal = normalize(mix(normal, normalize(stn(surface, splat.xyz)), strength));
}
float light = max(dot(normal, frame.sun.xyz), 0.0);
vec3 shade = (ground.ambient.rgb + ground.diffuse.rgb * light) * SMF_INTENSITY_MULT;
return (diffuse + detail) * seaFloor(shade, light, height) + groundSpecular(height, normal, spec);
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
vec3 c = fogged(groundColour(height, surface, minimap, footprint, tile, cofac, n0, n1, n2, n3, blend, spec), vWorld);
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
vec3 gridNormal(int x, int z, int d) {
float s = frame.terrainScale.x;
return vec3(heightAt(x - d, z) - heightAt(x + d, z), 2.0 * float(d) * s, heightAt(x, z - d) - heightAt(x, z + d));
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
float smokeFade(float t, vec3 e, vec3 dir) {
return clamp((1.0 - t) * (0.7 + abs(dot(e, dir))), 0.0, 1.0);
}
void bubbleCorner(float age, int c) {
vec3 at = fromFrame.xyz + vec3(0.0, 0.2 * age, 0.0);
if (age > to.x || at.y > 0.0) {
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
gl_Position = clipOf(end + across * side * half_);
vLocal = vec2(side, newer ? 1.0 : 0.0);
float fade = smokeFade(t, e, dir) * smoke.w;
if (!newer && (word & FIRST_PIECE) != 0u) fade = 0.0;
vColour = vec4(vec3(smoke.z), fade);
vRound = SMOKE;
}
void main() {
uint weapon = word >> 16u;
float age = frame.shots.x - fromFrame.w;
vClass = CLASS_EFFECT;
vRound = 0u;
if (age < 0.0) {
hide();
return;
}
if ((word & BUBBLE_PIECE) != 0u) bubbleCorner(age, gl_VertexID);
else smokeCorner(weapon, age, gl_VertexID);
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
fragColour = waterAt(vWorld, depth, cover, footprint);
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
