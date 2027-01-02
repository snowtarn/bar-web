// The message `camera`: looks at a place on the map.

import { cameraPose, moveCamera } from "../ui/move-camera.mjs";

const DISTANCE = { least: 50, most: 30_000 };

export const within = (value, { least, most }) => Math.min(most, Math.max(least, value));

const withoutNulls = (fields) =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));

export function lookAt(viewer, { x, z, distance, yaw, pitch }) {
  const { width, height } = viewer.mapSize();
  const pose = { ...cameraPose(viewer), ...withoutNulls({ distance, yaw, pitch }) };
  moveCamera(viewer, {
    ...pose,
    x: within(x, { least: 0, most: width }),
    z: within(z, { least: 0, most: height }),
    distance: within(pose.distance, DISTANCE),
  });
}
