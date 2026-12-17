// The dev server's debug endpoint: a page in debug mode (pages/player/debug/)
// posts its log lines to POST /debug/log?s=SESSION, and they are appended to one
// file per session under a logs folder, `<date>-<session>.jsonl`. Nothing else is
// done with them. Only that path is served; the body is size-capped, each line
// must be a JSON object, the session id is checked against a strict pattern before
// it is ever part of a file name, and each session and all sessions together are
// capped. GET /debug/config.json tells a page that debugging is on.
import { appendFile, mkdir, readdir, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";

const LOG_PATH = "/debug/log";
const CONFIG_PATH = "/debug/config.json";
export const LOGS_FOLDER = "debug-logs";

export interface DebugLimits {
  bodyBytes: number; // one request
  sessionBytes: number; // one session's file
  totalBytes: number; // all sessions' files
}

export const DEFAULT_LIMITS: DebugLimits = {
  bodyBytes: 256 << 10,
  sessionBytes: 32 << 20,
  totalBytes: 256 << 20,
};

const SESSION_ID = /^[a-z0-9]{8,32}$/;
const BODY_TYPES = ["text/plain", "application/x-ndjson"];

export function validSessionId(id: string | null): id is string {
  return id !== null && SESSION_ID.test(id);
}

// Every line a JSON object; returns the lines (without the empty ones) or null.
export function jsonLines(body: string): string[] | null {
  const lines = body.split("\n").filter((line) => line.trim() !== "");
  const objects = lines.every((line) => {
    try {
      const value: unknown = JSON.parse(line);
      return typeof value === "object" && value !== null && !Array.isArray(value);
    } catch {
      return false;
    }
  });
  return objects && lines.length > 0 ? lines : null;
}

class Refused extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class DebugLog {
  private readonly folder: string;
  private readonly limits: DebugLimits;
  private readonly files = new Map<string, string>(); // session -> its file name
  private readonly sizes = new Map<string, number>(); // file name -> bytes
  private total: number | null = null;

  constructor(root: string, limits: DebugLimits = DEFAULT_LIMITS) {
    this.folder = join(root, LOGS_FOLDER);
    this.limits = limits;
  }

  // Answers a request for the debug paths and the logs folder; false for any other.
  async handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === `/${LOGS_FOLDER}` || path.startsWith(`/${LOGS_FOLDER}/`)) {
      send(res, 404, "not found"); // the logs are never served
    } else if (path === CONFIG_PATH && req.method === "GET") {
      send(res, 200, JSON.stringify({ enabled: true, endpoint: LOG_PATH }), "application/json");
    } else if (path === LOG_PATH && req.method === "POST") {
      await this.post(req, res);
    } else if (path.startsWith("/debug/")) {
      send(res, 404, "not found");
    } else {
      return false;
    }
    return true;
  }

  private async post(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const session = new URL(req.url ?? "/", "http://x").searchParams.get("s");
      if (!validSessionId(session)) throw new Refused(400, "bad session id");
      const lines = wrap(await this.readBody(req), session, req);
      await this.append(session, `${lines.join("\n")}\n`);
      send(res, 204, "");
    } catch (error) {
      const refused = error instanceof Refused ? error : new Refused(500, "could not write");
      send(res, refused.status, refused.message);
      if (!(error instanceof Refused)) console.log(`debug log: ${error}`);
    }
  }

  private async readBody(req: IncomingMessage): Promise<string[]> {
    const type = (req.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (!BODY_TYPES.includes(type)) throw new Refused(415, "send text/plain JSON lines");
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > this.limits.bodyBytes) throw new Refused(413, "body too large");
    const lines = jsonLines(await bodyOf(req, this.limits.bodyBytes));
    if (!lines) throw new Refused(400, "the body must be JSON object lines");
    return lines;
  }

  private async append(session: string, text: string): Promise<void> {
    const bytes = Buffer.byteLength(text);
    await mkdir(this.folder, { recursive: true });
    const name = await this.fileOf(session);
    const size = this.sizes.get(name) ?? (await sizeOf(join(this.folder, name)));
    const total = this.total ?? (await folderBytes(this.folder));
    if (size + bytes > this.limits.sessionBytes) throw new Refused(413, "session log is full");
    if (total + bytes > this.limits.totalBytes) throw new Refused(413, "logs folder is full");
    this.sizes.set(name, size + bytes);
    this.total = total + bytes;
    await appendFile(join(this.folder, name), text);
  }

  // The session's file: the one it has, else a new one named with today's date.
  private async fileOf(session: string): Promise<string> {
    const known = this.files.get(session);
    if (known) return known;
    const suffix = `-${session}.jsonl`;
    const existing = (await readdir(this.folder)).find((name) => name.endsWith(suffix));
    const name = existing ?? `${new Date().toISOString().slice(0, 10)}${suffix}`;
    this.files.set(session, name);
    return name;
  }
}

// Each line of the body as the file keeps it: who, when, and the client's entry.
function wrap(lines: string[], session: string, req: IncomingMessage): string[] {
  const received = new Date().toISOString();
  const from = req.socket.remoteAddress ?? "";
  const forwarded = `${req.headers["x-forwarded-for"] ?? ""}`.slice(0, 100);
  return lines.map((line) =>
    JSON.stringify({
      session,
      received,
      from,
      ...(forwarded ? { forwarded } : {}),
      entry: JSON.parse(line),
    }),
  );
}

async function bodyOf(req: IncomingMessage, limit: number): Promise<string> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += (chunk as Buffer).length;
    if (bytes > limit) throw new Refused(413, "body too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

async function folderBytes(folder: string): Promise<number> {
  const sizes = await Promise.all(
    (await readdir(folder)).map((name) => sizeOf(join(folder, name))),
  );
  return sizes.reduce((a, b) => a + b, 0);
}

function send(res: ServerResponse, status: number, body: string, type = "text/plain"): void {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" }).end(body);
}
