// Checks a built site, in its folder or on its host, from its entry pages: every file a
// page, a stylesheet, a script or the web manifest names is there; every file whose name
// carries its content's hash is kept for good (immutable) and every other one is asked
// again (no-cache); a made-up hashed name in each folder of hashed files is answered as
// missing and never kept for good; and, in a folder, no file is there that nothing reaches.
// Every file's served content type (a host's, or the header file's where it names one) must be
// its rule's (pages/site/file-rules.ts).
// With --encodings (a host only), each file reached is also asked for with and without
// compression (encoding-check.ts): the host must compress it for each request.
// A host's request is asked again after a server error or a failed connection (fetchRetrying).
// Usage: node src/site-references.ts <site dir | https origin> [--encodings]
//   CHECK_SITE_HEADERS (a JSON object, from the environment): a login sent to the host.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { basename, dirname, join as joinPosix, normalize } from "node:path/posix";
import { FILE_RULES, mediaType, ruleOf } from "../../../pages/site/file-rules.ts";
import { localLinks, moduleScripts } from "../../../pages/site/page-html.ts";
import { isHashed } from "../../../pages/site/site-hash.ts";
import { headersFor, parseHeaders } from "../../../pages/site/site-headers.ts";
import {
  EMBED_MODULE,
  OPTIONAL_PAGES,
  pageAt,
  SITE_PAGES,
} from "../../../pages/site/site-layout.ts";
import { negotiatedProblems, rawGetter } from "./encoding-check.ts";
import { extraHeaders } from "./origins.ts";
import { inParallel } from "./parallel.ts";

// A host is asked this many things at once (a check from far away is mostly waiting).
const REQUESTS_AT_ONCE = 8;

// Where the crawl starts: the pages every site has, which a visitor opens by address, and what
// the pages ask for by an absolute path (a site's other pages are named by its site.json).
export const ENTRY_POINTS = [
  ...Object.entries(SITE_PAGES)
    .filter(([name]) => !OPTIONAL_PAGES.includes(name as keyof typeof SITE_PAGES))
    .map(([, page]) => page.file),
  EMBED_MODULE.file,
  "site.json",
  "debug/config.json",
];

// The address a host serves a site path at: a page at its address (replays/watch.html at
// /replays/watch, site-layout.ts), a folder's index.html at the folder.
export function addressOf(path: string): string {
  if (path.endsWith(".html") && basename(path) !== "index.html")
    return `/${path.slice(0, -".html".length)}`;
  return `/${path}`.replace(/\/index\.html$/, "/");
}

export interface Answer {
  bytes: Uint8Array;
  cacheControl: string;
  contentType?: string; // what it is served as, where known
  url?: string; // where a host answered it from (after a redirect)
}

// A site's files by site path: null when it has none.
export type Reader = (path: string) => Promise<Answer | null>;

const JS_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g;
const JS_WORKER = /new URL\(\s*["'](\.{1,2}\/[^"']+)["']\s*,\s*import\.meta\.url/g;
// A hashed file's name as a string (a list the build handed over), relative to some page.
// (A page's links to the other pages come from site.json's addresses, and every page is an
// entry point.)
const HASHED_EXTENSIONS = Object.entries(FILE_RULES)
  .filter(([, rule]) => rule.cache === "hashed")
  .map(([ext]) => ext.slice(1));
const JS_NAMED = new RegExp(
  `["']((?:\\.{1,2}/)*[\\w./-]*-[A-Z2-7]{8}\\.(?:${HASHED_EXTENSIONS.join("|")}))["']`,
  "g",
);
// A page's link preview picture (pages/site/link-preview.ts): an absolute address on the site.
const PREVIEW_IMAGE = /<meta property="og:image" content="([^"]+)">/g;
const CSS_URL = /url\(\s*["']?(?!data:)([^"')]+)["']?\s*\)|@import\s+["']([^"']+)["']/g;

const matches = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].map((m) => (m[1] ?? m[2]) as string);

// The files `path` names, each as one or more site paths it may mean (the first that
// exists counts): relative to the file itself, or, for a hashed name in a script, to any
// entry page (the landing page's list of the watch page's code is relative to that page).
export function referencesOf(path: string, text: string): string[][] {
  const at = (ref: string, base = path) => {
    const file = ref.split(/[?#]/)[0] ?? "";
    return file.startsWith("/")
      ? normalize(file.slice(1))
      : normalize(joinPosix(dirname(base), file));
  };
  if (path.endsWith(".html")) {
    const scripts = moduleScripts(text).flatMap((s) => (s.src ? [s.src] : []));
    const previews = matches(text, PREVIEW_IMAGE).map((ref) => new URL(ref).pathname);
    return [...scripts, ...localLinks(text).map((l) => l.href), ...previews].map((ref) => [
      at(ref),
    ]);
  }
  if (path.endsWith(".css")) return matches(text, CSS_URL).map((ref) => [at(ref)]);
  if (path === "site.json") return siteJsonReferences(JSON.parse(text));
  if (/^engine\/[^/]+\/manifest\.json$/.test(path))
    return engineReferences(JSON.parse(text)).map((ref) => [at(ref)]);
  if (path.endsWith(".webmanifest"))
    return (JSON.parse(text).icons ?? []).map((icon: { src: string }) => [at(icon.src)]);
  if (!/\.m?js$/.test(path)) return [];
  const direct = [...matches(text, JS_IMPORT), ...matches(text, JS_WORKER)];
  const named = matches(text, JS_NAMED).filter((ref) => !direct.includes(ref));
  return [
    ...direct.map((ref) => [at(ref)]),
    ...named.map((ref) => [at(ref), ...ENTRY_POINTS.map((page) => at(ref, page))]),
  ];
}

// What a site's engine manifest names on the site: the script and the pack of the engine's files.
const engineReferences = ({ engine, pack }: { engine: string; pack?: { url: string } }) =>
  pack ? [engine, pack.url] : [engine];

// What a site.json names: each engine's manifest and the site's pages (by their address).
function siteJsonReferences(site: {
  engine?: { versions?: { manifest?: string }[] };
  pages?: object;
}) {
  const manifests = (site.engine?.versions ?? []).flatMap(({ manifest }) =>
    manifest ? [[manifest.replace(/^\//, "")]] : [],
  );
  const pages = Object.values(site.pages ?? {}).flatMap((address) => {
    const page = typeof address === "string" ? pageAt(address) : undefined;
    return page ? [[page.file]] : [];
  });
  return [...manifests, ...pages];
}

// The cache problem of a file, if any.
export function cacheProblem(path: string, cacheControl: string): string | null {
  const immutable = /\bimmutable\b/.test(cacheControl) && /max-age=\d{7,}/.test(cacheControl);
  if (isHashed(path) && !immutable)
    return `hashed but not kept for good: /${path} (${cacheControl})`;
  if (!isHashed(path) && !/\bno-cache\b/.test(cacheControl))
    return `not hashed but not asked again: /${path} (${cacheControl})`;
  return null;
}

// The content type problem of a file, if any: it must be served as its rule says.
export function typeProblem(path: string, contentType: string): string | null {
  const rule = ruleOf(path);
  if (!rule) return `no rule for /${path} (pages/site/file-rules.ts)`;
  if (mediaType(contentType) === mediaType(rule.type)) return null;
  return `served as ${contentType || "nothing"}, not ${rule.type}: /${path}`;
}

// Follows every reference from the entry points; returns the problems and the files reached.
async function crawl(read: Reader, entries = ENTRY_POINTS) {
  const problems: string[] = [];
  const reached = new Map<string, string | undefined>(); // site path -> the host's address
  const texts = new TextDecoder();
  const asked = new Map<string, Promise<Answer | null>>(); // each path is asked once
  const ask = (path: string) => {
    if (!asked.has(path)) asked.set(path, read(path));
    return asked.get(path) as Promise<Answer | null>;
  };
  // The first of the candidates the site has: its references (none when it was reached before).
  const visit = async (candidates: string[]): Promise<string[][]> => {
    for (const path of candidates) {
      const answer = await ask(path);
      if (reached.has(path)) return [];
      if (!answer) continue;
      reached.set(path, answer.url);
      const problem = cacheProblem(path, answer.cacheControl);
      if (problem) problems.push(problem);
      const type = answer.contentType === undefined ? null : typeProblem(path, answer.contentType);
      if (type) problems.push(type);
      return referencesOf(path, texts.decode(answer.bytes));
    }
    problems.push(`missing: /${candidates[0]}`);
    return [];
  };
  // Level by level, each level's files asked side by side.
  let level = entries.map((e) => [e]);
  while (level.length > 0) level = (await inParallel(level, REQUESTS_AT_ONCE, visit)).flat();
  return { problems, reached };
}

function* filesUnder(root: string, dir = ""): Generator<string> {
  for (const name of readdirSync(join(root, dir))) {
    const path = dir ? `${dir}/${name}` : name;
    if (statSync(join(root, path)).isDirectory()) yield* filesUnder(root, path);
    else yield path;
  }
}

// A made-up hashed name in each folder that holds hashed files (a chunk of another version,
// say): it must be answered as missing (the folder's rule keeps the 404 for good, which is
// harmless: a hashed name never comes to mean another file).
export function absentNames(reached: Iterable<string>): string[] {
  const folders = new Set([...reached].filter(isHashed).map((p) => p.slice(0, p.lastIndexOf("/"))));
  return [...folders].sort().map((folder) => `${folder}/absent-AAAAAAAA.mjs`);
}

// The problem of a missing file's answer on a host, if any.
export function absentProblem(path: string, status: number): string | null {
  return status === 404 ? null : `a missing file answers ${status}: /${path}`;
}

// Files nothing on the site names: the host's header and redirect rules, and the files
// crawlers ask for by their well-known addresses.
const UNLINKED_FILES = new Set(["_headers", "_redirects", "robots.txt", "sitemap.xml"]);

// The link preview's card (pages/site/link-preview.ts): every site serves the same build, but
// only a site with a public origin names it.
const LINK_CARD = /^code\/ui\/link-card-[A-Z2-7]{8}\.jpg$/;

const unlinked = (path: string) => UNLINKED_FILES.has(path) || LINK_CARD.test(path);

// A built site in a folder, answered with the headers its _headers file gives.
function folderReader(root: string): Reader {
  const rules = parseHeaders(readFileSync(join(root, "_headers"), "utf8"));
  return async (path) => {
    const file = join(root, path);
    if (!existsSync(file) || statSync(file).isDirectory()) return null;
    const headers = headersFor(rules, addressOf(path));
    return {
      bytes: readFileSync(file),
      cacheControl: headers["cache-control"] ?? "",
      ...(headers["content-type"] === undefined ? {} : { contentType: headers["content-type"] }),
    };
  };
}

// A host's answer, asked again up to `retries` times after a server error (5xx) or a failed
// connection, with a short wait between (a single 500 from a preview host failed a deploy whose
// later requests all answered 200); never after any other answer. Each retry is logged.
export async function fetchRetrying(
  url: URL | string,
  init: RequestInit = {},
  { retries = 2, waitMs = 500, fetchFn = globalThis.fetch, log = console.error } = {},
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let why: string;
    try {
      const response = await fetchFn(url, init);
      if (response.status < 500 || attempt >= retries) return response;
      why = `HTTP ${response.status}`;
    } catch (error) {
      if (attempt >= retries) throw error;
      why = error instanceof Error ? error.message : String(error);
    }
    log(`${url}: ${why}; asking again (${attempt + 1} of ${retries})`);
    await new Promise((resolve) => setTimeout(resolve, waitMs * (attempt + 1)));
  }
}

// A hosted site; `login` sent with every request (all of them go to the site's origin).
function hostReader(origin: string, login: Record<string, string> = {}): Reader {
  return async (path) => {
    const url = new URL(addressOf(path), origin);
    const response = await fetchRetrying(url, { headers: { ...login, "accept-encoding": "br" } });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return {
      bytes,
      cacheControl: response.headers.get("cache-control") ?? "",
      contentType: response.headers.get("content-type") ?? "",
      url: response.url,
    };
  };
}

// The code of the contribute page on a site without the page: every site serves the same build.
function codeWithoutPage(root: string): string[] {
  const folder = "code/contribute";
  const without = !existsSync(join(root, SITE_PAGES.contribute.file));
  return without && existsSync(join(root, folder)) ? [...filesUnder(root, folder)] : [];
}

// The problems of a built site in a folder: the crawl's, and files nothing reaches.
export async function checkFolder(root: string): Promise<string[]> {
  const entries = [...ENTRY_POINTS, ...codeWithoutPage(root)];
  const { problems, reached } = await crawl(folderReader(root), entries);
  for (const path of filesUnder(root))
    if (!reached.has(path) && !unlinked(path)) problems.push(`reached by nothing: /${path}`);
  return problems;
}

// The problems of made-up names on a host: each must answer 404.
async function absentOnHost(origin: string, login: Record<string, string>, paths: string[]) {
  const problems: string[] = [];
  await inParallel(paths, REQUESTS_AT_ONCE, async (path) => {
    const response = await fetchRetrying(new URL(`/${path}`, origin), { headers: login });
    const problem = absentProblem(path, response.status);
    if (problem) problems.push(problem);
  });
  return problems;
}

// The problems of a hosted site: the crawl's, and, with `encodings`, each file's encoding.
async function checkHost(origin: string, login: Record<string, string>, encodings: boolean) {
  const { problems, reached } = await crawl(hostReader(origin, login));
  problems.push(...(await absentOnHost(origin, login, absentNames(reached.keys()))));
  if (encodings)
    for (const found of await inParallel([...reached.values()], REQUESTS_AT_ONCE, (url) =>
      url ? negotiatedProblems(url, rawGetter(login)) : Promise.resolve([]),
    ))
      problems.push(...found);
  return problems;
}

if (import.meta.main) {
  const [site, flag] = process.argv.slice(2);
  if (!site) throw new Error("usage: site-references.ts <site dir | https origin> [--encodings]");
  const login = extraHeaders(process.env.CHECK_SITE_HEADERS) ?? {};
  const problems = /^https?:/.test(site)
    ? await checkHost(new URL(site).origin, login, flag === "--encodings")
    : await checkFolder(site);
  for (const p of problems) console.error(p);
  console.log(
    problems.length === 0 ? `ok: ${site}` : `FAILED: ${problems.length} problem(s) in ${site}`,
  );
  process.exitCode = problems.length === 0 ? 0 : 1;
}
