// The water's surface (water.wgsl), shared with the ground (terrain.wgsl), which
// draws it where the coarse ground of its level of detail hides the plane.

// How much of the pixel is water: the ground's depth below the surface,
// bilinear between heightmap vertices, against how much it changes across the
// pixel, so the shore is a smooth line drawn over about one pixel.
fn shoreCover(depth: f32, change: f32) -> f32 {
  return clamp(depth / max(change, 1e-4) + 0.5, 0.0, 1.0);
}

// The engine's shallowScale: the distance along the view from the surface to
// the ground (there read from the depth buffer) over SHORE_DEPTH elmos, 0 to 1.
// Here the ground is taken as flat below the point: its depth over the sine of
// the view's angle above the surface.
fn shallowScale(depth: f32, v: vec3f) -> f32 {
  return clamp(depth / max(v.y, 0.05) / SHORE_DEPTH, 0.0, 1.0);
}

// The engine's terms (BumpWaterFS.glsl main, with the surface's normal straight up):
// the surface colour (the map's, times 0.4, plus ambient by the view's angle) mixed
// over what is below by 0.1 + 0.1 surface alpha; then the sky by the Fresnel term
// (fresnelMin + fresnelMax (1 - cos)^fresnelPower); then the sun's highlight. All
// fade out at the shore by shallowScale. Returns the
// premultiplied colour and how much of what is below it hides.
const SHORE_DEPTH = 3.0;
// The engine's bump-mapped surface (BumpWaterFS GetNormal): its wave normal
// texture (scene's wave-texture.ts) read at four scales, each three times
// (perlinLacunarity) finer and 0.9 times (perlinAmplitude) as strong as the
// last, the first repeating every 1,024 elmos; the texture drifts with the
// wind, the second octave against it. The shader declares waveTexture and waveSampler.
const WAVE_SIZE = 256.0;
const WAVE_AMPLITUDE = 0.9;
const WAVE_DRIFT = 0.001; // texture widths a frame (windVector 15 over the engine's 15,000)

// `footprint` (elmos per pixel) picks the mip level, so waves finer than a pixel fade out.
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

// The surface with more of the sky and the sun in it: each wave's side towards the sky's bright
// part is lit, its lee is dark, and the steepest sides towards the sun glitter.
fn livelyWater(colour: vec3f, below: f32, v: vec3f, n: vec3f, fresnel: f32, shallow: f32) -> vec4f {
  let sky = airColour();
  let facing = dot(n.xz, normalize(frame.sun.xz + 1e-4)); // the wave's tilt to the sun
  let share = clamp(fresnel + shallow * (0.02 + 0.25 * max(facing, 0.0)), 0.0, 0.6);
  let h = normalize(frame.sun.xyz + v);
  let glitter = pow(max(dot(n, h), 0.0), 60.0) * shallow;
  let lee = 1.0 - 0.6 * max(-facing, 0.0) * shallow;
  let lit = mix(colour, sky, share) + frame.waterSpecular.rgb * glitter * 0.6;
  return vec4f(lit, 1.0 - below * (1.0 - share) * lee);
}

// A premultiplied colour toned as the ground is.
fn tonedOver(c: vec4f) -> vec4f {
  if (!look(LOOK_TONE)) { return c; }
  let a = max(c.a, 1e-3);
  return vec4f(toned(c.rgb / a) * a, c.a);
}

// The water at surface point (x, 0, z) over ground `depth` elmos below it, `cover`
// of the pixel: its premultiplied colour, hazed (the haze over what is below too).
fn waterAt(world: vec2f, depth: f32, cover: f32, footprint: f32) -> vec4f {
  return waterWith(world, waveNormal(world, footprint), depth, cover);
}

// waterAt with the surface's normal `n`.
fn waterWith(world: vec2f, n: vec3f, depth: f32, cover: f32) -> vec4f {
  let p = vec3f(world.x, 0.0, world.y);
  let v = normalize(frame.eye.xyz - p);
  let c = tonedOver(waterOver(v, n, shallowScale(depth, v))) * cover;
  return vec4f(mix(c.rgb, hazeColour() * c.a, hazeAt(p)), c.a);
}
