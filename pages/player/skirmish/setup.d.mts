// Types of setup.mjs, for TypeScript code that reuses it (tools/replay/src/packs).
type Setup = Record<string, unknown>;
export const FIXED_SETUP: Setup & {
  game: string;
  map: { name: string; fileName: string };
  faction: string;
};
export function startScriptOf(setup: Setup): string;
