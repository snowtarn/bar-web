// A viewer made and disposed again and again on one device, to see that
// disposing frees everything (churn=N on the conformance page; the runner's
// --heap reports the memory after a collection, which must not grow with N).
// Each viewer draws the dump for a few frames, with boxes in place of models.

import { fetchGunzipped } from "../../../../pages/player/data/gzip.mjs";
import { createViewer } from "../../../../pages/player/viewer/create-viewer.mjs";
import { nextFrame } from "../../../../pages/player/viewer/waits.mjs";
import { InterfaceReader, rendererSetting } from "../../../../renderer/ts/scene/dist/index.js";
import { startRenderer } from "../../../../renderer/ts/webgpu/dist/index.js";

const FRAMES = 5;

export async function runChurn(count, params) {
  const dump = params.get("dump") ?? "cbb8";
  const block = await fetchGunzipped(
    new URL(`../../../fixtures/conformance/${dump}.block.gz`, import.meta.url),
  );
  const renderer = rendererSetting(params.get("renderer"));
  const started = startRenderer(renderer);
  let drawn = 0;
  let adapter = "";
  for (let i = 0; i < count; i++) {
    const canvas = document.createElement("canvas"); // a lost WebGL context cannot be reused
    canvas.width = 640;
    canvas.height = 360;
    document.body.append(canvas);
    const reader = new InterfaceReader(block.buffer.slice(0), 0);
    const created = await createViewer(canvas, reader, { renderer, started });
    adapter = created.adapter;
    for (let f = 0; f < FRAMES; f++) await nextFrame();
    drawn += created.viewer.framesDrawn;
    created.viewer.dispose();
    canvas.remove();
  }
  return { churn: count, adapter, framesDrawn: drawn };
}
