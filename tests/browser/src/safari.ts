// Safari on the Mac, driven over WebDriver (safaridriver -p 4444 on the Mac; docs/safari.md).
// safaridriver accepts only requests whose Host header is localhost:<port>, so every request
// carries that header (Node's fetch cannot set Host: node:http does). It allows one session at a
// time: a session is always deleted again (withSafari), also on errors. Two cases are told
// plainly instead of as protocol errors: a session that cannot be made because another client
// holds Safari ("already paired"), and a window that is hidden (the Mac's display asleep or
// locked: timers and frames are throttled and every number is wrong).

import { writeFileSync } from "node:fs";
import { request } from "node:http";

// The WebDriver address comes from the environment, as the host Chrome's does (config.ts): no
// address of the host is kept in the repository.
const SAFARI_WEBDRIVER_ENV = "BAR_WEB_SAFARI_WEBDRIVER";

export function safariUrl(override?: string, env = process.env): URL {
  const url = override ?? env[SAFARI_WEBDRIVER_ENV];
  if (!url)
    throw new Error(
      `Safari's WebDriver address is not set: export ${SAFARI_WEBDRIVER_ENV}=http://<host IP>:4444`,
    );
  return new URL(url);
}

export class SafariPairedError extends Error {
  constructor(detail: string) {
    super(
      `Safari is already driven by another WebDriver session (${detail}): wait for it to end, or end it (another agent's run?); never start a second one`,
    );
  }
}

export class HiddenWindowError extends Error {
  constructor() {
    super(
      "Safari's window is hidden (visibilityState hidden): the Mac's display is asleep or locked; wake it (caffeinate -d on the Mac) and try again",
    );
  }
}

interface Reply {
  status: number;
  value: unknown;
}

// The WebDriver error in a reply's value, if it is one.
export function errorOf(value: unknown): { error: string; message: string } | null {
  const v = value as { error?: unknown; message?: unknown } | null;
  return v && typeof v.error === "string"
    ? { error: v.error, message: String(v.message ?? "") }
    : null;
}

// Whether a failed new session says Safari is held by another session.
export const isPaired = (e: { error: string; message: string }) =>
  /already paired|session.*already|maximum number of active sessions/i.test(
    `${e.error} ${e.message}`,
  );

// One WebDriver request; resolves with the HTTP status and the reply's value.
export function call(base: URL, method: string, path: string, body?: unknown): Promise<Reply> {
  const data = body === undefined ? "" : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: base.hostname,
        port: base.port,
        path,
        method,
        headers: {
          Host: `localhost:${base.port}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(data),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, value: parsed(text) }));
      },
    );
    req.on("error", reject);
    req.end(data);
  });
}

function parsed(text: string): unknown {
  try {
    return (JSON.parse(text) as { value?: unknown }).value;
  } catch {
    return text;
  }
}

// The script of an async execute: evaluates `expression` (a JS expression, a promise allowed) and
// hands back {v} or {e} (the error's text), so that a rejection is not a protocol error.
export const asyncScript = (expression: string) =>
  `const done = arguments[arguments.length - 1];
Promise.resolve().then(async () => (${expression})).then((v) => done({ v }), (e) => done({ e: String(e?.stack ?? e) }));`;

class SafariSession {
  readonly base: URL;
  readonly id: string;
  private deleted = false;

  private constructor(base: URL, id: string) {
    this.base = base;
    this.id = id;
  }

  // A new session (with a long script timeout), its window maximised.
  static async create(base: URL): Promise<SafariSession> {
    const reply = await call(base, "POST", "/session", {
      capabilities: { alwaysMatch: { browserName: "safari" } },
    });
    const error = errorOf(reply.value);
    if (error)
      throw isPaired(error)
        ? new SafariPairedError(error.message || error.error)
        : new Error(`new Safari session: ${error.error}: ${error.message}`);
    const id = (reply.value as { sessionId?: string }).sessionId;
    if (!id) throw new Error(`new Safari session: no session id in ${JSON.stringify(reply.value)}`);
    const session = new SafariSession(base, id);
    await session.send("POST", "/timeouts", { script: 900_000, pageLoad: 120_000 });
    await session.send("POST", "/window/maximize", {});
    return session;
  }

  // A command of this session; its value, or an error naming the WebDriver error.
  async send(method: string, path: string, body?: unknown): Promise<unknown> {
    const reply = await call(this.base, method, `/session/${this.id}${path}`, body);
    const error = errorOf(reply.value);
    if (error)
      throw new Error(`safari ${path}: ${error.error}${error.message ? `: ${error.message}` : ""}`);
    return reply.value;
  }

  go(url: string): Promise<unknown> {
    return this.send("POST", "/url", { url });
  }

  // Runs a synchronous script (a function body; `arguments` are args).
  execute<T>(script: string, args: unknown[] = []): Promise<T> {
    return this.send("POST", "/execute/sync", { script, args }) as Promise<T>;
  }

  // Evaluates a JS expression in the page (a promise is awaited); its value.
  async evaluate<T>(expression: string): Promise<T> {
    const result = (await this.send("POST", "/execute/async", {
      script: asyncScript(expression),
      args: [],
    })) as { v?: T; e?: string };
    if (result.e !== undefined) throw new Error(`in the page: ${result.e}`);
    return result.v as T;
  }

  // Fails with HiddenWindowError when the page is not visible.
  async requireVisible(): Promise<void> {
    if ((await this.execute<string>("return document.visibilityState")) !== "visible")
      throw new HiddenWindowError();
  }

  // A PNG of the window, written to `path`.
  async screenshot(path: string): Promise<void> {
    writeFileSync(path, Buffer.from(String(await this.send("GET", "/screenshot")), "base64"));
  }

  // Ends the session (once; errors ignored: a session Safari already ended is gone anyway).
  async delete(): Promise<void> {
    if (this.deleted) return;
    this.deleted = true;
    await call(this.base, "DELETE", `/session/${this.id}`).catch(() => {});
  }
}

// Runs `body` with a new Safari session, deleted afterwards whatever happens (an interrupt too).
export async function withSafari<T>(
  base: URL,
  body: (session: SafariSession) => Promise<T>,
): Promise<T> {
  const session = await SafariSession.create(base);
  const interrupted = () => void session.delete().finally(() => process.exit(130));
  process.once("SIGINT", interrupted);
  process.once("SIGTERM", interrupted);
  try {
    return await body(session);
  } finally {
    process.off("SIGINT", interrupted);
    process.off("SIGTERM", interrupted);
    await session.delete();
  }
}
