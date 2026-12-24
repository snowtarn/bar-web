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

// Foam at `shore` elmos from the shoreline: a thin line at the edge, here wider, there gone, and two
// faint ones rolling in; thinner still from afar, where a pixel is `footprint` elmos.
fn foamAt(world: vec2f, shore: f32, footprint: f32) -> f32 {
  if (shore < 0.0 || shore > FOAM_WIDTH) { return 0.0; }
  let t = frame.waterFresnel.z;
  let broad = cloudNoise(world / 85.0 + 7.0);
  let middle = cloudNoise(world / 23.0 + vec2f(t * 0.004, 0.0));
  let turned = vec2f(dot(world, vec2f(0.8, 0.6)), dot(world, vec2f(-0.6, 0.8))); // so that no grid shows
  let fine = cloudNoise(turned / 9.0 - vec2f(0.0, t * 0.01));
  let finest = cloudNoise(turned.yx / 3.7 + vec2f(t * 0.006, 0.0));
  let edge = 1.0 - smoothstep(0.0, 2.0 + 12.0 * broad, shore + 5.0 - 5.0 * (middle + finest));
  let phase = shore / 20.0 + t * 0.02 + broad * 1.4 + middle * 0.5;
  let out = 1.0 - shore / FOAM_WIDTH;
  let roll = 0.5 * pow(0.5 + 0.5 * cos(phase * 6.2832 * 0.8), 5.0) * out * out;
  let torn = smoothstep(0.36, 0.62, 0.4 * middle + 0.35 * fine + 0.25 * finest);
  return clamp(max(edge, roll) * torn, 0.0, 1.0) * mix(1.0, 0.7, smoothstep(1.0, 4.0, footprint));
}

// The ground's colour with the water's over it. `slope`: how fast the depth grows, elmos an elmo.
fn inWater(ground: vec3f, world: vec2f, depth: f32, slope: f32, sunlight: f32, footprint: f32) -> vec3f {
  if (!look(LOOK_WATER) || frame.water.w < 0.5 || depth <= 0.0) { return ground; }
  let body = waterBody(ground, depth, sunlight);
  let foam = foamAt(world, depth / max(slope, 0.02), footprint);
  return mix(body, vec3f(0.80, 0.84, 0.86) * (0.6 + 0.4 * sunlight), 0.75 * foam);
}
