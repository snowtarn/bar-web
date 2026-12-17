// Which step of its start the engine is in, from its log lines.

// The engine checksums the whole game archive before its first load message (25 to 40 s
// with no other sign of life).
export function enginePhaseOf(line) {
  const message = /\[LoadScreen::SetLoadMessage\] text="([^"]*)"/.exec(line)?.[1];
  if (message !== undefined)
    return /^(Parsing Map|Loading SMF|Loading Map \()/.test(message) ? "engine-map" : "engine-game";
  if (/\[f=\d+\]/.test(line)) return "start"; // the game has a frame (before it, the log says f=-000001)
  if (line.includes("[PreGame::AddMapArchivesToVFS]")) return "engine-archive";
  return null;
}
