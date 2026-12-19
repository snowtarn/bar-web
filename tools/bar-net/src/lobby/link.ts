// A lobby link: lines in, commands out, over any byte stream (TCP or TLS in Node, a relay's
// WebSocket in Node or in a page), with a PING every 30 s (Chobby sends one after 30 quiet
// seconds), each PONG timed for `onRoundTrip`, and a log of everything sent with the password
// hash left out. The stream is the
// caller's (connection.ts for Node, ../web/relay-link.ts for a page): it feeds received text to
// `received`, says `ended` when it closes, and writes what `send` gives it.

import { type Line, parseLine, redact } from "./protocol.ts";

const PING_EVERY_MS = 30_000;
const PING_CHECK_MS = 5_000;

export class LineQueue {
  readonly #lines: string[] = [];
  readonly #waiters: ((line: string | undefined) => void)[] = [];
  #partial = "";
  #closed = false;

  // Its lines' observer, told each line as it arrives (before anyone reads it).
  onLine: ((line: string) => void) | null = null;

  push(chunk: string): void {
    const parts = (this.#partial + chunk).split("\n");
    this.#partial = parts.pop() ?? "";
    for (const part of parts) {
      this.onLine?.(part);
      this.#deliver(part);
    }
  }

  close(): void {
    this.#closed = true;
    for (const waiter of this.#waiters.splice(0)) waiter(undefined);
  }

  // The next line, or undefined once closed and drained.
  next(): Promise<string | undefined> {
    const line = this.#lines.shift();
    if (line !== undefined) return Promise.resolve(line);
    if (this.#closed) return Promise.resolve(undefined);
    return new Promise((resolve) => this.#waiters.push(resolve));
  }

  #deliver(line: string): void {
    const waiter = this.#waiters.shift();
    if (waiter) waiter(line);
    else this.#lines.push(line);
  }
}

/** The byte stream under a link: what it writes, and how it is ended. */
export interface LinkStream {
  write(text: string): void;
  end(): void;
}

export class LineLink {
  readonly #stream: LinkStream;
  readonly #queue = new LineQueue();
  readonly #log: (message: string) => void;
  readonly #pinger: ReturnType<typeof setInterval>;
  #lastPing = Date.now();
  readonly #pingsOut: number[] = []; // the PINGs' send times: TCP answers them in order
  // Told each PING's round trip in milliseconds, PING sent to PONG read.
  onRoundTrip: ((ms: number) => void) | null = null;
  bytesSent = 0;
  bytesReceived = 0;

  constructor(stream: LinkStream, log: (message: string) => void) {
    this.#stream = stream;
    this.#log = log;
    this.#pinger = setInterval(() => this.#pingIfDue(), PING_CHECK_MS);
    this.#queue.onLine = (line) => this.#pong(line);
  }

  // The stream's side: text it received (`bytes` long on the wire), and its end.
  received(text: string, bytes: number): void {
    this.bytesReceived += bytes;
    this.#queue.push(text);
  }

  ended(): void {
    clearInterval(this.#pinger);
    this.#queue.close();
  }

  // The next line from the lobby, or undefined once the stream has ended.
  async next(): Promise<Line | undefined> {
    const line = await this.#queue.next();
    return line === undefined ? undefined : parseLine(line);
  }

  send(command: string): void {
    if (command === "PING") this.#pingsOut.push(performance.now());
    this.#log(`> ${redact(command)}`);
    this.#stream.write(`${command}\n`);
    this.bytesSent += command.length + 1;
  }

  close(): void {
    clearInterval(this.#pinger);
    this.#stream.end();
  }

  #pingIfDue(): void {
    const now = Date.now();
    if (now - this.#lastPing < PING_EVERY_MS) return;
    this.#lastPing = now;
    this.send("PING");
  }

  #pong(line: string): void {
    if (line.trim() !== "PONG") return;
    const sentAt = this.#pingsOut.shift();
    if (sentAt !== undefined) this.onRoundTrip?.(performance.now() - sentAt);
  }
}
