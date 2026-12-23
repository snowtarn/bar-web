// The water's own light over the ground below it (a look being tried out): turquoise in the
// shallows, deep blue further down, on the map's own water colours, and foam rolling in at the
// shore. Drawn with the ground, so that the fog and the waves' refraction lie over it.
const SHALLOW_WATER = 22.0; // elmos of depth over which the shallow colour is reached
const DEEP_WATER = 45.0; // and over which it turns to the deep one
const FOAM_WIDTH = 46.0; // elmos from the shore

// The map's colour of shallow water, as bright as `light`.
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

// Foam at `shore` elmos from the shoreline: a line at the edge and two rolling in, torn by noise.
fn foamAt(world: vec2f, shore: f32) -> f32 {
  if (shore < 0.0 || shore > FOAM_WIDTH) { return 0.0; }
  let t = frame.shots.x;
  let bend = cloudNoise(world / 90.0) * 1.4 + cloudNoise(world / 23.0) * 0.5;
  let phase = shore / 20.0 + t * 0.02 + bend;
  let roll = pow(0.5 + 0.5 * cos(phase * 6.2832 * 0.8), 5.0) * (1.0 - shore / FOAM_WIDTH);
  let edge = 1.0 - smoothstep(3.0, 9.0, shore + 5.0 * bend - 4.0);
  let torn = smoothstep(0.2, 0.7, cloudNoise(world / 11.0 + vec2f(t * 0.01, 0.0)));
  return clamp(max(edge, roll) * mix(0.35, 1.0, torn), 0.0, 1.0);
}

// The ground's colour with the water's over it. `slope`: how fast the depth grows, elmos an elmo.
fn inWater(ground: vec3f, world: vec2f, depth: f32, slope: f32, sunlight: f32) -> vec3f {
  if (!look(LOOK_WATER) || frame.water.w < 0.5 || depth <= 0.0) { return ground; }
  let body = waterBody(ground, depth, sunlight);
  let foam = foamAt(world, depth / max(slope, 0.02));
  return mix(body, vec3f(0.80, 0.84, 0.86) * (0.6 + 0.4 * sunlight), 0.75 * foam);
}
