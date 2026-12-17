import assert from "node:assert/strict";
import { test } from "node:test";
import { debugHandle, debugMark } from "./active.mjs";
import { startDebug } from "./index.mjs";
import { serverConfig, sessionId } from "./session.mjs";

const ORIGIN = "http://localhost:8141";

// A page environment that records every request and every listener, with no timers running.
function fakeEnv({ config = null } = {}) {
  const requests = [];
  const net = {
    fetch: async (url, init) => {
      requests.push({ url: `${url}`, body: init?.body });
      if (`${url}`.endsWith("/debug/config.json"))
        return { ok: config !== null, status: config ? 200 : 404, json: async () => config };
      return { ok: true, status: 204 };
    },
  };
  const target = () =>
    Object.assign(new EventTarget(), { visibilityState: "visible", hidden: false });
  const console = { error() {}, warn() {}, info() {}, log() {}, debug() {} };
  const env = {
    window: target(),
    document: Object.assign(target(), { createElement: () => ({ style: {} }) }),
    navigator: { userAgent: "test" },
    screen: { width: 1, height: 1 },
    location: { origin: ORIGIN },
    console,
    performance: { now: () => 0, timeOrigin: 0 },
    crypto: globalThis.crypto,
    net,
    setInterval: () => 0,
    requestAnimationFrame: () => 0,
  };
  const page = { canvas: new EventTarget(), status: null };
  return { env, requests, page };
}

const params = (query) => new URLSearchParams(query);
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("debug=1 turns it on without asking the server, and the mark says the session", async () => {
  const { env, page, requests } = fakeEnv();
  const debug = startDebug(params("debug=1"), page, env);
  await settle();
  assert.equal(requests.length, 0);
  assert.match(debugMark().textContent, new RegExp(`session ${debug.session}`));
});

test("debug=0 turns it off whatever the server says, and there is no mark", async () => {
  const { env, page, requests } = fakeEnv({ config: { enabled: true } });
  startDebug(params("debug=0"), page, env);
  await settle();
  assert.equal(requests.length, 0);
  assert.equal(debugMark(), null);
});

test("with no parameter it is on when the server's config says so", async () => {
  const { env, page, requests } = fakeEnv({ config: { enabled: true, endpoint: "/debug/log" } });
  startDebug(params(""), page, env);
  await settle();
  assert.equal(requests[0].url, `${ORIGIN}/debug/config.json`);
  assert.notEqual(debugMark(), null);
});

test("with no parameter and no config from the server it stays off and sends nothing", async () => {
  const { env, page, requests } = fakeEnv();
  startDebug(params(""), page, env);
  await settle();
  env.console.error("something");
  assert.deepEqual(
    requests.map((r) => r.url),
    [`${ORIGIN}/debug/config.json`],
  );
  assert.equal(debugMark(), null);
});

test("a config naming another origin's endpoint turns it off: nothing leaves the page's origin", async () => {
  const { env, page, requests } = fakeEnv({
    config: { enabled: true, endpoint: "http://evil.example/log" },
  });
  const debug = startDebug(params(""), page, env);
  await settle();
  env.console.error("secret");
  await settle();
  assert.equal(debug.mode, null);
  assert.equal(
    requests.every((r) => r.url.startsWith(ORIGIN)),
    true,
  );
});

test("when on, the last batch is posted to the page's own origin as it is hidden", async () => {
  const { env, page, requests } = fakeEnv();
  startDebug(params("debug=1"), page, env);
  await settle();
  env.console.error("visible problem");
  env.document.hidden = true;
  env.document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  const posts = requests.filter((r) => r.url.includes("/debug/log"));
  assert.ok(posts.length >= 1);
  assert.ok(posts.every((r) => r.url.startsWith(`${ORIGIN}/debug/log?s=`)));
  assert.match(posts.map((r) => r.body).join(""), /visible problem/);
});

test("an error before debugging is known to be on is kept and sent once it is", async () => {
  const { env, page, requests } = fakeEnv({ config: { enabled: true } });
  startDebug(params(""), page, env);
  env.window.dispatchEvent(Object.assign(new Event("error"), { message: "early boom" }));
  await settle();
  env.document.hidden = true;
  env.document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  assert.match(requests.map((r) => r.body).join(""), /early boom/);
});

test("the player and the viewer attached before debugging is on are reported once it is", async () => {
  const { env, page, requests } = fakeEnv({ config: { enabled: true } });
  const debug = startDebug(params(""), page, env);
  const player = { paused: false, status: () => ({}), onWorkerLog: null };
  debug.attachPlayer(player);
  debug.attachViewer({ supportsBc: true }, { adapter: "test gpu", choice: { renderer: "webgl2" } });
  await settle();
  player.onWorkerLog({ level: "error", text: "worker said" });
  env.document.hidden = true;
  env.document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  const sent = requests.map((r) => r.body).join("");
  assert.match(sent, /test gpu/);
  assert.match(sent, /worker said/);
});

const logPosts = (requests) => requests.filter((r) => r.url.includes("/debug/log"));

test("every page load has a new session id, of the server's pattern, in the order of loading", () => {
  const first = sessionId(globalThis.crypto, 1_764_600_000_000);
  const second = sessionId(globalThis.crypto, 1_764_600_000_001);
  assert.notEqual(first, second);
  assert.ok(first < second);
  for (const id of [first, second]) assert.match(id, /^[a-z0-9]{8,32}$/);
});

test("two loads of the page get two sessions", () => {
  const ids = [0, 1].map(() => {
    const { env, page } = fakeEnv();
    return startDebug(params("debug=0"), page, env).session;
  });
  assert.notEqual(ids[0], ids[1]);
  assert.equal(debugHandle().session, ids[1]);
});

test("a page restored from the back-forward cache gets a new session, and logs under it", async () => {
  const { env, page, requests } = fakeEnv();
  const debug = startDebug(params("debug=1"), page, env);
  await settle();
  const before = debug.session;
  env.window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  await settle();
  assert.notEqual(debug.session, before);
  env.console.error("after restore");
  env.document.hidden = true;
  env.document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  const last = logPosts(requests).at(-1);
  assert.ok(last.url.endsWith(`s=${debug.session}`));
  assert.match(last.body, /after restore/);
});

test("the server's config is asked for with the credentials of the page's own origin", async () => {
  const asked = [];
  const net = {
    fetch: async (url, init) => asked.push([`${url}`, init.credentials]) && { ok: false },
  };
  await serverConfig("https://site.example", net);
  assert.deepEqual(asked, [["https://site.example/debug/config.json", "same-origin"]]);
});
