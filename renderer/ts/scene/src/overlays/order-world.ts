// Where order lines are drawn from and to, by the frame's state and
// BAR's rules for a spectator: with a team's view only that ally team's units
// show their orders (a spectator watching one team selects only its units),
// and a target unit only while that team sees it or has it on radar (at its
// radar position), as the engine's CommandDrawer does for the owner's ally
// team; without a view every selected unit's orders and every live target.

import { type Mat4, mat4 } from "../math/mat4.ts";
import type { DefShapes } from "../units/unit-batches.ts";
import type { UnitMirror } from "../units/unit-mirror.ts";
import { Seen, type TeamView } from "../units/unit-visibility.ts";
import type { OrderWorld } from "./order-lines.ts";

/** A feature's place: x, y, z into out, false if it does not exist. */
export type FeaturePlace = (id: number, out: Float32Array) => boolean;

export class FrameOrderWorld implements OrderWorld {
  /** Between the two latest simulation frames (0..1). */
  alpha = 0;
  /** Screen pixels per world unit at distance 1, and the eye. */
  pixelsPerUnit = 1;
  readonly eye = new Float32Array(3);
  /** The frame's, column-major. */
  viewProjection: Mat4 = mat4();
  /** Half footprints by unit definition: x, z (2 floats each). */
  footprints = new Float32Array(2);
  private readonly mirror: UnitMirror;
  private readonly view: TeamView;
  private readonly shapes: DefShapes;
  private readonly feature: FeaturePlace;
  private readonly place = new Float32Array(7);
  private readonly error = new Float32Array(3);

  constructor(mirror: UnitMirror, view: TeamView, shapes: DefShapes, feature: FeaturePlace) {
    this.mirror = mirror;
    this.view = view;
    this.shapes = shapes;
    this.feature = feature;
  }

  ownerAt(id: number, out: Float32Array): boolean {
    if (!this.mirror.alive(id)) return false;
    const team = this.mirror.team[id] as number;
    if (!this.view.owns(team)) return false;
    this.middle(id, out);
    return true;
  }

  unitAt(id: number, out: Float32Array): boolean {
    if (!this.mirror.alive(id)) return false;
    const seen = this.view.modeOf(id, this.mirror.team[id] as number);
    if (seen === Seen.Hidden || seen === Seen.Ghost) return false;
    this.middle(id, out);
    if (seen === Seen.Radar && this.view.radarError(id, this.error, 0))
      for (let k = 0; k < 3; k++) out[k] = (out[k] as number) + (this.error[k] as number);
    return true;
  }

  featureAt(id: number, out: Float32Array): boolean {
    return this.feature(id, out);
  }

  footprint(def: number, out: Float32Array): void {
    out[0] = this.footprints[def * 2] ?? 8;
    out[1] = this.footprints[def * 2 + 1] ?? 8;
  }

  markRadius(p: Float32Array, pixels: number): void {
    const dx = (p[0] as number) - (this.eye[0] as number);
    const dy = (p[1] as number) - (this.eye[1] as number);
    const dz = (p[2] as number) - (this.eye[2] as number);
    p[3] = (pixels * Math.sqrt(dx * dx + dy * dy + dz * dz)) / this.pixelsPerUnit;
  }

  // Along the camera's right and down (the directions of the matrix's first two rows), which
  // leaves the point's depth (its fourth row) as it is.
  readonly moveOnScreen = (p: Float32Array): void => {
    const m = this.viewProjection;
    const depth =
      m[3] * (p[0] as number) + m[7] * (p[1] as number) + m[11] * (p[2] as number) + m[15];
    const units = ((p[3] as number) * depth) / this.pixelsPerUnit;
    const right = units / Math.sqrt(m[0] * m[0] + m[4] * m[4] + m[8] * m[8]);
    const up = -units / Math.sqrt(m[1] * m[1] + m[5] * m[5] + m[9] * m[9]);
    p[0] = (p[0] as number) + right * m[0] + up * m[1];
    p[1] = (p[1] as number) + right * m[4] + up * m[5];
    p[2] = (p[2] as number) + right * m[8] + up * m[9];
  };

  // The unit's middle at the drawn time.
  private middle(id: number, out: Float32Array): void {
    this.mirror.interpolate(id, this.alpha, this.place, 0);
    const def = this.mirror.def[id] as number;
    out[0] = this.place[0] as number;
    out[1] = (this.place[1] as number) + ((this.shapes.centreY[def] as number) || 0);
    out[2] = this.place[2] as number;
  }
}
