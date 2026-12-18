// Serves a directory with the dev server (static-server.ts) until stopped: how the demo
// sites are served. Debug mode is on only with --debug, never guessed.
// The feedback endpoint (feedback.ts) is on, writing under DIR/feedback/, unless --no-feedback.
// --cors ORIGIN (repeatable) serves DIR as a data host for pages on those origins (CORS as
// the bucket has it; use it with --no-isolation).
// --events FILE answers POST /events as the usage statistics endpoint would, appending
// each batch to FILE (events-stand-in.ts).
// --headers serves a built site (build-site.ts) with the headers its _headers file gives
// each path and the redirects of its _redirects file, as its host does (site-headers.ts,
// site-redirects.ts), instead of isolating every page.
// --upstream URL --upstream-cache DIR stands in for the data host at URL (upstream.ts): a file
// not under DIR is asked of it, the files it keeps for good stored under the cache folder.
// --login NAME=VALUE --login-refused FILE stands in for the login in front of a hosted site
// (login-stand-in.ts): a request without that cookie is sent to a login page on another
// origin and appended to FILE.
// --request-log FILE appends every answer to FILE, one JSON line each with its wall-clock start
// and end in milliseconds (request-log.ts).
// Usage: node src/serve.ts DIR [--port N] [--debug] [--storage] [--no-isolation] [--headers] [--no-feedback] [--cors ORIGIN]... [--events FILE] [--upstream URL --upstream-cache DIR] [--login NAME=VALUE --login-refused FILE] [--request-log FILE]
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseHeaders } from "../../../pages/site/site-headers.ts";
import { LOGS_FOLDER } from "./debug-log.ts";
import { FEEDBACK_FOLDER } from "./feedback.ts";
import { requestLogger } from "./request-log.ts";
import { redirectsOf, resolveUnder, startServer } from "./static-server.ts";
import { Upstream } from "./upstream.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: "string", default: "8141" },
    debug: { type: "boolean", default: false },
    storage: { type: "boolean", default: false },
    "no-isolation": { type: "boolean", default: false },
    headers: { type: "boolean", default: false },
    "no-feedback": { type: "boolean", default: false },
    cors: { type: "string", multiple: true },
    events: { type: "string" },
    login: { type: "string" },
    "login-refused": { type: "string" },
    upstream: { type: "string" },
    "upstream-cache": { type: "string" },
    "request-log": { type: "string" },
  },
});
const [dir] = positionals;
if (
  !dir ||
  Boolean(values.login) !== Boolean(values["login-refused"]) ||
  Boolean(values.upstream) !== Boolean(values["upstream-cache"])
) {
  console.error(
    "usage: serve.ts DIR [--port N] [--debug] [--storage] [--no-isolation] [--headers] [--no-feedback] [--cors ORIGIN]... [--events FILE] [--upstream URL --upstream-cache DIR] [--login NAME=VALUE --login-refused FILE] [--request-log FILE]",
  );
  process.exit(2);
}
const root = resolve(dir);
const siteHeaders = values.headers
  ? {
      siteHeaders: parseHeaders(readFileSync(join(root, "_headers"), "utf8")),
      siteRedirects: redirectsOf(root),
    }
  : {};
const server = await startServer(root, Number(values.port), undefined, {
  isolation: !values["no-isolation"] && !values.headers,
  ...siteHeaders,
  storage: values.storage,
  debug: values.debug ? {} : undefined,
  feedback: values["no-feedback"] ? undefined : {},
  ...(values.cors ? { cors: values.cors } : {}),
  ...(values.events ? { events: resolve(values.events) } : {}),
  ...loginOption(),
  ...upstreamOption(),
  ...(values["request-log"] ? { log: requestLogger(resolve(values["request-log"]), 0) } : {}),
});
function loginOption() {
  const { login: cookie, "login-refused": refused } = values;
  return cookie && refused ? { login: { cookie, refused: resolve(refused) } } : {};
}

// The data host stood in for, its kept files under the cache folder.
function upstreamOption() {
  const { upstream, "upstream-cache": cache } = values;
  if (!upstream || !cache) return {};
  const folder = resolve(cache);
  return { upstream: new Upstream(upstream, (pathname) => resolveUnder(folder, pathname)) };
}

const logs = values.debug ? `; debug logs in ${root}/${LOGS_FOLDER}` : "";
const reports = values["no-feedback"] ? "" : `; feedback reports in ${root}/${FEEDBACK_FOLDER}`;
console.log(`serving ${root} on http://127.0.0.1:${server.port}${logs}${reports}`);
process.on("SIGTERM", () => void server.close().then(() => process.exit(0)));
