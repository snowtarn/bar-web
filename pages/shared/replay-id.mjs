// A replay's id, from a pasted link, a replay= parameter or the end of a page's path
// (docs/site.md, "Between the landing page and the player").

const REPLAY_ID = /(?:^|[^0-9a-f])([0-9a-f]{32})(?![0-9a-f])/i;

// The 32-digit id in a link such as https://bar-rts.com/replays/<id>, or the bare id.
export function replayId(link) {
  const found = REPLAY_ID.exec(link.trim());
  if (!found) throw new Error(`not a BAR replay link or id: ${link}`);
  return found[1].toLowerCase();
}

const ID = /^[0-9a-f]{32}$/;

// 32 lower-case hex digits, as the site writes it.
export const isReplayId = (value) => typeof value === "string" && ID.test(value);

// From /replays/watch/<id>, or null.
export function replayIdInPath(pathname) {
  const last = pathname.split("/").filter(Boolean).pop() ?? "";
  return isReplayId(last) ? last : null;
}
