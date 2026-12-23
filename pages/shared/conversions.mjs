// A replay converted on demand (docs/site.md, "Converting a replay on demand"): what the site's
// Worker answers about one, at the path site.json names (`conversions`). Every text in an answer
// is anyone's, so it is checked here and the pages write it as text.
//   {state: "ready" | "none"}
//   {state: "failed", reason}    it was tried and cannot be converted (ui/conversion-texts.mjs)
//   {state: "waiting", leftMs, waitedMs, expectedMs, answeredAt, map, teams}
// The times are counted on the server's clock, so a device whose clock is wrong is told right.

const STATES = new Set(["ready", "waiting", "none", "failed"]);

/** Where the site takes conversions, or null where it does not. */
export const conversionsPath = (site) => site?.conversions ?? null;

const texts = (value) =>
  Array.isArray(value) ? value.filter((text) => typeof text === "string") : [];

function waitingOf(answer, serverNow, answeredAt) {
  const requested = Date.parse(answer.requested);
  const readyAt = Date.parse(answer.readyAt);
  if (Number.isNaN(requested) || Number.isNaN(readyAt)) return null;
  return {
    state: "waiting",
    leftMs: readyAt - serverNow,
    waitedMs: serverNow - requested,
    expectedMs: readyAt - requested,
    answeredAt,
    map: typeof answer.map === "string" ? answer.map : "",
    teams: (Array.isArray(answer.teams) ? answer.teams : []).map(texts),
  };
}

function stateOf(answer, response, now) {
  if (!STATES.has(answer?.state)) return null;
  if (answer.state === "failed") return { state: "failed", reason: `${answer.reason}` };
  if (answer.state !== "waiting") return { state: answer.state };
  return waitingOf(answer, Date.parse(response.headers.get("date")) || now, now);
}

/** What the Worker says of replay `id`; null when it gives no usable answer. */
export async function readConversion(path, id, { fetchFn = fetch, now = Date.now } = {}) {
  try {
    const response = await fetchFn(`${path}/${id}`, { cache: "no-store" });
    return response.ok ? stateOf(await response.json(), response, now()) : null;
  } catch {
    return null;
  }
}

/** Asks for replay `id`: its state, or {error, limit?} with the Worker's reason or "failed". */
export async function requestConversion(path, id, { fetchFn = fetch, now = Date.now } = {}) {
  const headers = { "content-type": "application/json" };
  try {
    const response = await fetchFn(path, { method: "POST", headers, body: JSON.stringify({ id }) });
    const answer = await response.json();
    const state = response.ok ? stateOf(answer, response, now()) : null;
    if (state) return state;
    return {
      error: typeof answer.error === "string" ? answer.error : "failed",
      limit: answer.limit,
    };
  } catch {
    return { error: "failed" };
  }
}

/** Whether the Worker marked this page's replay as not published (its <meta name="replay-state">). */
export const markedUnpublished = (doc = globalThis.document) =>
  Boolean(doc?.querySelector?.('meta[name="replay-state"]'));
