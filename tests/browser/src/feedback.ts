// The dev server's feedback endpoint: POST /feedback takes one report (JSON,
// pages/ui/feedback/report.mjs) and writes it as one file under <root>/feedback/, named by the
// server alone. It is the local implementation of the contract the hosted function
// follows (docs/interface-guide.md). Every field is checked by the same rule the
// form uses (reportProblem); the body, a client address's posts and the folder are capped;
// the address is used for the rate limit in memory and never written; nothing in the
// folder is ever served; it also answers the site's /site.json with the form's address
// (pages/ui/feedback/endpoint.mjs) added when the site's own names none, so a site served
// with the endpoint takes feedback; characters that could start HTML are written escaped.
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { SITE_CONFIG_PATH, SITE_CONFIG_VERSION } from "../../../pages/shared/site-config.mjs";
import { LIMITS } from "../../../pages/ui/feedback/limits.mjs";
import { reportProblem } from "../../../pages/ui/feedback/report.mjs";
import { RateLimit } from "./rate-limit.ts";
import { BodyTooLarge, readBody } from "./request-body.ts";

const FEEDBACK_PATH = "/feedback";
export const FEEDBACK_FOLDER = "feedback";

export interface FeedbackLimits {
  bodyBytes: number; // one request
  totalBytes: number; // all reports in the folder
  postsPerWindow: number; // per client address
  windowMs: number;
}

const DEFAULT_FEEDBACK_LIMITS: FeedbackLimits = {
  bodyBytes: LIMITS.bodyBytes,
  totalBytes: 16 << 20,
  postsPerWindow: 5,
  windowMs: 60_000,
};

export interface FeedbackOptions {
  limits?: Partial<FeedbackLimits>;
  now?: () => number; // the rate limit's clock
}

class Refused extends Error {
  readonly status: number;
  readonly code: string;
  readonly headers: Record<string, string>;

  constructor(status: number, code: string, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

export class Feedback {
  private readonly root: string;
  private readonly folder: string;
  private readonly limits: FeedbackLimits;
  private readonly rate: RateLimit;
  private used: number | null = null; // bytes in the folder, counted once, then kept up

  constructor(root: string, options: FeedbackOptions = {}) {
    this.root = root;
    this.folder = join(root, FEEDBACK_FOLDER);
    this.limits = { ...DEFAULT_FEEDBACK_LIMITS, ...options.limits };
    this.rate = new RateLimit({
      max: this.limits.postsPerWindow,
      windowMs: this.limits.windowMs,
      now: options.now,
    });
  }

  // Answers a request for the endpoint or anything under the folder's name; false for any other.
  async handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = decodedPath(req);
    if (path === SITE_CONFIG_PATH && req.method === "GET") {
      const own = await this.siteConfig();
      reply(res, 200, { version: SITE_CONFIG_VERSION, feedback: FEEDBACK_PATH, ...own });
    } else if (path === FEEDBACK_PATH) await this.endpoint(req, res);
    else if (path === null || path.startsWith(`${FEEDBACK_PATH}/`)) {
      reply(res, 404, { ok: false, error: "not_found", message: "not found" }); // never served
    } else return false;
    return true;
  }

  // The site's own configuration, or {} when it has none.
  private async siteConfig(): Promise<Record<string, unknown>> {
    try {
      return JSON.parse(await readFile(join(this.root, SITE_CONFIG_PATH), "utf8"));
    } catch {
      return {};
    }
  }

  private async endpoint(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      if (req.method !== "POST")
        throw new Refused(405, "method", "post a report", { allow: "POST" });
      reply(res, 201, { ok: true, id: await this.post(req) });
    } catch (error) {
      if (error instanceof Refused) {
        reply(
          res,
          error.status,
          { ok: false, error: error.code, message: error.message },
          error.headers,
        );
      } else {
        console.log(`feedback: ${error}`);
        reply(res, 500, { ok: false, error: "server", message: "could not store the report" });
      }
    }
  }

  private async post(req: IncomingMessage): Promise<string> {
    checkOrigin(req);
    this.checkRate(req);
    checkType(req);
    if (Number(req.headers["content-length"] ?? 0) > this.limits.bodyBytes) throw tooLarge();
    const report = parse(await this.body(req));
    return this.store(report);
  }

  private checkRate(req: IncomingMessage): void {
    const verdict = this.rate.check(req.socket.remoteAddress ?? "");
    if (verdict.allowed) return;
    const seconds = String(Math.ceil(verdict.retryAfterMs / 1000));
    throw new Refused(429, "rate_limited", "too many reports from this address", {
      "retry-after": seconds,
    });
  }

  private async body(req: IncomingMessage): Promise<Buffer> {
    try {
      return await readBody(req, this.limits.bodyBytes);
    } catch (error) {
      throw error instanceof BodyTooLarge ? tooLarge() : error;
    }
  }

  private async store(report: unknown): Promise<string> {
    const id = `${new Date().toISOString().slice(0, 10)}-${randomBytes(8).toString("hex")}`;
    const text = fileText({ id, received: new Date().toISOString(), report });
    const bytes = Buffer.byteLength(text);
    await mkdir(this.folder, { recursive: true });
    await this.countFolder();
    if ((this.used as number) + bytes > this.limits.totalBytes)
      throw new Refused(507, "full", "the feedback storage is full");
    this.used = (this.used as number) + bytes; // reserved before the write: no race with the next
    await writeFile(join(this.folder, `${id}.json`), text, { flag: "wx", mode: 0o600 });
    return id;
  }

  private async countFolder(): Promise<void> {
    if (this.used !== null) return;
    const sizes = await Promise.all(
      (await readdir(this.folder)).map(async (name) => (await stat(join(this.folder, name))).size),
    );
    this.used ??= sizes.reduce((a, b) => a + b, 0);
  }
}

const tooLarge = () =>
  new Refused(413, "too_large", "the body is too large", { connection: "close" });

// The request's path with percent-escapes undone (so "/feedback%2ffile" is seen as what it
// would be served as), lower case; null if it is not valid.
function decodedPath(req: IncomingMessage): string | null {
  try {
    return decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname).toLowerCase();
  } catch {
    return null;
  }
}

// Same origin only: a page of another origin may not post here (a cross-site form or script).
function checkOrigin(req: IncomingMessage): void {
  const origin = req.headers.origin;
  if (origin === undefined) return;
  let host: string | null = null;
  try {
    host = new URL(origin).host;
  } catch {}
  if (host === null || host !== req.headers.host)
    throw new Refused(403, "bad_origin", "reports are taken from this site's own pages");
}

function checkType(req: IncomingMessage): void {
  const type = (req.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") throw new Refused(415, "media_type", "send application/json");
}

function parse(body: Buffer): unknown {
  let report: unknown;
  try {
    report = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    throw new Refused(400, "invalid", "the body is not JSON");
  }
  const problem = reportProblem(report);
  if (problem) throw new Refused(400, "invalid", problem);
  return report;
}

// JSON with the characters that start HTML (or break a script) written as \u escapes, so
// that no text of a report could become markup wherever the file's text is put on a page.
export function fileText(record: unknown): string {
  return `${JSON.stringify(record, null, 2).replace(
    /[<>&\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  )}\n`;
}

function reply(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res
    .writeHead(status, {
      "content-type": "application/json",
      "cache-control": "no-store",
      ...headers,
    })
    .end(JSON.stringify(body));
}
