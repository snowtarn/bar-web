// Which layout a screen gets by its size and input: phone, laptop or large
// (docs/interface-guide.md).

export const PHONE_SHORT_SIDE = 500; // CSS px
const LARGE_PX = 2000;
const UPRIGHT_PHONE_MINIMAP = 132; // CSS px, longer side

export function layoutOf({ width, height, coarse }) {
  const short = Math.min(width, height);
  if (coarse && short < PHONE_SHORT_SIDE) return "phone";
  if (!coarse && Math.max(width, height) >= LARGE_PX) return "large";
  return "laptop";
}

export function isPortrait({ width, height }) {
  return height > width;
}

const ROOM_FOR_PLAYERS = 640; // CSS px

// The player overview stays closed on an upright phone and in a small frame, where a long list would
// cover the game.
export function openAtStart(layout, { portrait = false, width = Number.POSITIVE_INFINITY } = {}) {
  const tight = layout === "phone" ? portrait : width < ROOM_FOR_PLAYERS;
  return { minimap: true, players: !tight, unit: true, chat: false };
}

// CSS pixels from the canvas's top left, size is the longer side.
export function minimapPlace(layout, { height, portrait = false }) {
  if (layout === "phone" && portrait) return { x: 8, y: 8, size: UPRIGHT_PHONE_MINIMAP };
  if (layout === "phone") return { x: 8, y: 8, size: Math.min(200, Math.round(height * 0.42)) };
  if (layout === "large") return { x: 8, y: 8, size: 360 };
  return { x: 8, y: 8, size: Math.min(280, Math.round(height * 0.42)) }; // a small window or frame
}
