// Types of luaui-mode.mjs, for TypeScript code that reuses it (tools/replay/src/packs).
type LuaUIFile = { path: string; text: string; url?: undefined } | { path: string; url: URL };
type Replacement = {
  entry: string;
  handler: { path: string; text: string };
  files: LuaUIFile[];
};
export function luaUIReplacement(
  mode: "stub" | "whitelist" | "barui",
  settings: Record<string, string>,
  uiOptions?: Record<string, unknown>,
): Replacement;
