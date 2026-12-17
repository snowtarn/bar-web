// The check's collector of policy violations (src/policy-violations.ts) in a real browser:
// it sees the page's, its worker's and that worker's own worker's (as the engine's threads
// are started), each under its own policy.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { launchHeadless } from "../src/browser.ts";
import { PolicyViolations } from "../src/policy-violations.ts";

const POLICY = "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'";
const tryFetch = (name: string) => `fetch("https://elsewhere.example/${name}").catch(() => {});`;

const FILES: Record<string, string> = {
  "/": '<!doctype html><script type="module" src="/page.mjs"></script>',
  "/page.mjs": `${tryFetch("page")} new Worker("/worker.mjs", { type: "module" });`,
  "/worker.mjs": `${tryFetch("worker")} new Worker("/thread.mjs", { type: "module" });`,
  "/thread.mjs": `${tryFetch("thread")} postMessage("done");`,
};

// Serves FILES, each under POLICY; resolves to the server's address.
async function serve(): Promise<{ server: Server; origin: string }> {
  const server = createServer((req, res) => {
    const body = FILES[req.url ?? ""];
    if (body === undefined) return void res.writeHead(404).end();
    const type = req.url === "/" ? "text/html" : "text/javascript";
    res.writeHead(200, { "content-type": type, "content-security-policy": POLICY }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

test("the page's violations and its workers' are all collected", async () => {
  const { server, origin } = await serve();
  const session = await launchHeadless();
  try {
    const { page } = session;
    const violations = await PolicyViolations.watch(page);
    await page.goto(`${origin}/`);
    const blocked = (name: string) => `connect-src blocked https://elsewhere.example/${name}`;
    const all = () =>
      ["page", "worker", "thread"].every((n) => violations.seen.join().includes(blocked(n)));
    for (let i = 0; i < 50 && !all(); i++) await page.waitForTimeout(100);
    assert.ok(all(), violations.seen.join("\n"));
  } finally {
    await session.close();
    server.close();
  }
});
