// The commands a unit's queue holds (details answer) as the kinds
// of order drawn, and BAR's colours for them. Ids are the engine's
// (rts/Sim/Units/CommandAI/Command.h) and BAR's own (modules/customcommands.lua);
// colours are what BAR loads into the engine's command colours
// (luaui/Widgets/gui_commands_fx.lua, setCmdLineColors, alpha 0.5) and its
// gadgets' custom draw data (unit_target_on_the_move.lua, unit_areaattack.lua).

export const Cmd = {
  Stop: 0,
  Wait: 5,
  Move: 10,
  Patrol: 15,
  Fight: 16,
  Attack: 20,
  AreaAttack: 21,
  Guard: 25,
  Repair: 40,
  LoadUnits: 75,
  LoadOnto: 76,
  UnloadUnits: 80,
  UnloadUnit: 81,
  Reclaim: 90,
  ManualFire: 105,
  Restore: 110,
  Resurrect: 125,
  Capture: 130,
  SetTarget: 34923, // BAR: UNIT_SET_TARGET
  SetTargetNoGround: 34922,
  SetTargetRectangle: 34925,
  AreaAttackGround: 39954, // BAR: AREA_ATTACK_GROUND
} as const;

/** What an order is drawn as: its colour, by kind. */
export const OrderKind = {
  None: 0, // not drawn (stop, wait, states)
  Move: 1,
  Patrol: 2,
  Fight: 3,
  Attack: 4,
  Guard: 5,
  Repair: 6,
  Reclaim: 7,
  Resurrect: 8,
  Capture: 9,
  Restore: 10,
  Load: 11,
  Unload: 12,
  Build: 13,
  SetTarget: 14,
  ManualFire: 15, // drawn as an attack, with a picture of its own
} as const;
export type OrderKind = (typeof OrderKind)[keyof typeof OrderKind];

const KIND_BY_ID = new Map<number, OrderKind>([
  [Cmd.Move, OrderKind.Move],
  [Cmd.Patrol, OrderKind.Patrol],
  [Cmd.Fight, OrderKind.Fight],
  [Cmd.Attack, OrderKind.Attack],
  [Cmd.AreaAttack, OrderKind.Attack],
  [Cmd.ManualFire, OrderKind.ManualFire],
  [Cmd.AreaAttackGround, OrderKind.Attack],
  [Cmd.Guard, OrderKind.Guard],
  [Cmd.Repair, OrderKind.Repair],
  [Cmd.Reclaim, OrderKind.Reclaim],
  [Cmd.Resurrect, OrderKind.Resurrect],
  [Cmd.Capture, OrderKind.Capture],
  [Cmd.Restore, OrderKind.Restore],
  [Cmd.LoadUnits, OrderKind.Load],
  [Cmd.LoadOnto, OrderKind.Load],
  [Cmd.UnloadUnits, OrderKind.Unload],
  [Cmd.UnloadUnit, OrderKind.Unload],
  [Cmd.SetTarget, OrderKind.SetTarget],
  [Cmd.SetTargetNoGround, OrderKind.SetTarget],
  [Cmd.SetTargetRectangle, OrderKind.SetTarget],
]);

/** The kind of order command `id` is drawn as (a negative id builds). */
export function kindOf(id: number): OrderKind {
  if (id < 0) return OrderKind.Build;
  return KIND_BY_ID.get(id) ?? OrderKind.None;
}

// BAR's colour of each kind (r, g, b, a), by OrderKind.
const COLOUR_ROWS: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 0, 0], // none
  [0.5, 1.0, 0.5, 0.5], // move
  [0.2, 0.5, 1.0, 0.5], // patrol
  [1.0, 0.2, 1.0, 0.5], // fight
  [1.0, 0.2, 0.2, 0.5], // attack
  [0.6, 1.0, 1.0, 0.5], // guard
  [1.0, 0.9, 0.2, 0.5], // repair
  [0.5, 1.0, 0.4, 0.5], // reclaim
  [0.9, 0.5, 1.0, 0.5], // resurrect
  [1.0, 1.0, 0.3, 0.5], // capture
  [0.0, 1.0, 0.0, 0.5], // restore
  [0.4, 0.9, 0.9, 0.5], // load
  [1.0, 0.8, 0.0, 0.5], // unload
  [0.0, 1.0, 0.0, 0.5], // build
  [1.0, 0.75, 0.0, 0.5], // set target (BAR draws it at 0.3)
  [1.0, 0.2, 0.2, 0.5], // manual fire
];

/** BAR's colour of each kind: r, g, b, a (4 floats per kind, by OrderKind). */
export const ORDER_COLOURS = Float32Array.from(COLOUR_ROWS.flat());
