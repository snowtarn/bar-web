// The replay's chat and players' cameras made small for the interface, by the same rules as
// tools/replay/src/stats/messages.ts.
//   cameras: {players: [{player, name, team}], samples: {player: [[frame, x, z, distance, yaw,
//            pitch], ...]}}, angles in hundredths of a radian

const SECOND = 30; // frames
const MIN_MOVE = 32; // world units, or a 5 % change of distance
const SERVER = 255;

export function chatLines(chat, names) {
  return chat.map((m) => ({
    frame: m.frame,
    from: names.get(m.player) ?? (m.player === SERVER ? "server" : `player ${m.player}`),
    to: m.to,
    text: m.text,
  }));
}

export function cameraPose(state) {
  const { px, pz, dist, dx, dy, dz } = state;
  if ([px, pz, dist, dx, dy, dz].some((v) => typeof v !== "number" || !Number.isFinite(v)))
    return null;
  const yaw = Math.atan2(-dx, -dz) + 0; // no -0
  const pitch = Math.asin(Math.min(1, Math.max(-1, -dy)));
  return [px, pz, dist, yaw, pitch];
}

function sampleOf(message) {
  const pose = cameraPose(message.state);
  if (!pose) return null;
  const [x, z, d, yaw, pitch] = pose;
  return [
    message.frame,
    Math.round(x),
    Math.round(z),
    Math.round(d),
    Math.round(yaw * 100),
    Math.round(pitch * 100),
  ];
}

function moved(a, b) {
  const far = Math.hypot(a[1] - b[1], a[2] - b[2]);
  const zoom = Math.abs(a[3] / b[3] - 1);
  return far >= MIN_MOVE || zoom >= 0.05 || a[4] !== b[4] || a[5] !== b[5];
}

// The last camera of each second in which it moved.
export function cameraSamples(cameras, players) {
  const out = {};
  const pending = new Map();
  const commit = (player) => {
    const sample = pending.get(player);
    pending.delete(player);
    out[player] ??= [];
    const last = out[player].at(-1);
    if (!last || moved(sample, last)) out[player].push(sample);
  };
  for (const m of cameras) {
    if (!players.has(m.player)) continue;
    const sample = sampleOf(m);
    if (!sample) continue;
    const waiting = pending.get(m.player);
    if (waiting && Math.floor(waiting[0] / SECOND) !== Math.floor(m.frame / SECOND))
      commit(m.player);
    pending.set(m.player, sample);
  }
  for (const player of [...pending.keys()]) commit(player);
  return out;
}

export function sideData(messages, players) {
  const names = new Map(players.map((p) => [p.id, p.name]));
  const playing = players.filter((p) => !p.spectator);
  return {
    chat: chatLines(messages.chat, names),
    cameras: {
      players: playing.map((p) => ({ player: p.id, name: p.name, team: p.team })),
      samples: cameraSamples(messages.cameras, new Set(playing.map((p) => p.id))),
    },
  };
}
