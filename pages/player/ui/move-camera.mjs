// The viewer's camera as a pose ({x, z, distance, yaw?, pitch?}), and put at one, looking at the
// ground there.

export function cameraPose(viewer) {
  const c = viewer.camera;
  return { x: c.target[0], z: c.target[2], distance: c.distance, yaw: c.yaw, pitch: c.pitch };
}

export function moveCamera(viewer, pose) {
  const c = viewer.camera;
  c.target[0] = pose.x;
  c.target[2] = pose.z;
  c.target[1] = viewer.groundHeight ? viewer.groundHeight(pose.x, pose.z) : c.target[1];
  c.distance = pose.distance;
  if (pose.yaw !== undefined) c.yaw = pose.yaw;
  if (pose.pitch !== undefined) c.pitch = Math.min(1.5, Math.max(0.15, pose.pitch));
  viewer.cameraMoved();
}
