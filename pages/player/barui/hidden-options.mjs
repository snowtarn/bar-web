// Settings rows that do nothing in the page, which BAR's settings window leaves out (lua/rows.lua).

import { AUDIT } from "./option-audit.mjs";

const HIDDEN = new Set(["later", "none"]);

export const hiddenOptions = (audit = AUDIT) =>
  audit.filter((row) => HIDDEN.has(row.status)).map((row) => row.id);
