// Chat lines and players' cameras from a replay file's messages, as the page's decoder
// reads them (pages/player/data/replay-messages.mjs), made small for the page:
//   chat:    {frame, from, to, text}
//   cameras: per player, [frame, x, z, distance, yaw, pitch] at most one a second,
//            kept only when the camera moved; angles in hundredths of a radian.
import type { ReplayMessages } from "../../../../pages/player/data/replay-messages.d.mts";

export interface ChatLine {
  frame: number;
  from: string;
  to: string;
  text: string;
}

export interface CameraFile {
  format: "bar-replay-cameras";
  version: 1;
  players: { player: number; name: string; team: number }[];
  samples: Record<string, number[][]>;
}

type Chat = ReplayMessages["chat"][number];
type Camera = ReplayMessages["cameras"][number];

export function chatLines(chat: Chat[], names: Map<number, string>): ChatLine[] {
  return chat.map((m) => ({
    frame: m.frame,
    from: names.get(m.player) ?? (m.player === 255 ? "server" : `player ${m.player}`),
    to: m.to,
    text: m.text,
  }));
}

const SECOND = 30; // frames: at most one sample a second per player
const MIN_MOVE = 32; // world units, or a 5 % change of distance

// A camera state as [x, z, distance, yaw, pitch], from the target point, the
// distance and the looking direction (spring camera: px, pz, dist, dx, dy, dz).
export function cameraPose(state: Record<string, number>): number[] | null {
  const { px, pz, dist, dx, dy, dz } = state;
  if ([px, pz, dist, dx, dy, dz].some((v) => typeof v !== "number" || !Number.isFinite(v)))
    return null;
  const yaw = Math.atan2(-(dx as number), -(dz as number)) + 0; // no -0
  const pitch = Math.asin(Math.min(1, Math.max(-1, -(dy as number))));
  return [px as number, pz as number, dist as number, yaw, pitch];
}

function moved(a: number[], b: number[]): boolean {
  const far = Math.hypot((a[1] as number) - (b[1] as number), (a[2] as number) - (b[2] as number));
  const zoom = Math.abs((a[3] as number) / (b[3] as number) - 1);
  return far >= MIN_MOVE || zoom >= 0.05 || a[4] !== b[4] || a[5] !== b[5];
}

function sampleOf(m: Camera): number[] | null {
  const pose = cameraPose(m.state);
  if (!pose) return null;
  const [x, z, d, yaw, pitch] = pose as [number, number, number, number, number];
  return [
    m.frame,
    Math.round(x),
    Math.round(z),
    Math.round(d),
    Math.round(yaw * 100),
    Math.round(pitch * 100),
  ];
}

// Per player, the last camera of each second in which it moved.
export function cameraSamples(cameras: Camera[], players: Set<number>): Record<string, number[][]> {
  const out: Record<string, number[][]> = {};
  const pending = new Map<number, number[]>();
  const commit = (player: number) => {
    const sample = pending.get(player);
    if (!sample) return;
    out[player] ??= [];
    const list = out[player];
    const last = list.at(-1);
    if (!last || moved(sample, last)) list.push(sample);
    pending.delete(player);
  };
  for (const m of cameras) {
    if (!players.has(m.player)) continue;
    const sample = sampleOf(m);
    if (!sample) continue;
    const waiting = pending.get(m.player);
    if (waiting && Math.floor((waiting[0] as number) / SECOND) !== Math.floor(m.frame / SECOND))
      commit(m.player);
    pending.set(m.player, sample);
  }
  for (const player of [...pending.keys()]) commit(player);
  return out;
}
