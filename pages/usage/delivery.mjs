// Getting the batches to the endpoint (docs/telemetry.md). `fetch` with keepalive tells us the
// answer, and sends the site's cookies as `sendBeacon` does: the dev site's Cloudflare Access
// redirects a post without them. While the page is away a failed send goes by `sendBeacon`.
// Unanswered batches are stored when the page is hidden and sent again on the next load, one at
// a time RESEND_GAP_MS apart to stay under the endpoint's rate limit. The endpoint drops a batch
// that arrives twice.

export const QUEUE_KEY = "bar-web.usage.unsent";
export const RETRY_MS = 2000;
export const RETRIES = 3;
export const RATE_LIMIT_RETRY_MS = 60_000;
export const RESEND_GAP_MS = 5000;
export const STORED_BATCHES = 20;
const STORED_BYTES = 128 * 1024;
export const STORED_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

// Whether an answer's status ends the batch (taken, or refused for good).
export const settled = (status) =>
  (status >= 200 && status < 300) || (status >= 400 && status < 500 && status !== 429);

// `answer` is {status, retryAfter}, or null for no answer.
export function retryDelay(answer, tries) {
  if (answer?.status !== 429) return RETRY_MS * 2 ** (tries - 1);
  const seconds = Number(answer.retryAfter);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : RATE_LIMIT_RETRY_MS;
}

// Within the bounds, the newest kept.
export function bounded(entries, now) {
  const fresh = entries.filter(
    (e) =>
      typeof e?.body === "string" && typeof e.key === "string" && now - e.at < STORED_DAYS * DAY_MS,
  );
  const kept = [];
  let bytes = 0;
  for (const entry of fresh.reverse()) {
    if (kept.length >= STORED_BATCHES || bytes + entry.body.length > STORED_BYTES) break;
    kept.unshift(entry);
    bytes += entry.body.length;
  }
  return kept;
}

export class Delivery {
  // net: {fetch, navigator: {sendBeacon}}; storage(): localStorage or null; now(): ms since
  // 1970; later(fn, ms): a timer.
  constructor(url, { net, storage, now, later }) {
    this.url = url;
    this.net = net;
    this.storage = storage;
    this.now = now;
    this.later = later;
    this.pending = new Map(); // key -> {body, tries, at}
    this.away = false;
  }

  // `key` is the batch's session and sequence number.
  send(key, body, at = this.now()) {
    const entry = { body, tries: 0, at };
    this.pending.set(key, entry);
    this.attempt(key, entry);
  }

  attempt(key, entry) {
    entry.tries++;
    this.post(entry.body).then(
      (answer) => this.answered(key, entry, answer),
      () => this.answered(key, entry, null),
    );
  }

  async post(body) {
    const response = await this.net.fetch(this.url, {
      method: "POST",
      body,
      headers: { "content-type": "application/json" },
      keepalive: true,
      credentials: "same-origin",
    });
    return { status: response.status, retryAfter: response.headers?.get?.("retry-after") };
  }

  answered(key, entry, answer) {
    if (this.pending.get(key) !== entry) return; // sent again since
    if (answer !== null && settled(answer.status)) this.forget(key);
    else if (this.away) this.beacon(entry.body);
    else if (entry.tries <= RETRIES) this.retryLater(key, entry, retryDelay(answer, entry.tries));
    // else: left for the page's leaving, which stores it
  }

  retryLater(key, entry, ms) {
    const again = () => this.pending.get(key) === entry && this.attempt(key, entry);
    this.later(again, ms);
  }

  forget(key) {
    this.pending.delete(key);
    const stored = this.read();
    if (stored.some((e) => e.key === key)) this.write(stored.filter((e) => e.key !== key));
  }

  // Hidden or left: what is unanswered is stored for the next visit.
  leaving() {
    this.away = true;
    if (this.pending.size === 0) return;
    const leaving = [...this.pending].map(([key, { body, at }]) => ({ key, body, at }));
    const keys = new Set(this.pending.keys());
    this.write(bounded([...this.read().filter((e) => !keys.has(e.key)), ...leaving], this.now()));
  }

  back() {
    this.away = false;
  }

  beacon(body) {
    try {
      this.net.navigator?.sendBeacon?.(this.url, new Blob([body], { type: "application/json" }));
    } catch {
      // the stored copy goes next time
    }
  }

  discard() {
    this.pending.clear();
    this.write([]);
  }

  // Returns how many. What is not sent yet when the page is left stays stored.
  resendStored() {
    const stored = this.read();
    stored.forEach(({ key, body, at }, i) => {
      const resend = () => this.pending.has(key) || this.send(key, body, at);
      if (i === 0) resend();
      else this.later(resend, i * RESEND_GAP_MS);
    });
    return stored.length;
  }

  read() {
    try {
      const parsed = JSON.parse(this.storage()?.getItem(QUEUE_KEY) ?? "[]");
      return Array.isArray(parsed) ? bounded(parsed, this.now()) : [];
    } catch {
      return [];
    }
  }

  write(entries) {
    try {
      if (entries.length === 0) this.storage()?.removeItem(QUEUE_KEY);
      else this.storage()?.setItem(QUEUE_KEY, JSON.stringify(entries));
    } catch {
      // storage full or refused
    }
  }
}
