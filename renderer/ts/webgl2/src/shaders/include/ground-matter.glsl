// What the ground is made of, close up and at normal height (webgpu's include/ground-matter.wgsl).
// Needs matterTexture and ground-look.glsl before it.
#include "matters.glsl"
uniform sampler2DArray matterMap; // where each matter lies (ground-matter-map.frag)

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
  vec2 bend;   // the slope along x and z
  float shade; // brighter or darker than the map's colour, as a share of it
};

float matterShown(float height, float cliff, float footprint) {
  if (!look(LOOK_MATTER | LOOK_DRIFTS)) return 0.0;
  return (1.0 - cliff) * smoothstep(MATTER_DEPTH, 0.0, height) * (1.0 - smoothstep(MATTER_FAR.x, MATTER_FAR.y, footprint));
}

// The two matters with the largest shares, and the third's share.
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

// One matter around a place, its layer repeating over `size` elmos: slope, height and how far it stands out.
vec4 matterLayer(int layer, vec2 world, float size, float level) {
  return textureLod(matterTexture, vec3(world / size, layer), level - log2(size)) * 2.0 - 1.0;
}

// Close up and wide, `level` being that of a layer over one elmo.
vec4 matterSample(int layer, vec2 world, float level, float close) {
  vec4 sum = vec4(0.0);
  if (close > 0.0) sum += close * CLOSE_STRENGTH[layer] * matterLayer(layer, world, CLOSE[layer], level);
  if (look(LOOK_DRIFTS)) {
    vec4 wide = matterLayer(layer, turnedBy(world, WIDE_TURN), WIDE[layer], level);
    sum += WIDE_STRENGTH[layer] * vec4(turnedBy(wide.xy, vec2(WIDE_TURN.x, -WIDE_TURN.y)), wide.zw);
  }
  return sum;
}

// webgpu's ground-matter.wgsl matterAt: the higher matter over the lower where two meet.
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
