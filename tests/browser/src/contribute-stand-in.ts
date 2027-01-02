// The site's calls for recording replays in a visitor's browser (pages/contribute/api.mjs) and the
// storage that takes the recordings, as the hosted ones answer: a queue of games, one claimed at a
// time, a link good for one file of one size and hash, and a game finished only once it is there.
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const CONTRIBUTE_API = "/api/contribute";

export interface OfferedGame {
  id: string;
  file: string; // the replay file's name
  path: string; // where it is on this machine
  map: string;
  game: string;
  engine: string;
  players: number;
  minutes: number;
}

interface Answer {
  status?: number;
  error?: string;
  [field: string]: unknown;
}

const TOKEN = "t".repeat(64);
const MOST_BYTES = 256 << 20;
const gone = { status: 409, error: "gone" };

async function bodyOf(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  return Buffer.concat(parts);
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export class ContributeStandIn {
  readonly calls: string[] = []; // each call, a finish with its state and reason
  readonly claimed: Record<string, unknown>[] = []; // what each claim asked for
  readonly recordings: Buffer[] = []; // the packages of the finished games
  readonly games: OfferedGame[];
  refuseClaims: Answer | null = null; // every claim's answer, while set
  trial = true;
  private readonly storage: Server;
  private claim: { id: string; game: OfferedGame; link?: string; upload?: Buffer } | null = null;

  constructor(games: OfferedGame[]) {
    this.games = games;
    this.storage = createServer((req, res) => void this.store(req, res));
  }

  // Starts the storage and answers its origin.
  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.storage.listen(0, "127.0.0.1", resolve));
    this.storage.unref();
    return `http://127.0.0.1:${(this.storage.address() as AddressInfo).port}`;
  }

  close(): void {
    this.storage.close();
    this.storage.closeAllConnections();
  }

  // Answers the request if it is one of these calls.
  async handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (!path.startsWith(`${CONTRIBUTE_API}/`)) return false;
    const call = path.slice(CONTRIBUTE_API.length + 1);
    if (call.startsWith("games/")) this.replayFile(req, res);
    else await this.answer(call, req, res);
    return true;
  }

  private async answer(call: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = req.method === "POST" ? JSON.parse((await bodyOf(req)).toString()) : {};
    const known = ["status", "join"].includes(call) || this.hasToken(req);
    const { status = 200, ...answer } = known
      ? this.answerTo(call, body)
      : { status: 401, error: "unknown" };
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: status === 200, ...answer }));
  }

  private hasToken = (req: IncomingMessage) => req.headers.authorization === `Bearer ${TOKEN}`;

  private answerTo(call: string, body: Record<string, unknown>): Answer {
    if (call === "status") return this.status();
    this.calls.push([call, body.state, body.reason].filter(Boolean).join(" "));
    if (call === "join") return { token: TOKEN, contributor: { trialsLeft: 3 } };
    if (call === "claim") return this.give(body);
    if (body.claim !== this.claim?.id) return gone;
    if (call === "link") return this.link(body.size as number, body.sha256 as string);
    if (call === "finish") return this.finish(body.state as string);
    if (call === "return") this.claim = null;
    return {};
  }

  private status(): Answer {
    const waiting = this.games.length;
    return { open: true, version: null, waiting, working: 3, contributed: 128 };
  }

  private give(wanted: Record<string, unknown>): Answer {
    this.claimed.push(wanted);
    if (this.refuseClaims) return this.refuseClaims;
    const game = this.claim?.game ?? this.games[0];
    if (!game) return { game: null, askAgainSeconds: 300 };
    this.claim ??= { id: randomUUID(), game };
    const { path: _path, ...told } = game;
    const given = { ...told, claim: this.claim.id, trial: this.trial, mostBytes: MOST_BYTES };
    return { renewSeconds: 120, game: given };
  }

  private link(size: number, hash: string): Answer {
    const { port } = this.storage.address() as AddressInfo;
    const claim = this.claim as NonNullable<typeof this.claim>;
    claim.link = `${size}-${hash}`;
    return {
      url: `http://127.0.0.1:${port}/${claim.link}`,
      headers: { "content-type": "application/octet-stream" },
    };
  }

  private finish(state: string): Answer {
    if (state === "done") {
      if (!this.claim?.upload) return { status: 422, error: "not_uploaded" };
      this.recordings.push(this.claim.upload);
      this.games.shift();
    }
    this.claim = null;
    return { contributor: { trialsLeft: 2 } };
  }

  private replayFile(req: IncomingMessage, res: ServerResponse): void {
    if (!this.hasToken(req) || !this.claim) {
      res.writeHead(409, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "gone" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/octet-stream" });
    createReadStream(this.claim.game.path).pipe(res);
  }

  // One PUT by a link: exactly the file the link was made for.
  private async store(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const cors = {
      "access-control-allow-origin": req.headers.origin ?? "",
      "access-control-allow-methods": "PUT",
      "access-control-allow-headers": "content-type",
    };
    if (req.method === "OPTIONS") return void res.writeHead(204, cors).end();
    const bytes = await bodyOf(req);
    const good = req.method === "PUT" && this.claim?.link === `${bytes.length}-${sha256(bytes)}`;
    if (good && this.claim) this.claim.upload = bytes;
    res.writeHead(good && req.url === `/${this.claim?.link}` ? 200 : 403, cors).end();
  }
}
