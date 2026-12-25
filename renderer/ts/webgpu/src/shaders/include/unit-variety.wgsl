// Looks being tried out: units of one type that differ. All patterns lie in the piece's own space and
// are seeded by the unit's id (unit-wear.ts), so that they move with it and are the same in every
// frame and every viewing. The team's colour stays: every change is weaker where it shows.
const LOOK_WEAR = 65536u;
const LOOK_SHADE = 131072u;
const LOOK_DETAIL = 262144u;
const LOOK_DAMAGE = 524288u;
const LOOK_VARIETY = LOOK_WEAR | LOOK_SHADE | LOOK_DETAIL | LOOK_DAMAGE;

const TEAM_KEPT = 0.9; // how much of a change the team's colour holds off
// The least of its own brightness that paint keeps, whatever adds up on it: undamaged and wrecked. A
// unit much darker than its like would read as another kind.
const KEPT = 0.7;
const KEPT_BURNT = 0.45;
const SHADES = 0.5; // stops between the lightest and the darkest paint

// What a fragment's place on its unit is.
struct Spot {
  at: vec3f,     // in the piece at rest, elmos
  normal: vec3f, // there
  height: f32,   // above the unit's base
  bright: f32,   // the brightness of its clean paint
  recess: f32,   // the baked corner shading, 0 open to 1 deep
  relief: f32,   // how much brighter the texture is here than around: painted edges up, seams down
  unit: f32,     // the unit's pattern, 0 to 255
  pixel: f32,    // elmos a pixel covers
  ground: vec3f, // the ground's colour around it (unit-ground.wgsl)
  tall: f32,     // how high the unit is
  dice: vec4f,   // four numbers of the unit's own, 0 to 1 each
  plane: vec3f,  // the point on the surface's plane, and which plane
  plate: Plate,  // the plate it lies on
}

struct Paint {
  base: vec3f,
  material: vec3f, // emission, metalness, roughness
  normal: vec3f,   // in the piece
}

// Four smooth noises at once, 0 to 1, one hill a unit. The coordinates are bent, so that the texture's
// straight blend between its texels has no creases.
fn volumeNoise(p: vec3f) -> vec4f {
  let i = floor(p);
  let f = p - i;
  return textureSampleLevel(noiseVolume, noiseSampler, (i + f * f * (3.0 - 2.0 * f) + 0.5) / f32(SCENE_NOISE_SIDE), 0.0);
}

// The noises of hills of `size` elmos, even where those are smaller than some pixels.
fn resolvedNoise(p: vec3f, size: f32, pixel: f32) -> vec4f {
  let shown = resolved(0.5 * size, pixel);
  if (shown <= 0.0) { return vec4f(0.5); }
  return mix(vec4f(0.5), volumeNoise(p / size), shown);
}

// Four numbers of a unit, 0 to 1 each.
fn unitDice(unit: f32) -> vec4f {
  return vec4f(spaceCell(vec3f(unit, 3.0, 7.0)), spaceCell(vec3f(unit, 19.0, 2.0)), spaceCell(vec3f(5.0, unit, 31.0)), spaceCell(vec3f(11.0, 23.0, unit)));
}

// 1 while details of `size` elmos are at least two pixels wide, 0 from one pixel down.
fn resolved(size: f32, pixel: f32) -> f32 {
  return smoothstep(1.0, 2.0, size / max(pixel, 1e-4));
}

// The surface's plane: the two axes of the piece it faces least, and which one it faces.
fn plane(p: vec3f, n: vec3f) -> vec3f {
  let a = abs(n);
  if (a.y >= a.x && a.y >= a.z) { return vec3f(p.xz, 1.0 + step(0.0, n.y)); }
  if (a.x >= a.z) { return vec3f(p.zy, 3.0 + step(0.0, n.x)); }
  return vec3f(p.xy, 5.0 + step(0.0, n.z));
}

// Plates in rows of uneven widths: the plate's own number and how far its border is, elmos.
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

// SHADE: each unit its own paint: its light panels from white over grey to sand or blue grey, its dark
// ones from black to gunmetal or brown, duller or shinier, and some plates lighter or darker.
fn shaded(paint: Paint, spot: Spot, bare: f32) -> Paint {
  var out = paint;
  let dice = spot.dice;
  let plate = spot.plate.dice * 2.0 - 1.0;
  let odd = sign(plate) * smoothstep(0.35, 0.6, abs(plate)) * resolved(PLATE.y * 0.5, spot.pixel);
  let warmth = mix(-0.03, 0.07, dice.y); // hardly blue: that would read as a team's colour
  let tint = vec3f(1.0 + warmth, 1.0, 1.0 - 1.3 * warmth);
  let luma = dot(paint.base, LUMA);
  // paint near white is over the top of the tone curve: only darker shows there, only lighter near black
  let light = smoothstep(0.25, 0.7, luma);
  let darker = exp2(-light * (SHADES * dice.x + 0.25 * max(-odd, 0.0)));
  let lighter = (1.0 - light) * (0.08 * dice.x + 0.03 * odd);
  let own = max(paint.base * darker + lighter, vec3f(0.0)) * tint;
  out.base = mix(paint.base, own, bare);
  out.material.z = clamp(paint.material.z + (0.36 * (dice.z - 0.5) + 0.12 * odd) * bare, 0.0, 1.0);
  return out;
}

// WEAR: dust low down, on top and in recesses, soot in blots, bare metal on painted edges, scratches.
const DUST = vec3f(0.34, 0.29, 0.23);
const BARE_METAL = vec3f(0.62, 0.60, 0.57);
fn weathered(paint: Paint, spot: Spot, bare: f32) -> Paint {
  var out = paint;
  let age = 0.1 + 1.1 * spot.dice.w * spot.dice.w; // how long it has been out here
  let p = spot.at + spot.unit * 3.7;
  let broad = volumeNoise(p * 0.12).x;
  let middle = resolvedNoise(p, 2.2, spot.pixel).x;
  let fine = resolvedNoise(p, 0.6, spot.pixel).x;
  let patchy = 0.5 * broad + 0.32 * middle + 0.18 * fine;

  let low = exp(-max(spot.height, 0.0) / 9.0);
  let up = select(max(spot.normal.y, 0.0), 0.0, look(LOOK_DUST)); // roofs stay clean of the map's dust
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

// DUST: the map's own, on a unit's lowest third, thickest at its foot, and in recesses below its top;
// on some units more. Its roof and turret stay clean.
const UNKNOWN_HEIGHT = 30.0;
const DUSTY = vec2f(8.0, 36.0); // the least and the most of a unit that gets dusty, elmos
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

// Thin straight scratches, a few in some cells of the plane.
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

// DETAIL: brushed grain, seams between plates and a small relief, for close views.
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

// DAMAGE: over today's soot, burnt blots with crisp ragged rims and bare metal, by the health lost.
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

// A colour made at least as bright as `least`.
fn noDarker(colour: vec3f, least: f32) -> vec3f {
  return colour * max(1.0, least / max(dot(colour, LUMA), 1e-4));
}

// A fragment's paint with the looks that are on. `mask`: how much of it is the team's colour.
fn varied(paint: Paint, spot: Spot, wear: f32, mask: f32) -> Paint {
  var out = paint;
  let bare = (1.0 - TEAM_KEPT * smoothstep(0.0, 0.5, mask)) * (1.0 - 0.9 * paint.material.x); // its lights stay
  if (look(LOOK_SHADE)) { out = shaded(out, spot, bare); }
  if (look(LOOK_DETAIL)) { out = detailed(out, spot, bare); }
  if (look(LOOK_WEAR)) { out = weathered(out, spot, bare); }
  if (look(LOOK_DUST)) { out = dusted(out, spot, bare); }
  if (look(LOOK_DAMAGE)) { out = scorched(out, spot, wear, bare); }
  out.base = noDarker(out.base, mix(KEPT, KEPT_BURNT, min(wear, 1.0)) * spot.bright);
  return out;
}
