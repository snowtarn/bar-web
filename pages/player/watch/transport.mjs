// The playback bar's transport (player/ui/playback-bar.mjs) over the stream player
// and the renderer: time and seeking from the player, play, pause and
// speed through the renderer's playback channel.
// The side files the interface reads beside a recording, if it has them.

import { trackedSeek } from "../../usage/track.mjs";

export function playerTransport(player, viewer) {
  return {
    first: player.manifest.frames.first,
    last: player.lastFrame,
    perSecond: player.manifest.frames.perSecond,
    frame: () => player.frame,
    atEnd: () => player.frame >= player.lastFrame,
    paused: () => viewer.playback.paused,
    speed: () => viewer.playback.wantedSpeed || 1,
    playingAt: () => viewer.playback.speedFactor, // below speed(): the decoder's limit
    setPlayback: (speed, paused) => viewer.setPlayback({ speed, paused }),
    seek: (frame) => {
      const seconds = (f) => (f - player.manifest.frames.first) / player.manifest.frames.perSecond;
      const from = seconds(player.frame);
      return trackedSeek(() => player.seek(frame, performance.now()), { from, to: seconds(frame) });
    },
    seeking: () => player.isSeeking,
    rewinds: true, // a seek back is as quick as one ahead
    connection: player.connection, // the playback buffer's status
  };
}

// stats.json and cameras.json beside the recording's manifest (tools/replay/src/stats); null if absent.
export async function sideFile(rec, name, fetchFn = fetch) {
  try {
    const response = await fetchFn(new URL(name, rec));
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
