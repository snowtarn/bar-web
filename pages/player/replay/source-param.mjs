// Where a linked replay's content comes from:
//   source=dev (default)   the site's content store, then the other data sources (shared/data-sources.mjs)
//   source=folder          the player's BAR data folder, from the folder picker
//   source=opfs:<path>     an OPFS directory laid out like a BAR folder (tests without the picker)

const DEFAULT_CONTENT = "/content";

// `fallbacks`: stores asked in order for what `content` lacks.
export function sourceFromParams(params, content = DEFAULT_CONTENT, fallbacks = []) {
  const source = params.get("source") ?? "dev";
  if (source === "dev")
    return { kind: "http", base: content, ...(fallbacks.length > 0 ? { fallbacks } : {}) };
  if (source === "folder") return { kind: "folder" };
  if (source.startsWith("opfs:")) return { kind: "opfs", path: source.slice("opfs:".length) };
  throw new Error(`unknown source=${source}; use dev, folder or opfs:<path>`);
}
