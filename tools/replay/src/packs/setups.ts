// The skirmishes that are traced for a game version's packs (opened.ts). What one opens depends
// on its map, its sides and its AIs, so they differ in all three, and the packs take what any of
// them opens. Each is played by AIs on every side.
import { FIXED_SETUP } from "../../../../pages/player/skirmish/setup.mjs";

export interface Player {
  ai: string;
  faction: string;
  allyTeam?: number;
}

export interface TraceSetup {
  name: string;
  map: { name: string; fileName: string };
  faction: string;
  playerAi: { ai: string };
  ais: Player[];
}

// It ships textures for the game's rocks of the map's own kind, whose models only such maps open.
const GLITTERS = { name: "All That Glitters v2.2.3", fileName: "all_that_glitters_v2.2.3" };
const COAST = { name: "Coast To Coast BAR v1.0", fileName: "coast_to_coast_bar_v1.0" };

const against = (ai: string, faction: string, allyTeam = 1): Player => ({ ai, faction, allyTeam });

export const TRACE_SETUPS: TraceSetup[] = [
  {
    name: "land",
    map: FIXED_SETUP.map,
    faction: "Armada",
    playerAi: { ai: "SimpleAI" },
    ais: [against("SimpleAI", "Cortex")],
  },
  {
    name: "barb",
    map: GLITTERS,
    faction: "Cortex",
    playerAi: { ai: "BARb" },
    ais: [against("BARb", "Armada")],
  },
  {
    name: "sea",
    map: COAST,
    faction: "Armada",
    playerAi: { ai: "SimpleAI" },
    ais: [against("SimpleAI", "Cortex"), against("SimpleAI", "Armada")],
  },
  {
    name: "legion",
    map: FIXED_SETUP.map,
    faction: "Legion",
    playerAi: { ai: "SimpleAI" },
    ais: [against("BARb", "Legion"), against("SimpleAI", "Cortex")],
  },
];

export const hasLegion = ({ faction, ais }: TraceSetup): boolean =>
  [faction, ...ais.map((ai) => ai.faction)].includes("Legion");
