// A camera that shows the whole map goes on showing all of it when the screen's shape changes (a
// phone turned, a window resized), until somebody moves it.
import type { OrbitCamera } from "./orbit-camera.ts";

// Without the target's height, which follows the ground (settle).
const poseOf = ({ target, yaw, pitch, distance }: OrbitCamera) => [
  target[0],
  target[2],
  yaw,
  pitch,
  distance,
];

export class WholeMap {
  private pose: (number | undefined)[] = [];

  /** Points `camera` at all of a map `width` by `height` elmos, on a screen of `aspect`. */
  fit(camera: OrbitCamera, map: { width: number; height: number }, aspect: number): void {
    camera.fit(0, 0, map.width, map.height, 0, aspect);
    this.pose = poseOf(camera);
  }

  /** Whether `camera` is where fit() put it. */
  shownBy(camera: OrbitCamera): boolean {
    return poseOf(camera).every((value, i) => value === this.pose[i]);
  }
}
