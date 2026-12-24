// The water's surface (webgpu's include/water-over.wgsl), shared by water.frag and terrain.frag.
const float SHORE_DEPTH = 3.0;
const vec3 WATER_SKY = vec3(0.55, 0.66, 0.80);

// The engine's bump-mapped surface (webgpu's water-over.wgsl waveNormal).
#ifdef WAVES_IN_MATTER
const float WAVE_LAYER = 6.0; // of matterTexture, twice across it (passes/ground-matter.ts)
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

// webgpu's water-over.wgsl livelyWater.
vec4 livelyWater(vec3 colour, float below, vec3 v, vec3 n, float fresnel, float shallow) {
  float facing = dot(n.xz, normalize(frame.sun.xz + 1e-4));
  float share = clamp(fresnel + shallow * (0.02 + 0.25 * max(facing, 0.0)), 0.0, 0.6);
  vec3 h = normalize(frame.sun.xyz + v);
  float glitter = pow(max(dot(n, h), 0.0), 60.0) * shallow;
  float lee = 1.0 - 0.6 * max(-facing, 0.0) * shallow;
  vec3 lit = mix(colour, airColour(), share) + frame.waterSpecular.rgb * glitter * 0.6;
  return vec4(lit, 1.0 - below * (1.0 - share) * lee);
}

// The premultiplied colour, and how much of what is below it hides.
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

// A premultiplied colour toned as the ground is.
vec4 tonedOver(vec4 c) {
  if (!look(LOOK_TONE)) return c;
  float a = max(c.a, 1e-3);
  return vec4(toned(c.rgb / a) * a, c.a);
}

// The water at surface point (x, 0, z) with the normal `n`, over ground `depth` below it, `cover` of the pixel, hazed.
vec4 waterWith(vec2 world, vec3 n, float depth, float cover) {
  vec3 p = vec3(world.x, 0.0, world.y);
  vec3 v = normalize(frame.eye.xyz - p);
  vec4 c = tonedOver(waterOver(v, n, shallowScale(depth, v))) * cover;
  return vec4(mix(c.rgb, HAZE_COLOUR * c.a, hazeAt(p)), c.a);
}

// waterWith the waves' normal.
vec4 waterAt(vec2 world, float depth, float cover, float footprint) {
  return waterWith(world, waveNormal(world, footprint), depth, cover);
}
