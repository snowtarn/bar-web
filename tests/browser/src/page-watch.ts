// Work on a page, watched while it runs (moving.ts): it ends at once when the page crashed or
// closed or one of our local servers died, and soon when nothing moves. What counts as moving:
// the game's frame, a new address answered, a new line in the page's console or on its loading
// screen. Frames drawn do not count, as a page goes on drawing a game that stands still.
// What it saw last, the page's console and a picture are kept when the work is given up.
import { mkdirSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import type { ConsoleMessage, Frame, Page, Response } from "playwright-core";
import { isLoopback } from "./local-network.ts";
import { type Clock, type Limits, type Seen, whileMoving } from "./moving.ts";

// The longest stretch between two steps of a start is the engine's check of the game archive: it
// took up to 7 min in a passing run on a busy machine.
export const STILL_MS = 600_000;
const SERVER_POLL_MS = 2000;
const ANSWER_MS = 10_000; // for a page that may never answer
const CONSOLE_LINES = 300;
const TEXT_LENGTH = 4000;

interface Sample {
  gameFrame: number;
  said: string[];
}

export interface WatchOptions {
  stillMs?: number;
  servers?: string[]; // addresses the page needs: the local ones are watched
  answerMs?: number; // how long a page that was given up may take to show its state
  clock?: Clock;
  tell?: (line: string) => void;
}

// Runs in the page, in each of its frames.
function sampleFrame(): Sample {
  const ui = (globalThis as { ui?: { viewer?: Record<string, { frame?: number }> } }).ui;
  const { units, playback } = ui?.viewer ?? {};
  const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
  return {
    gameFrame: Math.max(units?.frame ?? 0, playback?.frame ?? 0),
    said: ["#status", "#joining", ".load-step", ".load-detail", ".load-error"].flatMap((s) =>
      text(s).split("\n"),
    ),
  };
}

export class PageWatch {
  longestStillMs = 0;
  readonly #page: Page;
  readonly #options: WatchOptions;
  readonly #console: string[] = [];
  readonly #answered = new Set<string>();
  #newLines: string[] = [];
  #samples: Sample[] = [];
  #asked = false; // a sample is on its way
  #sampledAt = performance.now();
  #ended: string | null = null;
  readonly #listening = new Set<string>(); // the servers that answered once
  readonly #servers: NodeJS.Timeout;

  constructor(page: Page, options: WatchOptions = {}) {
    this.#page = page;
    this.#options = options;
    page.on("console", this.#onConsole);
    page.on("response", this.#onResponse);
    page.on("crash", this.#onCrash);
    page.on("close", this.#onClose);
    const servers = (options.servers ?? []).filter(isLoopback);
    this.#checkServers(servers);
    this.#servers = setInterval(() => this.#checkServers(servers), SERVER_POLL_MS);
    this.#servers.unref();
  }

  // The work's result; fails when it stands still, takes longer than limitMs or cannot go on.
  run<T>(work: Promise<T>, limitMs: number): Promise<T> {
    const { stillMs = STILL_MS, clock, tell = console.log } = this.#options;
    const limits: Limits = { stillMs, limitMs };
    const onStill = (ms: number) => {
      this.longestStillMs = Math.max(this.longestStillMs, ms);
    };
    return whileMoving(work, { look: () => this.#look(), limits, clock, tell, onStill });
  }

  stop(): void {
    clearInterval(this.#servers);
    this.#page.off("console", this.#onConsole);
    this.#page.off("response", this.#onResponse);
    this.#page.off("crash", this.#onCrash);
    this.#page.off("close", this.#onClose);
  }

  // Writes <name>.json (why, the page's state and console) and <name>.png into dir.
  async keep(dir: string, name: string, why: string): Promise<void> {
    mkdirSync(dir, { recursive: true });
    const { answerMs = ANSWER_MS } = this.#options;
    const [picture, text] = await Promise.all([
      this.#page
        .screenshot({ path: join(dir, `${name}.png`), timeout: answerMs })
        .then(() => `${name}.png`, firstLine),
      answerWithin(answerMs, this.#page.evaluate(pageText, TEXT_LENGTH)),
    ]);
    const state = {
      why,
      url: this.#page.url(),
      picture,
      text,
      lastAnsweredSecondsAgo: this.#silentSeconds(),
      frames: this.#samples,
      addressesAnswered: this.#answered.size,
      console: this.#console,
    };
    writeFileSync(join(dir, `${name}.json`), `${JSON.stringify(state, null, 1)}\n`);
  }

  #look(): Seen {
    if (this.#ended) throw new Error(this.#ended);
    this.#sample();
    const counts: Seen["counts"] = { "addresses answered": this.#answered.size };
    for (const [i, { gameFrame }] of this.#samples.entries())
      counts[i === 0 ? "game frame" : `game frame in frame ${i}`] = gameFrame;
    const said = [...this.#newLines, ...this.#samples.flatMap((s) => s.said)];
    this.#newLines = [];
    return { counts, said };
  }

  // Asks the page how far it is, one question at a time: a busy page answers late.
  #sample(): void {
    if (this.#asked) return;
    this.#asked = true;
    Promise.all(this.#page.frames().map(sampleOf)).then((samples) => {
      this.#asked = false;
      if (samples.every((s) => s === null)) return;
      this.#samples = samples.map((s) => s ?? { gameFrame: 0, said: [] });
      this.#sampledAt = performance.now();
    });
  }

  #silentSeconds = () => Math.round((performance.now() - this.#sampledAt) / 1000);

  #onConsole = (message: ConsoleMessage) => {
    const line = `[${message.type()}] ${message.text()}`;
    this.#newLines.push(line);
    this.#console.push(line);
    if (this.#console.length > CONSOLE_LINES) this.#console.shift();
  };

  #onResponse = (response: Response) => {
    this.#answered.add(response.url().split("?")[0] as string);
  };

  #onCrash = () => {
    this.#ended ??= "the page crashed";
  };

  #onClose = () => {
    this.#ended ??= "the page or its browser was closed";
  };

  #checkServers(servers: string[]): void {
    for (const server of servers)
      refuses(server).then((refused) => {
        if (!refused) this.#listening.add(server);
        else if (this.#listening.has(server))
          this.#ended ??= `the server at ${new URL(server).origin} is gone`;
      });
  }
}

const sampleOf = (frame: Frame) => frame.evaluate(sampleFrame).catch(() => null);

// biome-ignore lint/performance/useDomNodeTextContent: what a visitor sees, without the scripts
const pageText = (length: number) => document.body?.innerText.slice(0, length) ?? "";

const firstLine = (error: Error) => `none: ${error.message.split("\n")[0]}`;

// The page's answer, or why there is none.
function answerWithin(ms: number, answer: Promise<string>): Promise<string> {
  const late = new Promise<string>((resolve) => {
    setTimeout(resolve, ms, "none: the page does not answer").unref();
  });
  return Promise.race([answer.catch(firstLine), late]);
}

// Whether nothing listens at a local address any more.
export function refuses(address: string): Promise<boolean> {
  const { hostname, port } = new URL(address);
  return new Promise((resolve) => {
    const socket = connect(Number(port) || 80, hostname);
    const answer = (gone: boolean) => {
      socket.destroy();
      resolve(gone);
    };
    socket.setTimeout(ANSWER_MS, () => answer(false));
    socket.once("connect", () => answer(false));
    socket.once("error", (error: NodeJS.ErrnoException) => answer(error.code === "ECONNREFUSED"));
  });
}

const PICTURE_MS = 600_000; // the most a picture may take

// A picture of the page. Playwright's own limit of 30 s is too short for a page that draws by
// software on a busy machine: this one is given up when nothing moves.
export async function takePicture(page: Page, path: string): Promise<void> {
  await whilePageMoves(page, page.screenshot({ path, timeout: 0 }), PICTURE_MS);
}

// Does the work on the page while the page moves (PageWatch.run).
export async function whilePageMoves<T>(
  page: Page,
  work: Promise<T>,
  limitMs: number,
  options?: WatchOptions,
): Promise<T> {
  const watch = new PageWatch(page, options);
  try {
    return await watch.run(work, limitMs);
  } finally {
    watch.stop();
  }
}
