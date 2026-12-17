// Settings rows that do nothing in the page get a grey "not in browser" (lua/notes.lua).
// BAR's panel cannot grey or hide a row, so the note goes into its translation table.

import { AUDIT } from "./option-audit.mjs";

const MARKED = new Set(["later", "none"]);

export const markedKeys = (audit = AUDIT) =>
  audit.filter((row) => MARKED.has(row.status)).map((row) => row.name);
