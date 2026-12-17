// The decoder's limit, told as a toast (ui/toasts.mjs): when this device's decoder
// cannot keep up, the player plays slower (renderer/ts/stream decode-pace.ts)
// and says so through the playback status's speed factor.

// The speed played at when it is below the speed asked for (the decoder's limit), else null.
export function decodeLimit({ speedFactor, wantedSpeed, paused }) {
  if (paused || !(speedFactor > 0) || speedFactor >= wantedSpeed - 0.01) return null;
  return Math.round(speedFactor * 100) / 100;
}

export function limitText(limit) {
  return `×${limit}: this device cannot decode faster`;
}

// Tells once each time the decoder's limit begins (checked every second); toast(spec): toasts.mjs.
export function watchDecodeLimit(viewer, toast) {
  let limited = false;
  return setInterval(() => {
    const limit = decodeLimit(viewer.playback);
    if (limit !== null && !limited) toast({ kind: "info", text: limitText(limit) });
    limited = limit !== null;
  }, 1000);
}
