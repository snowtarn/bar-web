// BAR's public replay service, asked politely: one request at a time with a pause
// after each, no user agent of our own (the runtime's generic one), and on an error a
// growing pause (or the server's Retry-After) before a few more attempts. Three
// questions: the newest replays (one list request, or a later page of the list), one
// replay's details, one replay file from the storage BAR's replay site downloads from.

/** A player or spectator as BAR's details name them, with the account id where given. */
export interface Person {
  name: string;
  userId?: number;
}

export const BAR_API = "https://api.bar-rts.com";
export const BAR_DEMOS =
  "https://storage.uk.cloud.ovh.net/v1/AUTH_10286efc0d334efd917d476d7183232e/BAR/demos";
/** The most a replay file may have: a longer answer is cut off, not held in memory. */
export const MAX_REPLAY_BYTES = 256 * 2 ** 20;
/** The most the list answers at once. */
export const LIST_LIMIT = 250;

/** A replay as the list names it. */
export interface ListedReplay {
  id: string;
  startTime: string;
  durationMs: number;
  Map: { fileName: string; scriptName: string };
  AllyTeams: { Players: { name: string }[]; AIs: unknown[] }[];
}

/** A replay's details: what fetching and the mirror read of them. */
export interface ReplayDetails {
  id: string;
  fileName: string;
  engineVersion: string;
  gameVersion: string;
  durationMs?: number;
  startTime?: string;
  Map?: { scriptName: string };
  /** The players and spectators, with BAR's account ids (exclusions.ts). */
  AllyTeams?: { Players?: Person[] }[];
  Spectators?: Person[];
}

/** Everyone in a game as its details name them: players, then spectators. */
export const peopleOf = (d: ReplayDetails): Person[] => [
  ...(d.AllyTeams ?? []).flatMap((t) => t.Players ?? []),
  ...(d.Spectators ?? []),
];

export interface ReplayService {
  newest(): Promise<ListedReplay[]>;
  /** null: the service does not know the replay. */
  details(id: string): Promise<ReplayDetails | null>;
  file(fileName: string): Promise<Uint8Array>;
}

/**
 * Whether a file name from BAR's service is safe as a local file's name and a bucket key's
 * last part: no folder, not hidden, no "..", no control character. The one check of the
 * names this client hands on (a replay's file, a map's file).
 */
export function isPlainFileName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    name.length <= 255 &&
    !name.startsWith(".") &&
    !name.includes("..") &&
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
    !/[/\\\x00-\x1f]/.test(name)
  );
}

export interface Politeness {
  pauseMs: number;
  attempts: number;
  backoffMs: number;
}

export const POLITE: Politeness = { pauseMs: 1500, attempts: 4, backoffMs: 30_000 };

type Fetch = (url: string) => Promise<Response>;
type Sleep = (ms: number) => Promise<void>;

export interface ServiceOptions {
  fetchFn?: Fetch;
  sleep?: Sleep;
  polite?: Politeness;
  maxFileBytes?: number;
}

const sleepFor: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const RETRIED = (status: number) => status === 429 || status >= 500;

/** The body of `response`, or an error once it passes `max` bytes (declared or sent). */
export async function cappedBody(
  response: Response,
  max: number,
  what: string,
): Promise<Uint8Array> {
  const tooLong = () => new Error(`${what}: more than ${max} bytes`);
  if (Number(response.headers.get("content-length") ?? 0) > max) throw tooLong();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > max) throw tooLong();
    chunks.push(chunk);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.length;
  }
  return body;
}

/** How long to wait before attempt `n + 1` (n from 1): Retry-After in seconds, else doubling. */
export function backoff(n: number, base: number, retryAfter: string | null): number {
  const seconds = Number(retryAfter);
  if (retryAfter && Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  return base * 2 ** (n - 1);
}

export class HttpReplayService implements ReplayService {
  /** Requests made, for the run's report. */
  requests = 0;
  private readonly api: string;
  private readonly demos: string;
  private readonly fetchFn: Fetch;
  private readonly sleep: Sleep;
  private readonly polite: Politeness;
  private readonly maxFileBytes: number;

  constructor(
    api = BAR_API,
    demos = BAR_DEMOS,
    {
      fetchFn = (url) => fetch(url),
      sleep = sleepFor,
      polite = POLITE,
      maxFileBytes = MAX_REPLAY_BYTES,
    }: ServiceOptions = {},
  ) {
    this.api = api;
    this.demos = demos;
    this.fetchFn = fetchFn;
    this.sleep = sleep;
    this.polite = polite;
    this.maxFileBytes = maxFileBytes;
  }

  newest(): Promise<ListedReplay[]> {
    return this.page(1);
  }

  /** Page `n` (from 1) of the list, newest first: games without bots that ended normally. */
  async page(n: number): Promise<ListedReplay[]> {
    const query = new URLSearchParams({
      limit: String(LIST_LIMIT),
      page: String(n),
      hasBots: "false",
      endedNormally: "true",
    });
    const answer = await this.get(`${this.api}/replays?${query}`);
    const listed = ((await answer?.json()) as { data?: ListedReplay[] } | null)?.data ?? [];
    return listed.filter((r) => isPlainFileName(r.Map?.fileName));
  }

  async details(id: string): Promise<ReplayDetails | null> {
    const answer = await this.get(`${this.api}/replays/${id}`);
    if (!answer) return null;
    const details = (await answer.json()) as ReplayDetails;
    if (!isPlainFileName(details.fileName))
      throw new Error(
        `replay ${id}: BAR's file name ${JSON.stringify(details.fileName)} is not plain`,
      );
    return details;
  }

  async file(fileName: string): Promise<Uint8Array> {
    const answer = await this.get(`${this.demos}/${encodeURIComponent(fileName)}`);
    if (!answer) throw new Error(`${fileName}: not in BAR's replay storage`);
    const body = await cappedBody(answer, this.maxFileBytes, fileName);
    if (body[0] !== 0x1f || body[1] !== 0x8b) throw new Error(`${fileName}: not a replay file`);
    return body;
  }

  // One GET, with the pause after it; null for a 404; retried on 429, 5xx and network errors.
  private async get(url: string): Promise<Response | null> {
    for (let n = 1; ; n++) {
      this.requests++;
      const outcome = await this.fetchFn(url).then(
        (response) => ({ response, error: null }),
        (error: unknown) => ({ response: null, error }),
      );
      await this.sleep(this.polite.pauseMs);
      const { response, error } = outcome;
      if (response?.ok) return response;
      if (response?.status === 404) return null;
      const why = response ? `HTTP ${response.status}` : String(error);
      if ((response && !RETRIED(response.status)) || n >= this.polite.attempts)
        throw new Error(`BAR's replay service: ${why} (${n} attempts)`);
      await this.sleep(
        backoff(n, this.polite.backoffMs, response?.headers.get("retry-after") ?? null),
      );
    }
  }
}
