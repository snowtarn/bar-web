// The cursor picture of each queued order, drawn at its place as BAR does (the engine's
// CCursorIcons): the same size at every distance, translucent, an arrow's tip or a mark's
// middle on the place, one for units given the same order. The pictures are the game's own
// (its cursor set at anims/), still, in the icon atlas, and drawn as unit icons are.
//
// BAR ends up with a scale of 0.9 (cmdcolors_icexuick.txt) and an alpha of 0.5
// (gui_commands_fx.lua), over the 36 pixel set it takes at 1920 x 1080 (gui_cursor.lua).
// The files read are of the set whose pictures fill a cell of the atlas.
import { ICON_FLOATS, UNTINTED } from "../units/unit-batches.ts";
import { OrderKind } from "./command-kinds.ts";

export const PICTURE_PIXELS = 36 * 0.9; // CSS pixels across
const ALPHA = 0.5;
const MAX_ORDER_PICTURES = 512;
const FOLDER = "anims/icexuick_133";

interface Picture {
  file: string;
  /** The place is at the picture's top left corner (an arrow), not in its middle. */
  corner: boolean;
}

const arrow = (name: string): Picture => ({ file: `cursor${name}_0.png`, corner: true });
const mark = (name: string, frame = 0): Picture => ({
  file: `cursor${name}_${frame}.png`,
  corner: false,
});

// Builds have none: their building is drawn.
const PICTURES = new Map<number, Picture>([
  [OrderKind.Move, arrow("move")],
  [OrderKind.Patrol, arrow("patrol")],
  [OrderKind.Fight, arrow("fight")],
  [OrderKind.Attack, mark("attack")],
  [OrderKind.ManualFire, mark("dgun")],
  [OrderKind.Guard, mark("defend")],
  [OrderKind.Repair, arrow("repair")],
  [OrderKind.Reclaim, mark("reclamate")],
  [OrderKind.Resurrect, mark("revive")],
  [OrderKind.Capture, mark("capture")],
  [OrderKind.Restore, mark("restore")],
  [OrderKind.Load, mark("pickup", 1)],
  [OrderKind.Unload, mark("unload", 1)],
  [OrderKind.SetTarget, mark("settarget")],
]);

const KINDS = Math.max(...Object.values(OrderKind)) + 1;

/** Moves p (x, y, z) down and to the right on the screen, p[3] pixels each. */
export type ScreenMove = (p: Float32Array) => void;

export class OrderPictures {
  /** Instances as the unit icons' (ICON_FLOATS each). */
  readonly data = new Float32Array(MAX_ORDER_PICTURES * ICON_FLOATS);
  count = 0;
  private readonly cells = new Int32Array(KINDS).fill(-1);
  private readonly met = new Uint8Array(KINDS); // kinds drawn without a picture so far
  private readonly wanted: number[] = []; // kinds met whose image is to be loaded
  private half = PICTURE_PIXELS / 2; // pixels

  /** The image of `kind`, in the game's files. */
  static path(kind: number): string {
    return `${FOLDER}/${PICTURES.get(kind)?.file}`;
  }

  /** The next kind whose image is to be loaded, once each; undefined if there is none. */
  takeWanted(): number | undefined {
    return this.wanted.pop();
  }

  /** The image of `kind` is in `cell` of the icon atlas. */
  setCell(kind: number, cell: number): void {
    this.cells[kind] = cell;
  }

  /** Starts a frame's pictures. */
  clear(pixelRatio: number): void {
    this.count = 0;
    this.half = (PICTURE_PIXELS / 2) * pixelRatio;
  }

  /**
   * Puts the picture of `kind` at place p; false if there is none (yet). It writes p[3] and may
   * move p. Numbers go through p, as in order-lines.ts, so that nothing is allocated.
   */
  add(kind: number, p: Float32Array, move: ScreenMove): boolean {
    const cell = this.cells[kind] as number;
    const picture = PICTURES.get(kind);
    if (!picture) return false;
    if (cell < 0) {
      this.want(kind);
      return false;
    }
    p[3] = this.half;
    if (picture.corner) move(p);
    if (this.count < MAX_ORDER_PICTURES && !this.has(cell, p)) this.write(cell, p);
    return true;
  }

  private want(kind: number): void {
    if (this.met[kind] === 1) return;
    this.met[kind] = 1;
    this.wanted.push(kind);
  }

  private write(cell: number, p: Float32Array): void {
    const at = this.count++ * ICON_FLOATS;
    const d = this.data;
    for (let k = 0; k < 3; k++) d[at + k] = p[k] as number;
    d[at + 3] = 0;
    d[at + 4] = p[3] as number;
    d[at + 5] = ALPHA;
    d[at + 6] = cell;
    d[at + 7] = UNTINTED;
  }

  // Whether `cell` is drawn at p already: the same picture twice would lose its translucence.
  private has(cell: number, p: Float32Array): boolean {
    const d = this.data;
    for (let at = 0; at < this.count * ICON_FLOATS; at += ICON_FLOATS)
      if (d[at] === p[0] && d[at + 2] === p[2] && d[at + 1] === p[1] && d[at + 6] === cell)
        return true;
    return false;
  }
}
