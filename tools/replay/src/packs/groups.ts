// A game version's files in the groups of its packs (pages/player/data/bundles.mjs), by what the
// engine opened in runs of that version (opened.ts). The order inside a group puts alike files
// side by side, a unit's model beside its wreck's, which is what makes a pack compress well.
import { basename, extname } from "node:path";
import type { PackGroup } from "../../../../pages/player/data/bundles.mjs";
import { fetchPlan } from "../../../../pages/player/replay/prefetch.mjs";

export interface GameFile {
  name: string;
  md5: string;
  size: number;
}

export interface Opened {
  skirmish: ReadonlySet<string>; // md5s, by a game of Armada and Cortex
  legion: ReadonlySet<string>; // by one with Legion
}

// The page itself reads or replaces these before the engine starts.
const PAGE_FILES = ["modinfo.lua", "luaui.lua"];

// A unit's script is opened when the first of its kind is built, in the middle of the game, where
// nothing may wait. Its .bos is only the source of the .cob beside it.
const isUnitScript = (name: string) => name.startsWith("scripts/") && extname(name) !== ".bos";

const isAhead = (name: string) => PAGE_FILES.includes(name) || isUnitScript(name);

const orderKey = (name: string) =>
  [extname(name), basename(name).replace(/_dead(?=\.)/, ""), name].join("\0");

function inOrder(files: GameFile[]): string[] {
  const keyed = files.map(({ name, md5 }) => ({ key: orderKey(name.toLowerCase()), md5 }));
  keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return [...new Set(keyed.map((f) => f.md5))];
}

export function packGroups(files: GameFile[], opened: Opened): Record<PackGroup, string[]> {
  const { ahead, background } = fetchPlan(files);
  const inGame = ({ md5 }: GameFile) => opened.skirmish.has(md5);
  const inLegion = (f: GameFile) => !inGame(f) && opened.legion.has(f.md5);
  // the same content may have a name of either kind
  const code = new Set(
    ahead
      .filter((f) => inGame(f) || inLegion(f) || isAhead(f.name.toLowerCase()))
      .map((f) => f.md5),
  );
  return {
    code: inOrder(ahead.filter((f) => code.has(f.md5))),
    models: inOrder(background.filter(inGame)),
    legion: inOrder(background.filter(inLegion)),
    rest: inOrder(ahead.filter((f) => !code.has(f.md5))),
    others: inOrder(background.filter((f) => !inGame(f) && !inLegion(f))),
  };
}
