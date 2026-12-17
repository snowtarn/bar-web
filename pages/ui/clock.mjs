// A time in the game as the pages show it.

// m:ss or h:mm:ss of game time (30 frames a second).
export function clock(frame, perSecond = 30) {
  const total = Math.max(0, Math.floor(frame / perSecond));
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
