// Where a point of the world is on the canvas.

// CSS pixels by the column-major view-projection `m` (depth 0..1), also outside the picture so a
// line across the edge is drawn by its ends; null behind the camera.
export function screenPointAnywhere(m, [x, y, z], width, height) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w <= 0) return null;
  const clipX = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
  const clipY = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  return [((clipX + 1) / 2) * width, ((1 - clipY) / 2) * height];
}

export function screenPoint(m, point, width, height) {
  const at = screenPointAnywhere(m, point, width, height);
  if (!at) return null;
  const [px, py] = at;
  if (px < 0 || px > width || py < 0 || py > height) return null;
  return at;
}

const W_MIN = 1e-3;

function clipOf(m, [x, y, z]) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[3] * x + m[7] * y + m[11] * z + m[15],
  ];
}

// Sutherland-Hodgman against the plane w = W_MIN.
function inFront(clip) {
  const kept = [];
  clip.forEach((a, i) => {
    const b = clip[(i + 1) % clip.length];
    const [aIn, bIn] = [a[2] >= W_MIN, b[2] >= W_MIN];
    if (aIn) kept.push(a);
    if (aIn === bIn) return;
    const t = (W_MIN - a[2]) / (b[2] - a[2]);
    kept.push(a.map((v, k) => v + t * (b[k] - v)));
  });
  return kept;
}

export function screenPolygon(m, points, width, height) {
  const kept = inFront(points.map((point) => clipOf(m, point)));
  if (kept.length < 3) return null;
  return kept.map(([x, y, w]) => [((x / w + 1) / 2) * width, ((1 - y / w) / 2) * height]);
}
