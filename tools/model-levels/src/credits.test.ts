import assert from "node:assert/strict";
import { test } from "node:test";
import { creditsText, originsIn } from "./credits.ts";

const MANIFEST = `| File | License | Contributor | PR | Date |
|---|---|---|---|---|
| \`Units/tank.s3o\` | \`CC-BY-SA-4.0\` | Ann | manual-audit | 2026-01-01 |
| \`Units/bot.s3o\` | _awaiting license_ | Mr Ben | manual-audit | 2026-01-01 |
| \`Units/mine.s3o\` | \`CC-BY-SA-4.0\` | Ann | manual-audit | 2026-01-01 |
| \`Units/odd.s3o\` | \`Unknown-1.0\` | Cat | manual-audit | 2026-01-01 |`;

const credits = (...names: string[]) =>
  creditsText(
    names.map((name) => `objects3d/units/${name}.s3o`),
    originsIn(MANIFEST),
  );

test("units are listed under their author and licence", () => {
  const [, ...parts] = credits("tank", "bot", "mine").split(":\n\n");
  assert.equal(
    parts.join(),
    `Ann, CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/
  objects3d/units/mine.s3o
  objects3d/units/tank.s3o

Mr Ben, no licence recorded yet
  objects3d/units/bot.s3o
`,
  );
});

test("a unit without an author or with a licence we do not know is refused", () => {
  assert.throws(() => credits("ship"), /units\/ship\.s3o/);
  assert.throws(() => credits("odd"), /units\/odd\.s3o/);
});
