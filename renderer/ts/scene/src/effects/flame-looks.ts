// The flames behind BAR's missiles, by the effect a weapon names (its definition's cegtag), as BAR's
// Missile Thruster gadget lists them (luarules/gadgets/gfx_missile_thruster_gl4.lua THRUSTER_CONFIGS).

type Rgb = readonly [number, number, number];

/** A flame's colour at the nozzle and at its tail, and the colour of the light around it. */
export interface FlameColours {
  flameRoot: Rgb;
  flameTail: Rgb;
  flameLight: Rgb;
}

export interface FlameLook extends FlameColours {
  /** Length and half width (elmos; 0: no flame). */
  flameLength: number;
  flameWidth: number;
  /** How far behind the missile's place the flame begins (elmos; negative: ahead, inside its model). */
  flameBack: number;
  /** The half size of the light around the flame (elmos; 0: none). */
  glowSize: number;
}

const colours = (flameRoot: Rgb, flameTail: Rgb, flameLight: Rgb): FlameColours => ({
  flameRoot,
  flameTail,
  flameLight,
});

export const ORANGE = colours([1, 0.7, 0.4], [1, 0.4, 0.1], [0.1, 0.06, 0.012]);
const RED = colours([1, 0.33, 0.17], [1, 0.22, 0.05], [0.1, 0.025, 0.005]);
const PINK = colours([1, 0.5, 0.85], [0.5, 0.1, 0.4], [0.1, 0.045, 0.09]);
const GREEN = colours([0.75, 1, 0.5], [0.15, 1, 0.03], [0.03, 0.15, 0.01]);
const BLUE = colours([0.6, 0.6, 1], [0.1, 0.1, 1], [0.03, 0.03, 0.15]);
const NUCLEAR = colours([1, 0.66, 0.2], [1, 0, 0], [0.15, 0.06, 0.03]);
const PURPLE = colours([0.75, 0.4, 1], [0.4, 0.1, 1], [0.09, 0.06, 0.125]);

const flame = (
  [flameLength, flameWidth, flameBack, glowSize]: [number, number, number, number],
  tint: FlameColours,
): FlameLook => ({ flameLength, flameWidth, flameBack, glowSize, ...tint });

export const NO_FLAME = flame([0, 0, 0, 0], ORANGE);

const SMALL = flame([20, 1.8, 3, 28], ORANGE);
const MEDIUM = flame([24, 3.3, -1, 50], ORANGE);

const FLAMES = {
  "": NO_FLAME,
  missiletrailsmall: SMALL,
  "missiletrailsmall-simple": SMALL,
  "missiletrailsmall-starburst": SMALL,
  "missiletrailsmall-red": flame([19, 2.5, 0, 28], RED),
  missiletrailtiny: flame(
    [13, 1.2, -5.5, 22],
    colours([1, 0.66, 0.25], [0.55, 0.3, 0.05], [0.1, 0.06, 0.01]),
  ),
  missiletrailmedium: MEDIUM,
  "missiletrailmedium-starburst": MEDIUM,
  "missiletrailmedium-red": flame([24, 3.3, 3, 50], RED),
  "missiletraillarge-red": flame(
    [28, 3.7, -2, 50],
    colours([1, 0.33, 0.11], [1, 0.12, 0.05], [0.13, 0.06, 0.01]),
  ),
  missiletrailviper: flame([32, 2.8, 4, 50], ORANGE),
  missiletrailfighter: flame([20, 1.65, -16, 22], PINK),
  missiletrailaa: flame([32, 2.3, -8, 32], PINK),
  "missiletrailaa-medium": flame([60, 3.7, 0, 48], PINK),
  "missiletrailaa-large": flame([100, 7.5, -35, 60], PINK),
  "missiletrail-juno": flame([50, 3.5, 3, 44], GREEN),
  "cruisemissiletrail-tacnuke": flame(
    [72, 5, 3, 44],
    colours([1, 0.3, 0.1], [1, 0.15, 0.03], [0.1, 0.05, 0.02]),
  ),
  "cruisemissiletrail-emp": flame([66, 4.5, 3, 44], BLUE),
  nuketrail: flame([105, 7, -8, 44], NUCLEAR),
} satisfies Record<string, FlameLook>;

export type FlameTag = keyof typeof FLAMES;

const PURPLE_END = "-purple";

/** The flame of the effect `tag`; undefined when the gadget has none for it. BAR's scavengers burn purple. */
export function flameLook(tag: string): FlameLook | undefined {
  if (tag.endsWith(PURPLE_END)) {
    const original = flameLook(tag.slice(0, -PURPLE_END.length));
    return original && { ...original, ...PURPLE };
  }
  return Object.hasOwn(FLAMES, tag) ? FLAMES[tag as FlameTag] : undefined;
}
