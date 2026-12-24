// Who made the models that a set's models are based on, by unit, as BAR lists them:
//   node tools/model-levels/src/credits.ts LICENSE_MANIFEST ROOT
// LICENSE_MANIFEST is the game's objects3d/LICENSE_MANIFEST.md, ROOT the folder model-set.ts wrote.
// Writes ROOT/content/CREDITS, which the site's credits link to.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MODEL_SET } from "../../../renderer/ts/assets/src/model-set.ts";

export const CREDITS = `${dirname(MODEL_SET)}/credits.txt`;

const HEAD = `Credits for the remodelled units of the Ultra quality

The models are based on models from Beyond All Reason, https://www.beyondallreason.info/
All of them were changed. The shapes were rebuilt with more detail and the textures were painted again.
Authors and licences of the original models, as the game lists them:`;

// The licences as a reader knows them. BAR's list has a third state, a model without a licence yet.
const LICENCES: Record<string, string> = {
  "CC-BY-SA-4.0": "CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/",
  "LicenseRef-BAR-CLA-1.0": "BAR Project License, LicenseRef-BAR-CLA-1.0",
  "awaiting license": "no licence recorded yet",
};

interface Origin {
  author: string;
  licence: string;
}

const bare = (cell: string) => cell.trim().replace(/^[`_]|[`_]$/g, "");

/** The author and licence of each file of BAR's list, by its path in lower case. */
export function originsIn(manifest: string): Map<string, Origin> {
  const rows = manifest.split("\n").filter((line) => line.startsWith("| `"));
  return new Map(
    rows.map((row) => {
      const [path = "", licence = "", author = ""] = row.split("|").slice(1).map(bare);
      return [`objects3d/${path}`.toLowerCase(), { author, licence }];
    }),
  );
}

function headingOf(model: string, origins: Map<string, Origin>): string {
  const origin = origins.get(model.toLowerCase());
  const licence = origin && LICENCES[origin.licence];
  if (!licence) throw new Error(`no author and known licence for ${model}`);
  return `${origin.author}, ${licence}`;
}

/** The credits' text for `models` (paths of model files); throws where an author is not known. */
export function creditsText(models: string[], origins: Map<string, Origin>): string {
  const groups = Map.groupBy([...models].sort(), (model) => headingOf(model, origins));
  const parts = [...groups].sort(([a], [b]) => (a < b ? -1 : 1));
  const texts = parts.map(([heading, paths]) => [heading, ...paths.map((p) => `  ${p}`)]);
  return `${[HEAD, ...texts.map((lines) => lines.join("\n"))].join("\n\n")}\n`;
}

if (import.meta.main) {
  const [manifest, root] = process.argv.slice(2);
  if (!manifest || !root) throw new Error("usage: credits.ts LICENSE_MANIFEST ROOT");
  const content = join(root, "content");
  const { models } = JSON.parse(readFileSync(join(content, MODEL_SET), "utf8"));
  const origins = originsIn(readFileSync(manifest, "utf8"));
  writeFileSync(join(content, CREDITS), creditsText(Object.keys(models), origins));
  console.log(`${Object.keys(models).length} models credited`);
}
