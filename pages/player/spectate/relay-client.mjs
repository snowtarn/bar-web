// The page's side of tools/bar-relay: its address and its content service, which puts a battle's
// game and map in the bar-live bucket. Address parameters for testers:
//   relay=<origin>   use and keep a relay of one's own. relay=default goes back to the hosted one.
//   connection       show the connection line on the hosted relay too

import { DEFAULT_RELAY, LIVE_CONTENT, RELAY_KEY } from "../../shared/online-use.mjs";
import { pageStorage } from "../../shared/storage.mjs";

export { DEFAULT_RELAY, LIVE_CONTENT };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const POLL_MS = 2000;

// URL.parse, which the oldest browsers the site supports do not have.
function parsedUrl(text) {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

// http only for a relay on this machine.
export function checkedRelay(text) {
  const url = parsedUrl(String(text).trim());
  if (!url) throw new Error("the relay's address is like https://bar-relay.snowtarn.dev");
  const local = url.protocol === "http:" && LOOPBACK.has(url.hostname);
  if (url.protocol !== "https:" && !local)
    throw new Error("the relay's address starts with https:// (http:// only on this machine)");
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/")
    throw new Error("the relay's address is its host (and port) only");
  return url.origin;
}

// Chrome's Local Network Access lets an https page reach a loopback relay once the user allows it.
// Other browsers ignore the option.
export function addressSpace(base) {
  return LOOPBACK.has(new URL(base).hostname) ? { targetAddressSpace: "loopback" } : {};
}

export function storedRelay(storage = pageStorage()) {
  try {
    return checkedRelay(storage.getItem(RELAY_KEY) ?? DEFAULT_RELAY);
  } catch {
    return DEFAULT_RELAY;
  }
}

// The default is not kept.
export function storeRelay(text, storage = pageStorage()) {
  const address = checkedRelay(text);
  if (address === DEFAULT_RELAY) storage.removeItem(RELAY_KEY);
  else storage.setItem(RELAY_KEY, address);
  return address;
}

export function relayFromAddress(params, storage = pageStorage()) {
  const asked = params.get("relay");
  if (asked === null) return null;
  return storeRelay(asked === "default" ? DEFAULT_RELAY : asked, storage);
}

// Visitors on the hosted relay have nothing to choose, so only testers see the connection line.
export function connectionShown(params, storage = pageStorage()) {
  if (params.has("relay") || params.has("connection")) return true;
  return storedRelay(storage) !== DEFAULT_RELAY;
}

// The relay lets it through only to a game server the lobby announced over that relay.
export function gameSocketOf(relay, { host, port }) {
  const url = new URL("/game", relay);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.search = new URLSearchParams({ host, port: String(port) }).toString();
  return url.href;
}

// state: ready, queued, fetching, failed or missing.
export function statusText(what, status) {
  if (!status || status.state === "ready") return null;
  if (status.state === "fetching")
    return status.total > 0
      ? `${what}: ${status.done.toLocaleString("en")} of ${status.total.toLocaleString("en")} files`
      : `${what}: starting`;
  if (status.state === "failed") return `${what}: ${status.reason}`;
  return `${what}: waiting`;
}

export function contentProgress(answer) {
  const parts = [statusText("game", answer.game), statusText("map", answer.map)];
  const shown = parts.filter((part) => part !== null);
  return shown.length > 0 ? shown.join(" · ") : null;
}

// ensure() asks with POST /content, then polls GET /content until both files are in the bucket.
export function relayContent(relay, fetchPage = globalThis.fetch.bind(globalThis)) {
  async function call(path, init) {
    let answer;
    try {
      answer = await fetchPage(new URL(path, relay), {
        cache: "no-store",
        ...addressSpace(relay),
        ...init,
      });
    } catch {
      throw new Error(`the relay is not answering at ${relay}`);
    }
    if (answer.status === 404) throw new Error("this relay keeps no game content");
    if (answer.status === 429) throw new Error("the relay asks this page to wait a while");
    if (!answer.ok) throw new Error((await answer.text()) || `the relay answered ${answer.status}`);
    return answer.json();
  }
  const query = (want) => `/content?${new URLSearchParams(want)}`;
  const failed = (answer) =>
    [answer.game, answer.map].find((status) => status?.state === "failed")?.reason;
  return {
    async ensure(want, onProgress = () => {}) {
      let answer = await call(query(want));
      if (contentProgress(answer) === null) return;
      answer = await call("/content", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(want),
      });
      for (;;) {
        const reason = failed(answer);
        if (reason) throw new Error(`the relay could not get this game's files: ${reason}`);
        const progress = contentProgress(answer);
        if (progress === null) return;
        onProgress(progress);
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        answer = await call(query(want));
      }
    },
  };
}
