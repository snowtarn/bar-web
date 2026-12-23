// Puts the viewer's camera at a pose ({x, z, distance, yaw?, pitch?}), looking at the ground there.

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
