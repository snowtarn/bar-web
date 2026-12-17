// Buildings being placed, drawn as their model: BAR's build preview (the engine GUI's
// DrawMapStuff: the model through DrawIndividualDefAlpha, tinted and translucent). The page
// says which ghosts there are (a building, a place, a facing, whether the place is free); each
// frame this makes them instances of the model's rest pose in the units' layout
// (unit-batches.ts), grouped by definition, which the backends draw with their model pipeline's
// GHOST variant (the instance's last float says free 0, blocked 1 or queued 2). A ghost whose
// model is not loaded yet is left out.
//
// The selected units' queued buildings are ghosts too, as the engine draws them
// (CommandDrawer: AddBuildIcon for each build order of each selected unit, drawn by
// DrawBuildIcons at colour 0.9 and alpha 0.3, one icon where several units queue the same
// place): the page need not ask for them, the frame builder follows the order book.

import { INSTANCE_FLOATS, UNCUT } from "../units/unit-batches.ts";
import type { RestPoses } from "../units/unit-poses.ts";
import { type OrderQueue, Target } from "./order-queue.ts";

/** One building the page asks for. */
export interface Ghost {
  /** The unit definition. */
  def: number;
  x: number;
  y: number;
  z: number;
  /** The engine's facing: 0 south (+z), 1 east (+x), 2 north (-z), 3 west (-x). */
  facing: number;
  /** True where the building cannot be placed (the model is tinted red, else blue). */
  blocked: boolean;
  /** The team whose colour the model has. */
  team: number;
  /** True for a queued building (fainter, untinted); `blocked` is then ignored. */
  queued?: boolean;
}

/** The selected units and their queues, and the colour of their team. */
export interface QueuedBuilds {
  readonly size: number;
  idAt(i: number): number;
  queueOf(id: number): OrderQueue | null;
  teamOf(id: number): number;
}

const MAX_QUEUED = 256; // buildings drawn from queues

const NONE = -1;
const QUEUED = 2; // the instance's last float for a queued building
const QUARTER_TURN = Math.PI / 2;

export class Ghosts {
  /** Model instances by definition, in the units' layout. */
  models = new Float32Array(0);
  /** (definition, first instance, instance count) per drawn definition. */
  ranges = new Uint32Array(0);
  rangeCount = 0;
  modelCount = 0;
  /** Changes whenever the instances were rewritten. */
  builds = 0;
  private asked: readonly Ghost[] = [];
  private queues: QueuedBuilds | null = null;
  private readonly pool: Ghost[] = []; // queued ghosts, reused
  private readonly queued: Ghost[] = []; // the pool's ghosts in use
  private shown: readonly Ghost[] | null = null; // the asked list the instances are of
  private loaded = -1; // how many of the ghosts had their model then

  /** These are the ghosts from now on. */
  set(ghosts: readonly Ghost[]): void {
    this.asked = ghosts;
  }

  /** The selected units' queued buildings are ghosts from now on. */
  follow(queues: QueuedBuilds): void {
    this.queues = queues;
  }

  /** The definitions asked for. */
  get defs(): number[] {
    return [...new Set(this.asked.map((ghost) => ghost.def))];
  }

  /** How many queued buildings (each place once) the latest build found. */
  get queuedCount(): number {
    return this.queued.length;
  }

  /** The definition of queued building `i`. */
  queuedDef(i: number): number {
    return (this.queued[i] as Ghost).def;
  }

  /** Writes the instances of the ghosts whose model is loaded (only when something changed). */
  build(poses: RestPoses): void {
    const queuedChanged = this.gather();
    if (this.asked.length === 0 && this.queued.length === 0 && this.modelCount === 0) return; // nothing drawn, nothing allocated
    const loaded = this.loadedCount(poses);
    if (this.asked === this.shown && !queuedChanged && loaded === this.loaded) return;
    this.shown = this.asked;
    this.loaded = loaded;
    const drawn = [...this.asked, ...this.queued]
      .filter((ghost) => poses.restBaseOf(ghost.def) !== NONE)
      .sort((a, b) => a.def - b.def);
    if (this.models.length < drawn.length * INSTANCE_FLOATS)
      this.models = new Float32Array(drawn.length * INSTANCE_FLOATS * 2);
    this.rangeCount = 0;
    this.modelCount = drawn.length;
    this.ranges = new Uint32Array(drawn.length * 3);
    drawn.forEach((ghost, i) => {
      this.put(i, ghost, poses.restBaseOf(ghost.def));
      this.extend(ghost.def, i);
    });
    this.builds++;
  }

  private loadedCount(poses: RestPoses): number {
    let loaded = 0;
    for (const ghost of this.asked) if (poses.restBaseOf(ghost.def) !== NONE) loaded++;
    for (const ghost of this.queued) if (poses.restBaseOf(ghost.def) !== NONE) loaded++;
    return loaded;
  }

  // Finds the queued buildings of the followed units, each place once, into `queued`
  // (ghost objects are reused); true if they differ from the last time.
  private gather(): boolean {
    const queues = this.queues;
    const before = this.queued.length;
    let changed = false;
    this.queued.length = 0;
    for (let i = 0; queues && i < queues.size; i++) {
      const id = queues.idAt(i);
      const queue = queues.queueOf(id);
      if (!queue) continue;
      for (let k = 0; k < queue.count; k++)
        if (queue.target[k] === Target.Build)
          changed = this.take(queue, k, queues.teamOf(id)) || changed;
    }
    return changed || before !== this.queued.length;
  }

  // Adds order k's building unless the place is there already; true if the pooled ghost changed.
  private take(queue: OrderQueue, k: number, team: number): boolean {
    const at = this.queued.length;
    if (at >= MAX_QUEUED) return false;
    const [x, y, z] = [
      queue.place[k * 4],
      queue.place[k * 4 + 1],
      queue.place[k * 4 + 2],
    ] as number[];
    const def = queue.ref[k] as number;
    const facing = queue.facing[k] as number;
    for (let j = 0; j < at; j++) {
      const g = this.queued[j] as Ghost;
      if (g.def === def && g.x === x && g.z === z && g.facing === facing) return false;
    }
    if (!this.pool[at])
      this.pool[at] = { def, x, y, z, facing, team, blocked: false, queued: true };
    const g = this.pool[at] as Ghost;
    const same =
      g.def === def &&
      g.x === x &&
      g.y === y &&
      g.z === z &&
      g.facing === facing &&
      g.team === team;
    Object.assign(g, { def, x, y, z, facing, team });
    this.queued.push(g);
    return !same;
  }

  // Counts instance `i` in the range of its definition (the last one, or a new one).
  private extend(def: number, i: number): void {
    const last = (this.rangeCount - 1) * 3;
    if (this.rangeCount > 0 && this.ranges[last] === def) {
      this.ranges[last + 2]++;
      return;
    }
    this.ranges.set([def, i, 1], this.rangeCount++ * 3);
  }

  // x y z team, the orientation (a turn about the vertical), fade 1, UNCUT, the rest pose, blocked.
  private put(i: number, ghost: Ghost, base: number): void {
    const half = (ghost.facing % 4) * QUARTER_TURN * 0.5;
    this.models.set(
      [
        ghost.x,
        ghost.y,
        ghost.z,
        ghost.team,
        0,
        Math.sin(half),
        0,
        Math.cos(half),
        1,
        UNCUT,
        base,
        ghost.queued ? QUEUED : ghost.blocked ? 1 : 0,
      ],
      i * INSTANCE_FLOATS,
    );
  }
}
