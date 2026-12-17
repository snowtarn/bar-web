// One unit's orders, decoded from a details answer's command records
// (id, options, paramCount, the first five parameters) into typed arrays
// allocated once, by the engine's own rules for drawing a queue
// (rts/Rendering/CommandDrawer.cpp): what each command points at, a place, an
// area, a building's place, a unit or a feature.
import { COMMAND_RECORD_WORDS } from "../reader/layout.ts";
import { Cmd, kindOf, OrderKind } from "./command-kinds.ts";

/** What an order points at. */
export const Target = {
  Point: 1, // x, y, z
  Area: 2, // x, y, z and a radius
  Build: 3, // x, y, z, the definition built (ref) and its facing
  Unit: 4, // unit ref
  Feature: 5, // feature ref
} as const;

export const MAX_ORDERS = 112; // the details answer's MAX_DETAIL_COMMANDS

/** A command record's words: id at word 0, paramCount at 2, parameters from 3 (as floats in `floats`). */
export interface CommandWords {
  words: Uint32Array;
  floats: Float32Array;
}

export class OrderQueue {
  readonly kind = new Uint8Array(MAX_ORDERS);
  readonly target = new Uint8Array(MAX_ORDERS);
  readonly place = new Float32Array(MAX_ORDERS * 4); // x, y, z, radius
  readonly ref = new Uint32Array(MAX_ORDERS); // unit, feature or built definition
  readonly facing = new Uint8Array(MAX_ORDERS);
  count = 0;

  /**
   * Decodes `records` command records from word `first` of `source`;
   * `maxUnits` tells a feature's id (reclaim, resurrect) from a unit's.
   */
  decode(source: CommandWords, first: number, records: number, maxUnits: number): void {
    this.count = 0;
    const n = Math.min(records, MAX_ORDERS);
    for (let r = 0; r < n; r++) this.add(source, first + r * COMMAND_RECORD_WORDS, maxUnits);
  }

  private add({ words, floats }: CommandWords, at: number, maxUnits: number): void {
    const id = (words[at] as number) | 0;
    const params = Math.min(words[at + 2] as number, 5);
    const kind = kindOf(id);
    if (kind === OrderKind.None) return;
    const p = at + 3;
    const target = targetOf(id, kind, params, floats[p] as number, maxUnits);
    if (target === 0) return;
    const i = this.count++;
    this.kind[i] = kind;
    this.target[i] = target;
    this.place.fill(0, i * 4, i * 4 + 4);
    this.ref[i] = 0;
    this.facing[i] = 0;
    if (target === Target.Unit || target === Target.Feature) {
      const ref = Math.max(0, floats[p] as number);
      this.ref[i] = target === Target.Feature ? ref - maxUnits : ref;
      return;
    }
    for (let k = 0; k < 3; k++) this.place[i * 4 + k] = floats[p + k] as number;
    if (target === Target.Area) this.place[i * 4 + 3] = floats[p + 3] as number;
    if (target === Target.Build) {
      this.ref[i] = -id;
      this.facing[i] = params >= 4 ? (floats[p + 3] as number) & 3 : 0;
    }
  }
}

const TARGETED = new Set<number>([
  OrderKind.Repair,
  OrderKind.Reclaim,
  OrderKind.Resurrect,
  OrderKind.Capture,
  OrderKind.Load,
]);
const AREA_ATTACKS = new Set<number>([Cmd.AreaAttack, Cmd.AreaAttackGround]);

// What command `id` with `params` parameters points at (0: nothing drawn).
function targetOf(
  id: number,
  kind: OrderKind,
  params: number,
  first: number,
  maxUnits: number,
): number {
  if (kind === OrderKind.Build) return params >= 3 ? Target.Build : 0; // a factory's: no place
  if (id === Cmd.Guard || id === Cmd.LoadOnto) return params >= 1 ? Target.Unit : 0;
  if (id === Cmd.UnloadUnits) return params === 5 ? Target.Area : 0;
  if (id === Cmd.Restore) return params >= 4 ? Target.Area : 0;
  if (TARGETED.has(kind)) {
    if (params === 4) return Target.Area;
    if (params !== 1 && params !== 5) return 0;
    const feature =
      (kind === OrderKind.Reclaim || kind === OrderKind.Resurrect) && first >= maxUnits;
    return feature ? Target.Feature : Target.Unit;
  }
  if (AREA_ATTACKS.has(id) && params >= 4) return Target.Area;
  if (params >= 3) return Target.Point;
  return params >= 1 ? Target.Unit : 0;
}
