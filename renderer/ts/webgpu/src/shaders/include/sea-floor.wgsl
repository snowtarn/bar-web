// The ground's shade under water, as the engine's SMF shader shades it
// (SMF_WATER_ABSORPTION) and its minimap's shading texture
// (SMFShadingTextureFragProg.glsl): the map's base colour less its absorption
// for every elmo of depth, at least its least colour, lit by the sun; blended
// in over the first SHALLOW_DEPTH elmos.
const SMF_INTENSITY_MULT = 210.0 / 256.0 + 1.0 / 256.0 - 1.0 / 2048.0 - 1.0 / 4096.0; // the engine's
const SHALLOW_DEPTH = 10.0;
fn seaFloor(shade: vec3f, light: f32, y: f32) -> vec3f {
  if (frame.water.w < 0.5 || y >= 0.0) { return shade; }
  let depth = -y;
  let water = max(frame.waterMin.rgb, frame.waterBase.rgb - frame.waterAbsorb.rgb * min(depth, 1023.0));
  let sun = min(light * 2.0 + 0.4, 1.0);
  return mix(shade, water * SMF_INTENSITY_MULT * sun, min(depth / SHALLOW_DEPTH, 1.0));
}
