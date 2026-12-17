// Unit pictures in the page: one unit of each kind on screen is selected in turn and the unit
// view must show its picture (a canvas, not the empty box); then all of them
// together, and every row of the group must have its thumbnail. Run on an
// exported site as served, since a picture is read from the site's content
// store, not from the dev tree.
import type { Page } from "playwright-core";

type Result = Record<string, unknown>;

async function inPage(): Promise<Result> {
  const { viewer, hud } = globalThis.ui;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const byDef = new Map<number, number>();
  for (const id of viewer.units.ids() as number[]) {
    const def = viewer.units.def(id);
    if (!byDef.has(def)) byDef.set(def, id);
  }
  const kinds = [...byDef.entries()].slice(0, 12);
  const missing: string[] = [];
  for (const [def, id] of kinds) {
    hud.select([id]);
    let shown = false;
    for (let i = 0; i < 40 && !shown; i++) {
      await wait(150);
      shown = document.querySelector("#info canvas.picture") !== null;
    }
    if (!shown) missing.push(`${def} ${document.querySelector("#info .name")?.textContent ?? "?"}`);
  }
  hud.select(kinds.map(([, id]) => id));
  await wait(2500);
  const rows = document.querySelectorAll("#info .group-row").length;
  const thumbs = document.querySelectorAll("#info .group-row canvas.thumb").length;
  hud.select([]);
  return { kinds: kinds.length, missing, groupRows: rows, groupThumbs: thumbs };
}

export async function pictureChecks(page: Page): Promise<Result> {
  const r = await page.evaluate(inPage);
  const missing = r.missing as string[];
  return {
    ...r,
    pass: (r.kinds as number) > 0 && missing.length === 0 && r.groupRows === r.groupThumbs,
  };
}
