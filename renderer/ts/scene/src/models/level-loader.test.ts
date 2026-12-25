import assert from "node:assert/strict";
import { test } from "node:test";
import { LevelChoice } from "../units/level-choice.ts";
import { KEEP_MS, LevelLoader } from "./level-loader.ts";
import type { LevelMesh } from "./model-mesh.ts";

const NEAR = 1;
const FAR = 2;
const MESH: LevelMesh = { vertices: new Float32Array(9), indices: new Uint16Array(3) };

const entry = (file: string, error: number) => ({ file, error, triangles: 1, bytes: 10 });
const model = (name: string) => ({
  textures: [`${name}.dds`, ""] as const,
  previewUntil: 2,
  levels: [entry(`${name}.fine`, 0), entry(`${name}.middle`, 1), entry(`${name}.coarse`, 4)],
});

// Two definitions with levels, and what was fetched and put on (or taken off) the GPU, in order.
function loading({ broken = "", missing = true, dressed = true } = {}) {
  const log: string[] = [];
  const state = { broken, dressed, sharpened: new Set<string>() };
  const choice = new LevelChoice(4);
  choice.reserveIds(4);
  const loader = new LevelLoader(
    {
      index: { models: { near: model("near"), far: model("far") } },
      async fetch({ file }) {
        log.push(file);
        if (file === state.broken) throw Object.assign(new Error("gone"), { missing });
        return new Uint8Array();
      },
      parse: () => MESH,
    },
    {
      setLevel: () => {},
      dropLevel: (def, level) => log.push(`drop ${def} ${level}`),
    },
    choice,
    async () =>
      state.dressed
        ? { material: 0, sharpen: (whole) => state.sharpened.add(whole ? "whole" : "half") }
        : null,
  );
  loader.add(NEAR, "Near");
  loader.add(FAR, "far");
  // Frames at time `now` with units at these scales, until nothing more is loaded.
  const draw = async (scales: Record<number, number>, now = 0) => {
    for (let i = 0; i < 12; i++) {
      choice.begin();
      for (const [def, scale] of Object.entries(scales))
        choice.choose(Number(def), Number(def), scale);
      loader.frameDrawn(now);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  return { loader, choice, log, draw, state };
}

test("only the level a unit needs is fetched, once", async () => {
  const { log, draw } = loading();
  await draw({ [NEAR]: 0.5 });
  assert.deepEqual(log, ["near.middle"]);
});

test("zoomed in, finer levels follow; the nearest unit's model comes first", async () => {
  const { log, draw } = loading();
  await draw({ [NEAR]: 0.1, [FAR]: 0.01 });
  await draw({ [NEAR]: 3, [FAR]: 0.5 });
  assert.deepEqual(log, ["near.coarse", "far.coarse", "near.fine", "far.middle"]);
});

test("a level nothing has needed for a while is dropped, and fetched again when needed", async () => {
  const { log, draw } = loading();
  await draw({ [NEAR]: 3 }, 0);
  await draw({ [NEAR]: 0.1 }, KEEP_MS - 1);
  await draw({ [NEAR]: 0.1 }, KEEP_MS);
  await draw({ [NEAR]: 3 }, KEEP_MS + 1);
  assert.deepEqual(log, ["near.fine", "near.coarse", `drop ${NEAR} 1`, "near.fine"]);
});

test("a level that cannot be read is not asked for again; the others are", async () => {
  const { loader, log, draw } = loading({ broken: "near.fine" });
  await draw({ [NEAR]: 3 });
  await draw({ [NEAR]: 0.5 });
  assert.deepEqual(log, ["near.fine", "near.middle"]);
  assert.equal(loader.stats.failed.length, 1);
});

test("a model whose textures cannot be read stays as its own file has it", async () => {
  const { log, draw } = loading({ dressed: false });
  await draw({ [NEAR]: 3 });
  assert.deepEqual(log, []);
});

test("the textures get sharper in two steps as a unit comes near", async () => {
  const { state, draw } = loading();
  await draw({ [NEAR]: 1.9 });
  assert.deepEqual([...state.sharpened], []);
  await draw({ [NEAR]: 2.1 });
  assert.deepEqual([...state.sharpened], ["half"]);
  await draw({ [NEAR]: 4.1 });
  assert.deepEqual([...state.sharpened], ["half", "whole"]);
});

test("a level that could not be read for now is asked for again once told to", async () => {
  const { loader, log, draw, state } = loading({ broken: "near.fine", missing: false });
  await draw({ [NEAR]: 3 });
  assert.deepEqual(log, ["near.fine"]);
  state.broken = "";
  loader.retryLost();
  await draw({ [NEAR]: 3 });
  assert.deepEqual(log, ["near.fine", "near.fine"]);
  assert.equal(loader.stats.loaded, 1);
});

test("a model whose textures come later gets its levels then", async () => {
  const { loader, log, draw, state } = loading({ dressed: false });
  await draw({ [NEAR]: 3 });
  state.dressed = true;
  loader.retryLost();
  await draw({ [NEAR]: 3 });
  assert.deepEqual(log, ["near.fine"]);
});
