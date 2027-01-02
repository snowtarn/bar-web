// What the unit types are called, as a click on a unit shows it. A chunk holds every type
// met up to the chunk's end: a recording that is still being made does not know them before.
import { DetailsAnswer } from "../../../scene/dist/interface.js";
import type { DefNames } from "../tracks/details-track.ts";
import type { ColumnReader } from "./columns.ts";
import { atMost, MAX_IDS } from "./limits.ts";
import { textsOf } from "./texts.ts";

const A = DetailsAnswer;

/** The texts, and where a details answer has them after its fixed part. */
export const TEXTS = [
  { name: "name", at: 0, bytes: A.humanNameBytes },
  { name: "tooltip", at: A.tooltip - A.humanName, bytes: A.tooltipBytes },
  { name: "picture", at: A.buildPic - A.humanName, bytes: A.buildPicBytes },
];
const NAMES_BYTES = A.humanNameBytes + A.tooltipBytes + A.buildPicBytes;

export function readNames(c: ColumnReader): DefNames[] {
  const types = c.values("type.id");
  atMost(MAX_IDS, types.length, "types with a name");
  const names = Array.from(types, (def) => ({
    def,
    bytes: new Uint8Array(NAMES_BYTES),
  }));
  for (const { name, at, bytes } of TEXTS)
    textsOf(c, `type.${name}`, names.length).forEach((text, i) => {
      names[i]?.bytes.set(text.subarray(0, bytes), at);
    });
  return names;
}
