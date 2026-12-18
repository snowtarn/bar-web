// Whether a host's cache keeps encodings apart: an object stored with
// Content-Encoding br must reach every client that accepts Brotli as stored,
// whatever another client asked for first, and a client without Brotli must
// get bytes it can read. Each order is tried on a fresh cache key (a query the
// storage ignores), so the check needs nothing purged and changes nothing.
// With --negotiated, the objects are a site's files, which its host compresses for each
// request (no stored encoding): a client that asks for no encoding gets none, and one
// that asks as a browser does gets one it named (a body under 1 KiB may stay as it is),
// in either order.
// CHECK_SITE_HEADERS (a JSON object, from the environment): a login sent with every request.
// Usage: node src/encoding-check.ts [--negotiated] URL...
import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import { extraHeaders } from "./origins.ts";

export interface Answer {
  status: number;
  encoding: string | null;
  bytes: number;
}

export type Get = (url: string, acceptEncoding: string | null) => Promise<Answer>;

const BROTLI = "gzip, deflate, br, zstd"; // as a browser asks
const KEY_PARAM = "encoding-check";

// One GET, its body counted as it arrives (nothing decoded); `login` sent with it.
export const rawGetter =
  (login: Record<string, string> = {}): Get =>
  (url, acceptEncoding) =>
    new Promise((resolve, reject) => {
      const get = url.startsWith("https:") ? httpsGet : httpGet;
      const headers = {
        ...login,
        ...(acceptEncoding ? { "accept-encoding": acceptEncoding } : {}),
      };
      get(url, { headers }, (res) => {
        let bytes = 0;
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            encoding: (res.headers["content-encoding"] as string | undefined) ?? null,
            bytes,
          }),
        );
        res.on("error", reject);
      }).on("error", reject);
    });

function freshKey(url: string): string {
  const u = new URL(url);
  u.searchParams.set(KEY_PARAM, Math.random().toString(36).slice(2));
  return u.href;
}

// A browser's request (it offers zstd too) is answered with zstd, or none, for an object that
// is stored plain and compressed by the edge for each client (the lists and indexes).
const NOT_STORED_HINT =
  " (an object the edge compresses itself, stored without Content-Encoding, is checked with --negotiated)";

const shown = (a: Answer) => `${a.status} ${a.encoding ?? "identity"} ${a.bytes} B`;

const rawGet: Get = rawGetter();

// The problems with one object: each order on its own fresh key.
export async function encodingProblems(url: string, get: Get = rawGet): Promise<string[]> {
  const first = freshKey(url);
  const brFirst = await get(first, BROTLI);
  const plainAfter = await get(first, null);
  const second = freshKey(url);
  const plainFirst = await get(second, null);
  const brAfter = await get(second, BROTLI);
  const problems: string[] = [];
  if (brFirst.encoding !== "br")
    problems.push(
      `${url}: a Brotli request got ${shown(brFirst)}, not the stored Brotli bytes${NOT_STORED_HINT}`,
    );
  if (brAfter.encoding !== brFirst.encoding || brAfter.bytes !== brFirst.bytes)
    problems.push(
      `${url}: a request without Brotli changed what a Brotli request gets (${shown(brFirst)}, after it ${shown(brAfter)})`,
    );
  for (const plain of [plainAfter, plainFirst])
    if (plain.encoding === "br")
      problems.push(`${url}: a request without Brotli got Brotli bytes (${shown(plain)})`);
  return problems;
}

const OFFERED = BROTLI.split(", ");
// Hosts leave bodies this small uncompressed: compressing them gains nothing.
const SMALL_BYTES = 1024;
// Pictures are compressed in their own format, so hosts send them as they are.
const PICTURE = /\.(jpe?g|png|webp|avif)$/i;
const sentAsIs = (url: string) => PICTURE.test(new URL(url).pathname);

// The problems with a site file the host compresses for each request: each order on its
// own fresh key.
export async function negotiatedProblems(url: string, get: Get = rawGet): Promise<string[]> {
  const answers = [];
  for (const order of [
    [BROTLI, null],
    [null, BROTLI],
  ]) {
    const key = freshKey(url);
    for (const accept of order) answers.push({ accept, answer: await get(key, accept) });
  }
  const problems: string[] = [];
  for (const { accept, answer } of answers) {
    if (answer.status !== 200) problems.push(`${url}: ${shown(answer)}`);
    else if (accept === null && answer.encoding !== null)
      problems.push(`${url}: a request without an encoding got ${shown(answer)}`);
    else if (
      accept !== null &&
      !OFFERED.includes(answer.encoding ?? "") &&
      answer.bytes >= SMALL_BYTES &&
      !sentAsIs(url)
    )
      problems.push(`${url}: a browser's request got ${shown(answer)}, not compressed`);
  }
  return problems;
}

if (import.meta.main) {
  const negotiated = process.argv[2] === "--negotiated";
  const urls = process.argv.slice(negotiated ? 3 : 2);
  if (urls.length === 0) throw new Error("usage: encoding-check.ts [--negotiated] URL...");
  const get = rawGetter(extraHeaders(process.env.CHECK_SITE_HEADERS) ?? {});
  const check = negotiated ? negotiatedProblems : encodingProblems;
  const problems = (await Promise.all(urls.map((u) => check(u, get)))).flat();
  for (const p of problems) console.error(p);
  console.log(
    problems.length === 0
      ? `ok: ${urls.length} object(s)`
      : `FAILED: ${problems.length} problem(s)`,
  );
  process.exitCode = problems.length === 0 ? 0 : 1;
}
