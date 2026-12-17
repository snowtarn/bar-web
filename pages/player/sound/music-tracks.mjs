// BAR's music tracks by kind, from the game's file names music/original/<kind>/<track>.ogg.
// The event folders are left out: BAR plays them only in their seasons and modes.

const MUSIC_DIR = "music/original/";
export const KINDS = Object.freeze([
  "peace",
  "warlow",
  "warhigh",
  "interludes",
  "gameover",
  "victory",
  "defeat",
]);

function kindOf(name) {
  if (!name.toLowerCase().startsWith(MUSIC_DIR)) return null;
  const [folder, file, ...deeper] = name.slice(MUSIC_DIR.length).split("/");
  const kind = folder.toLowerCase();
  if (deeper.length > 0 || !KINDS.includes(kind) || !/\.ogg$/i.test(file ?? "")) return null;
  return kind;
}

export function musicTracks(names) {
  const tracks = Object.fromEntries(KINDS.map((kind) => [kind, []]));
  for (const name of names) {
    const kind = kindOf(name);
    if (kind) tracks[kind].push(name);
  }
  for (const list of Object.values(tracks)) list.sort();
  return tracks;
}
