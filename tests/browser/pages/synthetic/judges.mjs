// What the synthetic page's pixel checks must see: parts, shots, tilt, construction, bars,
// features, icons, nano streams, selection rings, fog and the minimap.

const LIMITS = {
  minPartPixels: 30, // pixels a part needs in a close-up for its motion to be judged
  minFixedOverlap: 0.95, // parts that did not move: shared pixels over pixels in either frame
  maxTurnedOverlap: 0.85, // the part that turned
  minShotPixels: 20, // pixels a projectile or an explosion needs in a close-up
  maxShotOffset: 0.02, // of the canvas width: how far its pixels' centre may be from where the interface puts it
  minSubjectPixels: 200, // model pixels a close-up of a tilted, cut or damaged unit needs
  minTiltShare: 0.3, // the tilted model's pixels' shift: at least this share of its centre's (its base stays)
  maxTiltShare: 1.6, // and at most this
  maxTiltAngle: 0.6, // radians between the shift seen and the expected one
  minFramePixelShare: 0.6, // a unit half built: its model's pixels against built (a translucent frame)
  maxFrameDrop: 0.1, // its top comes down by at most this share of the built model's height on screen
  minFrameTeamMatch: 0.95, // its upper part's colour against its team colour (cosine)
  minRingPixels: 40, // a selection ring around a unit in a close-up
  maxRingOffset: 0.15, // its middle from the unit's base on screen, in the ring's widths
  maxFogRatio: 0.7, // unseen against seen ground's brightness, relative to the full view's same ratio
  maxFogBetweenError: 0.08, // the fog halfway between two grids, from the mean of the two (fog factor)
  minFogChange: 0.3, // the fog factor where the grids differ: unseen to seen
  maxFogStep: 0.12, // of the range: the largest step between neighbouring pixels across the fog's edge
  minFogRamp: 6, // pixels the edge takes from 10% to 90% of the range
  minOutlineMove: 1, // pixels the minimap's camera outline moves between frames while the camera moves
  minBarPixels: 20,
  minIconPixels: 40, // icon pixels of the far tanks
  minStreamPixels: 15, // nano stream pixels in a close-up of a builder at work
  maxFillError: 0.12, // the bar's fill against the unit's health
  minFeaturePixels: 30,
  maxFeatureOffset: 0.03, // of the canvas width
};

const pct = (x) => `${(x * 100).toFixed(2)}%`;

// Two close-ups of one unit in class mode, between which only one of its parts
// was turned: its other parts (team-coloured by their texture) must stay on the
// same pixels, the turned part (not team-coloured) must not.
// fixed, turned: maskOverlap() of the two frames' team-coloured and other model pixels.
export function judgePartMoves(fixed, turned) {
  const problems = [];
  if (fixed.a < LIMITS.minPartPixels || turned.a < LIMITS.minPartPixels)
    problems.push(`too few pixels: ${fixed.a} of the fixed parts, ${turned.a} of the turned part`);
  else {
    if (fixed.overlap < LIMITS.minFixedOverlap)
      problems.push(`the fixed parts moved: only ${pct(fixed.overlap)} of their pixels are shared`);
    if (turned.overlap > LIMITS.maxTurnedOverlap)
      problems.push(
        `the turned part did not move: ${pct(turned.overlap)} of its pixels are shared`,
      );
  }
  return problems;
}

// drawn: {name: {seen: {pixels, x, y}, expected: {x, y}}} for the projectile and
// the explosion of the shot check; width: the canvas's, in pixels.
export function judgeShots(drawn, width) {
  const problems = [];
  const limit = Math.max(4, LIMITS.maxShotOffset * width);
  for (const [name, { seen, expected }] of Object.entries(drawn)) {
    if (seen.pixels < LIMITS.minShotPixels) {
      problems.push(`the ${name} has ${seen.pixels} pixels`);
      continue;
    }
    const offset = Math.hypot(seen.x - expected.x, seen.y - expected.y);
    if (offset > limit)
      problems.push(
        `the ${name} is drawn ${offset.toFixed(1)} pixels from where the interface puts it`,
      );
  }
  return problems;
}

// A tilted unit leans the way its orientation says: its model's pixels
// move (against the same unit upright) about as far, and in about the same
// direction, as the orientation moves the model's centre on screen.
export function judgeTilt({ upright, tilted, expectedShift }) {
  if (Math.min(upright.pixels, tilted.pixels) < LIMITS.minSubjectPixels)
    return [`the unit has ${upright.pixels} pixels upright and ${tilted.pixels} tilted`];
  const seen = { x: tilted.x - upright.x, y: tilted.y - upright.y };
  const [a, b] = [Math.hypot(seen.x, seen.y), Math.hypot(expectedShift.x, expectedShift.y)];
  const angle = Math.abs(Math.atan2(seen.y, seen.x) - Math.atan2(expectedShift.y, expectedShift.x));
  const off = Math.min(angle, 2 * Math.PI - angle);
  const problems = [];
  if (a < LIMITS.minTiltShare * b || a > LIMITS.maxTiltShare * b)
    problems.push(`the tilted model moved ${a.toFixed(1)} pixels, its orientation ${b.toFixed(1)}`);
  if (a > 0 && off > LIMITS.maxTiltAngle)
    problems.push(
      `the tilted model moved ${off.toFixed(2)} radians off the orientation's direction`,
    );
  return problems;
}

const cosine = (a, b) =>
  (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b) || 1);

// A unit under construction is drawn whole, as the engine draws it
// with BAR's shader: as high as built, at least LIMITS.minFramePixelShare of
// its pixels (its top a translucent frame), its upper part in its team colour.
export function judgeConstruction({ whole, building, upperColour, teamColour }) {
  if (whole.pixels < LIMITS.minSubjectPixels) return [`the built unit has ${whole.pixels} pixels`];
  const problems = [];
  const share = building.pixels / whole.pixels;
  if (!(share >= LIMITS.minFramePixelShare))
    problems.push(`the unit being built has ${(share * 100).toFixed(0)}% of its built pixels`);
  const drop = (building.minY - whole.minY) / Math.max(1, whole.maxY - whole.minY);
  if (!(drop <= LIMITS.maxFrameDrop))
    problems.push(`the unit being built reaches ${(drop * 100).toFixed(0)}% less high`);
  const match = upperColour ? cosine(upperColour, teamColour) : 0;
  if (!(match >= LIMITS.minFrameTeamMatch))
    problems.push(`its upper part is not in its team colour (match ${match.toFixed(2)})`);
  return problems;
}

// A damaged unit in a close-up has a health bar above it, filled as far
// as its health.
export function judgeBar({ bar, unit, fill, health }) {
  if (bar.pixels < LIMITS.minBarPixels) return [`the health bar has ${bar.pixels} pixels`];
  const problems = [];
  if (!(bar.y < unit.y)) problems.push("the health bar is not above the unit");
  if (Math.abs(fill - health) > LIMITS.maxFillError)
    problems.push(
      `the health bar is ${(fill * 100).toFixed(0)}% full, the unit's health ${(health * 100).toFixed(0)}%`,
    );
  return problems;
}

// Each feature's pixels are centred near where the feature table puts it.
export function judgeFeatures(drawn, width) {
  const problems = [];
  const limit = Math.max(6, LIMITS.maxFeatureOffset * width);
  for (const [name, { seen, expected }] of Object.entries(drawn)) {
    if (seen.pixels < LIMITS.minFeaturePixels) {
      problems.push(`the ${name} has ${seen.pixels} pixels`);
      continue;
    }
    const offset = Math.hypot(seen.x - expected.x, seen.y - expected.y);
    if (offset > limit)
      problems.push(
        `the ${name} is drawn ${offset.toFixed(1)} pixels from where the interface puts it`,
      );
  }
  return problems;
}

// The far tanks are drawn as their icons.
export function judgeIcons({ icons }) {
  if (icons.pixels < LIMITS.minIconPixels)
    return [`the far tanks are drawn as ${icons.pixels} icon pixels`];
  return [];
}

// The nano stream's pixels lie between the builder and its target on screen.
export function judgeBuildStream({ stream, builder, target }) {
  if (stream.pixels < LIMITS.minStreamPixels)
    return [`the nano stream has ${stream.pixels} pixels`];
  const [left, right] = [Math.min(builder.x, target.x), Math.max(builder.x, target.x)];
  const margin = 0.25 * (right - left);
  if (stream.x < left - margin || stream.x > right + margin)
    return [
      `the nano stream's centre (x ${stream.x.toFixed(0)}) is not between its builder and target`,
    ];
  return [];
}

// A selected unit's ring: on screen, centred under the unit (its base),
// wider than the unit, and gone once the unit is no longer selected.
export function judgeRing({ ring, unit, base, afterDeselect }) {
  if (ring.pixels < LIMITS.minRingPixels) return [`the selection ring has ${ring.pixels} pixels`];
  const problems = [];
  const width = Math.max(1, ring.maxX - ring.minX);
  const middle = { x: (ring.minX + ring.maxX) / 2, y: (ring.minY + ring.maxY) / 2 };
  const off = Math.hypot(middle.x - base.x, middle.y - base.y) / width;
  if (!(off <= LIMITS.maxRingOffset))
    problems.push(
      `the ring's middle is ${(off * 100).toFixed(0)}% of its width from the unit's base`,
    );
  if (unit.pixels > 0 && !(width >= unit.maxX - unit.minX))
    problems.push("the ring is narrower than the unit");
  if (afterDeselect > 0) problems.push(`${afterDeselect} ring pixels after deselecting`);
  return problems;
}

// In a team's view a unit it does not see is not drawn; seen, it is.
export function judgeHidden({ unseen, seen }) {
  const problems = [];
  if (unseen > 0) problems.push(`the unit the team does not see has ${unseen} model pixels`);
  if (seen < LIMITS.minSubjectPixels)
    problems.push(`the unit the team sees has ${seen} model pixels`);
  return problems;
}

// The ground out of the view's line of sight is darker than in it,
// against the same two places in the full view (the ground itself differs).
export function judgeFog({ teamView, fullView }) {
  const fog = teamView / Math.max(1e-6, fullView);
  if (fog <= LIMITS.maxFogRatio) return [];
  return [
    `the unseen ground is ${(fog * 100).toFixed(0)}% as bright as in the full view, against the seen`,
  ];
}

// The fog at a place where two grids differ, as a share of the full
// view's brightness: as the first grid (blend 0), halfway (0.5), as the second (1).
export function judgeFogBlend({ before, between, after }) {
  const problems = [];
  if (after - before < LIMITS.minFogChange)
    problems.push(
      `the fog went from ${before.toFixed(3)} to ${after.toFixed(3)} between the grids`,
    );
  const mean = (before + after) / 2;
  if (Math.abs(between - mean) > LIMITS.maxFogBetweenError)
    problems.push(
      `halfway between the grids the fog is ${between.toFixed(3)}, not ${mean.toFixed(3)}`,
    );
  return problems;
}

// The fog factor along a row of pixels across the edge of sight: it
// must change in small steps over several pixels (soft), not jump.
export function fogEdge(profile) {
  const low = Math.min(...profile);
  const range = Math.max(...profile) - low;
  let maxStep = 0;
  let ramp = 0;
  for (let i = 0; i < profile.length; i++) {
    if (i > 0) maxStep = Math.max(maxStep, Math.abs(profile[i] - profile[i - 1]));
    const share = (profile[i] - low) / Math.max(1e-6, range);
    if (share > 0.1 && share < 0.9) ramp++;
  }
  return { range, maxStep: maxStep / Math.max(1e-6, range), ramp };
}

export function judgeFogEdge({ range, maxStep, ramp }) {
  const problems = [];
  if (range < LIMITS.minFogChange)
    problems.push(`the fog changes by ${range.toFixed(3)} across its edge`);
  if (maxStep > LIMITS.maxFogStep)
    problems.push(`the fog's edge steps by ${(maxStep * 100).toFixed(0)}% of its range in a pixel`);
  if (ramp < LIMITS.minFogRamp) problems.push(`the fog's edge is ${ramp} pixels wide`);
  return problems;
}

// The minimap while the camera moves a step every frame: its outline
// (centre in pixels, null if not found) in consecutive frames must move each
// time, and it must have been drawn in every frame drawn meanwhile.
export function judgeMinimap({ outlines, dots, framesDrawn, minimapFrames }) {
  const problems = [];
  if (outlines.some((o) => o === null))
    problems.push("the camera's outline is missing on the minimap");
  for (let i = 1; i < outlines.length; i++) {
    const [a, b] = [outlines[i - 1], outlines[i]];
    if (a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) < LIMITS.minOutlineMove)
      problems.push(
        `the outline did not move from frame ${i - 1} to ${i}: the minimap lags the frames`,
      );
  }
  if (dots === 0) problems.push("no unit dots on the minimap");
  if (minimapFrames < framesDrawn)
    problems.push(`the minimap was drawn in ${minimapFrames} of ${framesDrawn} frames`);
  return problems;
}
