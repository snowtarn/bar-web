// A followed player's camera: the replay's camera samples (cameras.json) as a pose at any frame.

// The last sample at or before `frame`, easing towards the next one over the second before it.
export function cameraAt(samples, frame) {
  if (!samples?.length) return null;
  let lo = 0;
  let hi = samples.length - 1;
  if (frame < samples[0][0]) return pose(samples[0]);
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid][0] <= frame) lo = mid;
    else hi = mid - 1;
  }
  const a = samples[lo];
  const b = samples[lo + 1];
  if (!b) return pose(a);
  const span = Math.max(1, Math.min(30, b[0] - a[0])); // it moved within b's second
  const k = Math.min(1, Math.max(0, (frame - (b[0] - span)) / span));
  const [pa, pb] = [pose(a), pose(b)];
  return {
    x: pa.x + (pb.x - pa.x) * k,
    z: pa.z + (pb.z - pa.z) * k,
    distance: pa.distance + (pb.distance - pa.distance) * k,
    yaw: pa.yaw,
    pitch: pa.pitch,
  };
}

function pose([, x, z, distance, yaw, pitch]) {
  return { x, z, distance, yaw: yaw / 100, pitch: pitch / 100 };
}
