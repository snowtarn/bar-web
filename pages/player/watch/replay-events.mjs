// A replay's events (docs/replay-events.md), asked of the site once playback has begun. A site
// that names no address for them is asked nothing, and a replay without them shows nothing.

import { until } from "../viewer/waits.mjs";

/** Whether the picture has moved on by itself since the last look. */
export function playbackWatch(transport) {
  let before = transport.frame();
  return () => {
    const frame = transport.frame();
    const moved = frame > before && !transport.paused();
    before = frame;
    return moved;
  };
}

/** The events file of replay `id`, or null for any answer but one. */
export async function readReplayEvents(path, id, fetchFn) {
  try {
    const response = await fetchFn(`${path}/${id}`);
    return response.status === 200 ? await response.json() : null;
  } catch {
    return null;
  }
}

/** Adds the Events panel to the interface when the site has the replay's events. */
export async function showReplayEvents(ctx, { path, id, fetchFn }) {
  if (!path || !id) return;
  await until(playbackWatch(ctx.transport));
  const file = await readReplayEvents(path, id, fetchFn);
  if (!file) return;
  // without this part the replay plays on as one that has no events
  const part = await import("../parts/events/panel.mjs").catch(() => null);
  part?.mountEvents(ctx.parts.player("events"), file);
}
