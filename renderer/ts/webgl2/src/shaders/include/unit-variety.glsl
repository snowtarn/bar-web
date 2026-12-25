// webgpu's include/unit-variety.wgsl. Looks being tried out: units of one type that differ. All patterns lie in the piece's own space and
// are seeded by the unit's id (unit-wear.ts), so that they move with it and are the same in every
// frame and every viewing. The team's colour stays: every change is weaker where it shows.
const uint LOOK_WEAR = 65536u;
const uint LOOK_SHADE = 131072u;
const uint LOOK_DETAIL = 262144u;
const uint LOOK_DAMAGE = 524288u;
const uint LOOK_VARIETY = LOOK_WEAR | LOOK_SHADE | LOOK_DETAIL | LOOK_DAMAGE;

uniform sampler3D noiseVolume; // scene noise-volume.ts

const float TEAM_KEPT = 0.9; // how much of a change the team's colour holds off
// The least of its own brightness that paint keeps, whatever adds up on it: undamaged and wrecked. A
// unit much darker than its like would read as another kind.
const float KEPT = 0.7;
const float KEPT_BURNT = 0.45;
const float SHADES = 0.5; // stops between the lightest and the darkest paint

// A plate's own number and how far its border is, elmos.
struct Plate { float dice; vec2 border; };

// What a fragment's place on its unit is.
struct Spot {
  vec3 at;     // in the piece at rest, elmos
  vec3 normal; // there
  float height;   // above the unit's base
  float bright;   // the brightness of its clean paint
  float recess;   // the baked corner shading, 0 open to 1 deep
  float relief;   // how much brighter the texture is here than around: painted edges up, seams down
  float unit;     // the unit's pattern, 0 to 255
  float pixel;    // elmos a pixel covers
  vec3 ground; // the ground's colour around it (unit-ground.glsl)
  float tall;     // how high the unit is
  vec4 dice;   // four numbers of the unit's own, 0 to 1 each
  vec3 plane;  // the point on the surface's plane, and which plane
  Plate plate;  // the plate it lies on
};

struct Paint {
  vec3 base;
  vec3 material; // emission, metalness, roughness
  vec3 normal;   // in the piece
};

// Four smooth noises at once, 0 to 1, one hill a unit. The coordinates are bent, so that the texture's
// straight blend between its texels has no creases.
vec4 volumeNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  return textureLod(noiseVolume, (i + f * f * (3.0 - 2.0 * f) + 0.5) / float(SCENE_NOISE_SIDE), 0.0);
}

// 1 while details of `size` elmos are at least two pixels wide, 0 from one pixel down.
float resolved(float size, float pixel) {
  return smoothstep(1.0, 2.0, size / max(pixel, 1e-4));
}

// The noises of hills of `size` elmos, even where those are smaller than some pixels.
vec4 resolvedNoise(vec3 p, float size, float pixel) {
  float shown = resolved(0.5 * size, pixel);
  if (shown <= 0.0) { return vec4(0.5); }
  return mix(vec4(0.5), volumeNoise(p / size), shown);
}

// Four numbers of a unit, 0 to 1 each.
vec4 unitDice(float unit) {
  return vec4(spaceCell(vec3(unit, 3.0, 7.0)), spaceCell(vec3(unit, 19.0, 2.0)), spaceCell(vec3(5.0, unit, 31.0)), spaceCell(vec3(11.0, 23.0, unit)));
}

// The surface's plane: the two axes of the piece it faces least, and which one it faces.
vec3 plane(vec3 p, vec3 n) {
  vec3 a = abs(n);
  if (a.y >= a.x && a.y >= a.z) { return vec3(p.xz, 1.0 + step(0.0, n.y)); }
  if (a.x >= a.z) { return vec3(p.zy, 3.0 + step(0.0, n.x)); }
  return vec3(p.xy, 5.0 + step(0.0, n.z));
}

// Plates in rows of uneven widths.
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

// SHADE: each unit its own paint: its light panels from white over grey to sand or blue grey, its dark
// ones from black to gunmetal or brown, duller or shinier, and some plates lighter or darker.
Paint shaded(Paint paint, Spot spot, float bare) {
  Paint made = paint;
  vec4 dice = spot.dice;
  float plate = spot.plate.dice * 2.0 - 1.0;
  float odd = sign(plate) * smoothstep(0.35, 0.6, abs(plate)) * resolved(PLATE.y * 0.5, spot.pixel);
  float warmth = mix(-0.03, 0.07, dice.y); // hardly blue: that would read as a team's colour
  vec3 tint = vec3(1.0 + warmth, 1.0, 1.0 - 1.3 * warmth);
  float luma = dot(paint.base, LUMA);
  // paint near white is over the top of the tone curve: only darker shows there, only lighter near black
  float light = smoothstep(0.25, 0.7, luma);
  float darker = exp2(-light * (SHADES * dice.x + 0.25 * max(-odd, 0.0)));
  float lighter = (1.0 - light) * (0.08 * dice.x + 0.03 * odd);
  vec3 own = max(paint.base * darker + lighter, vec3(0.0)) * tint;
  made.base = mix(paint.base, own, bare);
  made.material.z = clamp(paint.material.z + (0.36 * (dice.z - 0.5) + 0.12 * odd) * bare, 0.0, 1.0);
  return made;
}

// Thin straight scratches, a few in some cells of the plane.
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

// WEAR: dust low down, on top and in recesses, soot in blots, bare metal on painted edges, scratches.
const vec3 DUST = vec3(0.34, 0.29, 0.23);
const vec3 BARE_METAL = vec3(0.62, 0.60, 0.57);
Paint weathered(Paint paint, Spot spot, float bare) {
  Paint made = paint;
  float age = 0.1 + 1.1 * spot.dice.w * spot.dice.w; // how long it has been out here
  vec3 p = spot.at + spot.unit * 3.7;
  float broad = volumeNoise(p * 0.12).x;
  float middle = resolvedNoise(p, 2.2, spot.pixel).x;
  float fine = resolvedNoise(p, 0.6, spot.pixel).x;
  float patchy = 0.5 * broad + 0.32 * middle + 0.18 * fine;

  float low = exp(-max(spot.height, 0.0) / 9.0);
  float up = look(LOOK_DUST) ? 0.0 : max(spot.normal.y, 0.0); // roofs stay clean of the map's dust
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

// DUST: the map's own, on a unit's lowest third, thickest at its foot, and in recesses below its top;
// on some units more. Its roof and turret stay clean.
const float UNKNOWN_HEIGHT = 30.0;
const vec2 DUSTY = vec2(8.0, 36.0); // the least and the most of a unit that gets dusty, elmos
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

// DETAIL: brushed grain, seams between plates and a small relief, for close views.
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

// DAMAGE: over today's soot, burnt blots with crisp ragged rims and bare metal, by the health lost.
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

// A colour made at least as bright as `least`.
vec3 noDarker(vec3 colour, float least) {
  return colour * max(1.0, least / max(dot(colour, LUMA), 1e-4));
}

// A fragment's paint with the looks that are on. `mask`: how much of it is the team's colour.
Paint varied(Paint paint, Spot spot, float wear, float mask) {
  Paint made = paint;
  float bare = (1.0 - TEAM_KEPT * smoothstep(0.0, 0.5, mask)) * (1.0 - 0.9 * paint.material.x); // its lights stay
  if (look(LOOK_SHADE)) { made = shaded(made, spot, bare); }
  if (look(LOOK_DETAIL)) { made = detailed(made, spot, bare); }
  if (look(LOOK_WEAR)) { made = weathered(made, spot, bare); }
  if (look(LOOK_DUST)) { made = dusted(made, spot, bare); }
  if (look(LOOK_DAMAGE)) { made = scorched(made, spot, wear, bare); }
  made.base = noDarker(made.base, mix(KEPT, KEPT_BURNT, min(wear, 1.0)) * spot.bright);
  return made;
}
