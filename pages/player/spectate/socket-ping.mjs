// A room socket's round trip: "ping" every PING_MS, which the room's Durable Object answers
// with "pong" without waking (Ref: bar-infra rooms.mjs, setWebSocketAutoResponse). One ping is
// out at a time, so each pong closes the last one.

export const PING = "ping";
export const PONG = "pong";
const PING_MS = 30_000;
const OPEN = 1; // WebSocket.OPEN

export function socketPings(
  socket,
  samples,
  { every = setInterval, stopEvery = clearInterval, now = () => performance.now() } = {},
) {
  let sentAt = null;
  const ping = () => {
    if (sentAt !== null || socket.readyState !== OPEN) return;
    sentAt = now();
    socket.send(PING);
  };
  const timer = every(ping, PING_MS);
  timer?.unref?.(); // in Node (tests), no timer keeps the process up
  return {
    // Whether a message was the pong (then it is no room message).
    pong(data) {
      if (data !== PONG) return false;
      if (sentAt !== null) samples.add(now() - sentAt);
      sentAt = null;
      return true;
    },
    stop: () => stopEvery(timer),
  };
}
