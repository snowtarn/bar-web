// Which of the markers in the picture are there at a frame, where each stands, and the circle round
// it. A marker: {id, label, icon, colour, place: {x, y, z} or null, unit, from, to, radius}, `from`
// and `to` frames, null for the recording's own start and end.

const CIRCLE_POINTS = 48;

export const shownAt = (markers, frame) =>
  markers.filter(({ from, to }) => frame >= (from ?? frame) && frame <= (to ?? frame));

/** [x, y, z] of a marker, or null while its unit is not to be seen. `y` left out is the ground's. */
export function standsAt(viewer, { place, unit }) {
  if (unit !== null) return viewer.unitPlace(unit);
  return [place.x, place.y ?? viewer.surfaceHeight(place.x, place.z), place.z];
}

/** The circle's points, each on the ground below it. */
export function circleRound(viewer, [x, , z], radius) {
  return Array.from({ length: CIRCLE_POINTS }, (_, i) => {
    const angle = (2 * Math.PI * i) / CIRCLE_POINTS;
    const [px, pz] = [x + radius * Math.cos(angle), z + radius * Math.sin(angle)];
    return [px, viewer.surfaceHeight(px, pz), pz];
  });
}

/** Whether a point of the screen is on the minimap, which the markers stay off. */
export const onMinimap = (place, [x, y]) =>
  Boolean(place) &&
  x >= place.x &&
  x <= place.x + place.width &&
  y >= place.y &&
  y <= place.y + place.height;
