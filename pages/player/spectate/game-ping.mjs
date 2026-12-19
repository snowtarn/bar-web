// An online game's ping as the engine measures it: this client's row of the engine's player
// table (the row named as the start script's MyPlayerName), read once a second while it is
// connected, sent once a minute as a `ping` event for the game link.

import { DEFAULT_RELAY } from "../../shared/online-use.mjs";
import { PingSamples, trackPings } from "../../usage/ping-summary.mjs";
import { playerNameOf } from "./sync-warning.mjs";

const SAMPLE_MS = 1000;

// The engine's ping of `self` among `players` (the engine's player records), or null.
export function pingOf(players, self) {
  const me = players?.find((p) => p.name === self);
  return me?.active ? me.ping : null;
}

// How the game's datagrams travel, by the handover's socket: a room's socket (rooms.mjs), the
// hosted relay or a relay of one's own.
export function viaOfSocket(socket) {
  const url = new URL(socket);
  if (url.pathname.startsWith("/rooms/")) return "room";
  return url.host === new URL(DEFAULT_RELAY).host ? "relay" : "own_relay";
}

// The game page's watch for a handed-over game ({socket, script}); returns its stop.
export function watchHandoverPing(handover, players) {
  if (!handover?.socket) return () => {};
  const self = playerNameOf(handover.script ?? "");
  return watchGamePing({ players, self, via: viaOfSocket(handover.socket) });
}

// Samples `players()` for `self` until the returned stop is called.
export function watchGamePing(
  { players, self, via },
  { every = setInterval, stopEvery = clearInterval, trackEvent } = {},
) {
  if (!self) return () => {};
  const samples = new PingSamples();
  const timer = every(() => samples.add(pingOf(players(), self)), SAMPLE_MS);
  const stopTracking = trackPings("game", via, samples, trackEvent);
  return () => {
    stopEvery(timer);
    stopTracking();
  };
}
