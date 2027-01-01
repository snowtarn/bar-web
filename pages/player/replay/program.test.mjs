import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { fakeServer, SILENT } from "../../../tests/fixtures/player/fake-line.mjs";
import { createLine } from "./line.mjs";
import { compileAhead, programBytesOf, programLoader, programRequest } from "./program.mjs";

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

test("a size that does not come in time is not waited for", async () => {
  const { fetchFn } = fakeServer(SILENT);
  const manifest = { engine: "/x.js" };
  assert.equal(await programBytesOf(manifest, "http://h/", fetchFn, { sizeMs: 1 }), 0);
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
  assert.equal(result.host, new URL(URL_).host);
});

const EMPTY_MODULE = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
const compiledProgram = () =>
  new Response(EMPTY_MODULE, { headers: { "content-type": "application/wasm" } });
const loadCompiled = (compiled, fetchFn) => {
  const { instantiateWasm } = programLoader(URL_, { line: createLine(), compiled, fetchFn });
  return new Promise((resolve) => instantiateWasm({}, (...both) => resolve(both)));
};

test("a program compiled ahead is not asked for again", async () => {
  const compiled = compileAhead(URL_, { fetchFn: async () => compiledProgram() });
  const never = async () => assert.fail("asked for again");
  const [instance, module] = await loadCompiled(compiled, never);
  assert.ok(instance instanceof WebAssembly.Instance);
  assert.ok(module instanceof WebAssembly.Module);
});

test("a program that did not come ahead is loaded as ever", async () => {
  const compiled = compileAhead(URL_, { fetchFn: async () => new Response("", { status: 404 }) });
  assert.equal(await compiled, null);
  const [instance] = await loadCompiled(compiled, async () => compiledProgram());
  assert.ok(instance instanceof WebAssembly.Instance);
});

// What the program is fetched with, ahead and by the loader.
async function requestsWith(request) {
  const asked = [];
  const fetchFn = async (_url, options) => {
    const { signal: _, ...asking } = options;
    asked.push(asking);
    return wasmAnswer();
  };
  const wasm = { compileStreaming: async () => null, instantiateStreaming: async () => PROGRAM };
  await compileAhead(URL_, { fetchFn, wasm, request });
  const { instantiateWasm } = programLoader(URL_, { line: createLine(), fetchFn, wasm, request });
  await new Promise((resolve) => instantiateWasm({}, resolve));
  return asked;
}

test("the program is fetched with the hash the manifest names", async () => {
  const request = programRequest({ wasmIntegrity: "sha256-abc=" });
  assert.deepEqual(request, { integrity: "sha256-abc=" });
  assert.deepEqual(await requestsWith(request), [request, request]);
});

test("a manifest without the program's hash asks for it without one", () => {
  assert.deepEqual(programRequest({ wasm: URL_ }), {});
});

// Loads a program whose hash is known, where the tries end in `answers`: an Error, or bytes.
async function loadChecked(good, ...answers) {
  const integrity = `sha256-${createHash("sha256").update(good).digest("base64")}`;
  const asked = [];
  const fetchFn = async (_url, request) => {
    asked.push(request.integrity ? "checked by the browser" : (request.cache ?? "plain"));
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer instanceof Error) throw answer;
    return new Response(answer);
  };
  const wasm = { instantiate: async () => PROGRAM };
  const options = { line: createLine(), sleep: async () => {}, fetchFn, wasm };
  const { instantiateWasm, failed } = programLoader(URL_, { ...options, request: { integrity } });
  const received = new Promise((resolve) => instantiateWasm({}, resolve));
  return { asked, result: await Promise.race([received, failed]).catch((error) => error) };
}

const REFUSED = new TypeError("Failed to fetch");

test("a program that came damaged is asked for past the browser's cache", async () => {
  const { asked, result } = await loadChecked("program", REFUSED, "progrbm", REFUSED, "program");
  assert.deepEqual(asked, ["checked by the browser", "plain", "reload", "reload"]);
  assert.equal(result, "instance");
});

test("a program whose connection dropped may still come from the browser's cache", async () => {
  const { asked, result } = await loadChecked("program", REFUSED, REFUSED, "program");
  assert.deepEqual(asked, ["checked by the browser", "plain", "plain"]);
  assert.equal(result, "instance");
});

test("a program that stays damaged is given up, and the failure says so", async () => {
  const { result } = await loadChecked("program", REFUSED, "progrbm");
  assert.equal(result.reason, "content");
});
