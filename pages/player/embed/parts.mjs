// The interface's parts that the page around switches off by name (embed.css hides them).

import { setFlag } from "../../ui/dom.mjs";
import { ALL_PARTS, PARTS } from "./protocol.mjs";

/** The `parts` that `names` means: names nobody knows are passed over. */
export const partsOff = (names, parts = PARTS) =>
  names.includes(ALL_PARTS) ? parts : parts.filter((part) => names.includes(part));

export function switchOff(names, parts = PARTS) {
  const off = partsOff(names, parts);
  setFlag("off", off.length > 0 && off.join(" "));
  return off;
}

// The minimap is the renderer's: hiding its frame alone would leave it in the picture.
export function switchMinimap(ctx, off) {
  const wanted = !off.includes("minimap");
  if (wanted === ctx.minimapWanted) return;
  ctx.minimapWanted = wanted;
  ctx.panels.minimap.set(wanted);
}
