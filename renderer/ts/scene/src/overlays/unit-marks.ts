// The small pictures over units that say what their player has them do, as BAR's own widgets show
// them (gui_unit_idlebuilder_icons, gui_unit_wait_icons, gui_unit_repeat_icon,
// gui_unit_firestate_icons, gui_selfd_icons, gui_rank_icons_gl4): an idle builder, a waiting unit, one that repeats
// its orders or holds its fire, one that destroys itself, with the seconds left, and the rank of an experienced one. The page
// reports them (Viewer.setUnitMarks). BAR draws each in a pass of its own, over one another; here
// a unit's are a row above its bars, drawn as icons are, from the icon atlas (icon.wgsl).
import { clipW, type Mat4 } from "../math/mat4.ts";
import { put } from "../math/put.ts";
import type { UnitDefInfo } from "../reader/records.ts";
import { BAR_ABOVE, type DefShapes, ICON_FLOATS } from "../units/unit-batches.ts";
import type { UnitMirror } from "../units/unit-mirror.ts";
import { Discs } from "./discs.ts";

/** Each mark's picture in the game, and the share of it that its margins leave. */
export const MARKS = {
  idle: { picture: "luaui/images/idleicon/idlecon_020.png", share: 0.7 },
  waiting: { picture: "anims/icexuick_200/cursorwait_1.png", share: 0.8 },
  repeat: { picture: "luaui/images/repeat.png", share: 1 },
  holdFire: { picture: "luaui/images/holdfire.png", share: 0.9 },
  returnFire: { picture: "luaui/images/returnfire.png", share: 0.9 },
  selfDestruct: { picture: "icons/skull.png", share: 0.9 },
  rank: { picture: "luaui/images/ranks/rank", share: 0.6 }, // and its number
} as const;

export interface UnitMark {
  id: number;
  mark: keyof typeof MARKS;
  /** A digit beside the picture: the seconds until the unit destroys itself. */
  count?: number;
  /** With the mark "rank": which, 1 to 16. */
  rank?: number;
}

/** The game's picture of a mark. */
export const pictureOf = ({ mark, rank }: UnitMark): string =>
  mark === "rank" ? `${MARKS.rank.picture}${rank}.png` : MARKS[mark].picture;

/** The name in the icon atlas of a digit's picture (digit-image.ts). */
export const digitPicture = (digit: number): string => `digit ${digit}`;

/** What the marks' places are read from. */
export interface MarkUnits {
  readonly mirror: UnitMirror;
  readonly shapes: DefShapes;
  /** Whether unit `id` is in sight and drawn as its model. */
  shown(id: number): boolean;
  /** The atlas's cell of a picture, -1 while it is not loaded. */
  cellOf(picture: string): number;
}

// A mark as it is drawn: the names are made once, not in every frame.
interface Drawn {
  picture: string;
  share: number;
  digit: string | null; // the count's picture
}

export interface MarkView {
  viewProjection: Mat4;
  pixelsPerUnit: number; // the pixels of an elmo at distance 1
  pixelRatio: number;
}

// How wide a mark is, in elmos, for a unit of no size, and how it grows with the unit's footprint:
// about BAR's sizes, which differ from mark to mark. On screen it is at most MOST CSS pixels, and
// not drawn below LEAST, as from afar the marks would hide the units.
const SIZE = { base: 9, perElmo: 0.11 };
const LEAST = 11;
const MOST = 26;
const GAP = 5; // CSS pixels between a unit's first bar and its marks
const ALPHA = 0.85; // BAR's
const UNTINTED = 2; // an icon's last float: not in its team's colour
// The count, at the picture's lower right: its middle and its size, in the mark's.
const COUNT = { right: 0.45, up: -0.2, size: 0.8 };
const FLOATS_AT = 8; // what UnitMirror.interpolate writes

export class UnitMarks extends Discs {
  private readonly marks = new Map<number, Drawn[]>();
  private readonly ids: number[] = []; // the units that have some
  private sizes: number[] = []; // by definition, elmos
  private readonly at = new Float32Array(FLOATS_AT);
  // The camera's right and up as world vectors as long as a pixel is at the unit.
  private readonly right = new Float32Array(3);
  private readonly up = new Float32Array(3);

  constructor() {
    super(ICON_FLOATS);
  }

  setDefs(defs: readonly (UnitDefInfo | undefined)[]): void {
    this.sizes = defs.map((def) =>
      def ? SIZE.base + SIZE.perElmo * Math.hypot(def.footprintX, def.footprintZ) : SIZE.base,
    );
  }

  /** The marks there are now: every other unit has none. */
  set(marks: readonly UnitMark[]): void {
    this.restart();
    for (const mark of marks) this.add(mark.id, drawnOf(mark));
    this.reserve(marks.length * 2); // a picture and its count
  }

  private add(id: number, mark: Drawn): void {
    const own = this.marks.get(id);
    if (own) own.push(mark);
    else {
      this.marks.set(id, [mark]);
      this.ids.push(id);
    }
  }

  /** The marks of the units shown, at the time `alpha` between the mirror's two frames. */
  build(units: MarkUnits, view: MarkView, alpha: number): void {
    this.count = 0;
    for (const id of this.ids) {
      if (!units.shown(id)) continue;
      units.mirror.interpolate(id, alpha, this.at, 0);
      this.writeRow(this.marks.get(id) as Drawn[], units, view, units.mirror.def[id] as number);
    }
  }

  // A unit's marks side by side, their middle above the unit's.
  private writeRow(marks: readonly Drawn[], units: MarkUnits, view: MarkView, def: number): void {
    const { shapes } = units;
    const top = (shapes.centreY[def] as number) + (shapes.radius[def] as number) * BAR_ABOVE;
    this.at[1] = (this.at[1] as number) + top;
    const pixel = this.face(view);
    const wanted = (this.sizes[def] ?? SIZE.base) / pixel;
    if (wanted < LEAST * view.pixelRatio) return;
    const size = Math.min(wanted, MOST * view.pixelRatio);
    const up = GAP * view.pixelRatio + size / 2;
    let x = (-size * (marks.length - 1)) / 2;
    for (const { picture, share, digit } of marks) {
      this.write(units.cellOf(picture), x, up, size / share);
      if (digit !== null)
        this.write(
          units.cellOf(digit),
          x + size * COUNT.right,
          up + size * COUNT.up,
          size * COUNT.size,
        );
      x += size;
    }
  }

  // Turns `right` and `up` to the camera; returns the elmos a pixel is wide at the unit.
  private face({ viewProjection: m, pixelsPerUnit }: MarkView): number {
    const { at } = this;
    const w = clipW(m, at[0] as number, at[1] as number, at[2] as number);
    const pixel = Math.max(w, 1e-3) / pixelsPerUnit;
    rowOf(m, 0, pixel, this.right);
    rowOf(m, 1, pixel, this.up);
    return pixel;
  }

  // One picture, `size` pixels across, its middle (x, y) pixels right of and above the place.
  private write(cell: number, x: number, y: number, size: number): void {
    if (cell < 0) return;
    const { at, right, up, data } = this;
    const n = this.count++ * ICON_FLOATS;
    for (let k = 0; k < 3; k++)
      data[n + k] = (at[k] as number) + x * (right[k] as number) + y * (up[k] as number);
    data[n + 3] = 0;
    put(data, n + 4, size / 2, ALPHA, cell, UNTINTED);
  }

  /** After a jump in time nothing is known until the next report. */
  restart(): void {
    this.marks.clear();
    this.ids.length = 0;
  }
}

const drawnOf = (mark: UnitMark): Drawn => ({
  picture: pictureOf(mark),
  share: MARKS[mark.mark].share,
  digit: mark.count === undefined ? null : digitPicture(mark.count),
});

// Row `r` of the view projection as a direction in the world, `length` long.
function rowOf(m: Mat4, r: number, length: number, out: Float32Array): void {
  const x = m[r] as number;
  const y = m[4 + r] as number;
  const z = m[8 + r] as number;
  const scale = length / Math.sqrt(x * x + y * y + z * z);
  out[0] = x * scale;
  out[1] = y * scale;
  out[2] = z * scale;
}
