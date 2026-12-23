// What a person calls a colour.

const HUES = [
  [15, "red"],
  [45, "orange"],
  [70, "yellow"],
  [165, "green"],
  [195, "turquoise"],
  [255, "blue"],
  [290, "purple"],
  [345, "pink"],
  [360, "red"],
];
const GREYISH = 0.25; // a saturation below this has no hue to name

function hueOf([r, g, b], most, spread) {
  if (most === r) return (((g - b) / spread) * 60 + 360) % 360;
  return most === g ? ((b - r) / spread) * 60 + 120 : ((r - g) / spread) * 60 + 240;
}

// Null for a colour near grey, black or white. `rgb`: 0 to 1 each.
export function colourName(rgb) {
  const most = Math.max(...rgb);
  const spread = most - Math.min(...rgb);
  if (most < 0.2 || spread / most < GREYISH) return null;
  const hue = hueOf(rgb, most, spread);
  return HUES.find(([end]) => hue < end)[1];
}
