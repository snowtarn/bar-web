// A room socket's round trip: "ping" when it opens, twice more soon after, then every PING_MS.
// The room's Durable Object answers "pong" without waking (Ref: bar-infra rooms.mjs,
// setWebSocketAutoResponse). One ping is out at a time, so each pong closes the last one.

export const PING = "ping";
export const PONG = "pong";
const PING_MS = 30_000;
const EARLY_MS = 2000;
const EARLY = 3; // what a ping meter needs
const OPEN = 1; // WebSocket.OPEN

const timers = {
  every: (fn, ms) => setInterval(fn, ms),
  stopEvery: (timer) => clearInterval(timer),
  later: (fn, ms) => setTimeout(fn, ms),
  now: () => performance.now(),
};

// `onTrip(ms)`: each round trip.
export function socketPings(socket, onTrip, env = {}) {
  const { every, stopEvery, later, now } = { ...timers, ...env };
  let sentAt = null;
  let trips = 0;
  const ping = () => {
    if (sentAt !== null || socket.readyState !== OPEN) return;
    sentAt = now();
    socket.send(PING);
  };
  socket.addEventListener?.("open", ping);
  const timer = every(ping, PING_MS);
  timer?.unref?.(); // in Node (tests), no timer keeps the process up
  const took = (ms) => {
    trips++;
    if (trips < EARLY) later(ping, EARLY_MS);
    onTrip(ms);
  };
  return {
    // Whether a message was the pong (then it is no room message).
    pong(data) {
      if (data !== PONG) return false;
      const ms = sentAt === null ? null : now() - sentAt;
      sentAt = null;
      if (ms !== null) took(ms);
      return true;
    },
    stop: () => stopEvery(timer),
  };
}
