import assert from "node:assert/strict";
import { test } from "node:test";
import { createLine } from "./line.mjs";
import { programBytesOf, programLoader } from "./program.mjs";

test("the program's size is asked of the server by the script's name", async () => {
  let asked;
  const fetchFn = async (url) => {
    asked = String(url);
    return { headers: new Headers({ "content-length": "2048" }) };
  };
  const bytes = await programBytesOf({ engine: "/build/spring.js" }, "http://h/m.json", fetchFn);
  assert.equal([bytes, asked].join(" "), "2048 http://h/build/spring.wasm");
  assert.equal(
    await programBytesOf({ engine: "/x.js" }, "http://h/", async () => ({
      headers: new Headers(),
    })),
    0,
  );
});

test("a manifest's own program address is asked, as a built site's is on a data host", async () => {
  let asked;
  const fetchFn = async (url) => {
    asked = String(url);
    return { headers: new Headers({ "content-length": "4096" }) };
  };
  const manifest = { engine: "spring.js", wasm: "https://data.example/e/spring.wasm.br" };
  const bytes = await programBytesOf(manifest, "http://h/engine/m.json", fetchFn);
  assert.equal([bytes, asked].join(" "), "4096 https://data.example/e/spring.wasm.br");
});

const URL_ = "https://data/spring.wasm.br";
const wasmAnswer = () =>
  new Response("program", { headers: { "content-type": "application/wasm" } });

// Loads the program with one entry of `outcomes` for each try: an Error, or what came of it.
async function load(...outcomes) {
  const asked = [];
  const { instantiateWasm, failed } = programLoader(URL_, {
    line: createLine(),
    sleep: async () => {},
    fetchFn: async (url) => {
      asked.push(url);
      return outcomes[0] instanceof Response ? outcomes.shift() : wasmAnswer();
    },
    wasm: {
      async instantiateStreaming() {
        const next = outcomes.shift();
        if (next instanceof Error) throw next;
        return next;
      },
    },
  });
  const received = new Promise((resolve) => instantiateWasm({}, (...both) => resolve(both)));
  return { asked, result: await Promise.race([received, failed]).catch((error) => error) };
}

const PROGRAM = { instance: "instance", module: "module" };

test("a program whose connection drops is asked for again until it is there", async () => {
  const broken = Array.from({ length: 9 }, () => new TypeError("network error"));
  const { asked, result } = await load(...broken, PROGRAM);
  assert.equal(asked.length, 10);
  assert.deepEqual(result, ["instance", "module"]);
});

test("a program that does not compile, or has no memory, is not asked for again", async () => {
  for (const error of [new WebAssembly.CompileError("bad"), new RangeError("out of memory")]) {
    const { asked, result } = await load(error);
    assert.equal(asked.length, 1);
    assert.equal(result, error);
  }
});

test("a missing program fails at once", async () => {
  const { asked, result } = await load(new Response("", { status: 404 }));
  assert.deepEqual([asked.length, result.reason], [1, "missing"]);
});
