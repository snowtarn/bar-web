import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { FEEDBACK_FOLDER, type FeedbackLimits, fileText } from "./feedback.ts";
import { tempDir, withServer } from "./testing.ts";

interface Site {
  base: string;
  root: string;
  clock: { time: number };
}

async function withFeedback(
  fn: (site: Site) => Promise<void>,
  limits: Partial<FeedbackLimits> = {},
  enabled = true,
) {
  const root = tempDir({ "index.html": "page" });
  const clock = { time: 0 };
  await withServer(root, (base) => fn({ base, root, clock }), {
    feedback: enabled ? { limits, now: () => clock.time } : undefined,
  });
}

const MANY = { postsPerWindow: 1000 };
const GOOD = { format: "bar-feedback", version: 1, kind: "bug", text: "It stalls at 3:20" };

function post(base: string, body: unknown, type = "application/json", extra = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return fetch(`${base}/feedback`, {
    method: "POST",
    headers: { "content-type": type, ...extra },
    body: text,
  });
}

interface Saved {
  id: string;
  report: { contact?: string; text: string; attachments?: Record<string, string> };
}

function reports(root: string): Saved[] {
  const folder = join(root, FEEDBACK_FOLDER);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).map((name) => JSON.parse(readFileSync(join(folder, name), "utf8")));
}

async function refused(site: Site, body: unknown, status = 400) {
  const res = await post(site.base, body);
  assert.equal(res.status, status, JSON.stringify(body).slice(0, 100));
  assert.equal(reports(site.root).length, 0, "nothing is written");
}

test("a valid report is written as one file and its id is returned", async () => {
  await withFeedback(async ({ base, root }) => {
    const res = await post(base, { ...GOOD, contact: "me@example.org" });
    assert.equal(res.status, 201);
    const { ok, id } = (await res.json()) as { ok: boolean; id: string };
    assert.equal(ok, true);
    assert.match(id, /^\d{4}-\d\d-\d\d-[0-9a-f]{16}$/);
    const [saved] = reports(root);
    assert.equal(saved?.id, id);
    assert.equal(saved?.report.contact, "me@example.org");
    assert.ok(existsSync(join(root, FEEDBACK_FOLDER, `${id}.json`)));
  });
});

test("the file holds no address and is readable by its owner only", async () => {
  await withFeedback(async ({ base, root }) => {
    await post(base, GOOD);
    const folder = join(root, FEEDBACK_FOLDER);
    const [name] = readdirSync(folder);
    assert.doesNotMatch(readFileSync(join(folder, name as string), "utf8"), /127\.0\.0\.1/);
    assert.equal(statSync(join(folder, name as string)).mode & 0o077, 0);
  });
});

test("attachments are accepted and kept as they were sent", async () => {
  await withFeedback(async ({ base, root }) => {
    const attachments = { device: "BAR\n  Browser: x", position: "frame 5", debug: "{}" };
    assert.equal((await post(base, { ...GOOD, attachments })).status, 201);
    assert.deepEqual(reports(root)[0]?.report.attachments, attachments);
  });
});

test("characters that start HTML are written escaped, and read back unchanged", async () => {
  await withFeedback(async ({ base, root }) => {
    const text = `<img src=x onerror=alert(1)> & <script>`;
    await post(base, { ...GOOD, text });
    const [name] = readdirSync(join(root, FEEDBACK_FOLDER));
    const raw = readFileSync(join(root, FEEDBACK_FOLDER, name as string), "utf8");
    assert.doesNotMatch(raw, /[<>&]/);
    assert.equal((JSON.parse(raw) as { report: { text: string } }).report.text, text);
  });
});

test("fileText escapes the line separators that end a script string", () => {
  assert.doesNotMatch(fileText({ a: "\u2028\u2029" }), /[\u2028\u2029]/u);
});

test("every field is checked: wrong types, unknown fields, bad values", async () => {
  await withFeedback(async (site) => {
    const bad: unknown[] = [
      [],
      "text",
      null,
      42,
      { ...GOOD, text: 5 },
      { ...GOOD, text: "" },
      { ...GOOD, text: "   \n " },
      { ...GOOD, text: "x".repeat(5001) },
      { ...GOOD, kind: "feature" },
      { ...GOOD, kind: ["bug"] },
      { ...GOOD, contact: 5 },
      { ...GOOD, contact: "x".repeat(201) },
      { ...GOOD, contact: "" },
      { ...GOOD, attachments: "device" },
      { ...GOOD, attachments: [] },
      { ...GOOD, attachments: { device: 5 } },
      { ...GOOD, attachments: { device: "" } },
      { ...GOOD, attachments: { screenshot: "x" } },
      { ...GOOD, attachments: { position: "x".repeat(2001) } },
      { ...GOOD, version: 2 },
      { ...GOOD, format: "other" },
      { ...GOOD, extra: 1 },
      { ...GOOD, id: "2026-01-01-0000000000000000" },
      { ...GOOD, name: "../../x" },
      { ...GOOD, text: "bell\u0007" },
      { ...GOOD, text: "nul\u0000" },
    ];
    for (const body of bad) await refused(site, body);
  }, MANY);
});

test("a text of exactly the limit is accepted, one more is not", async () => {
  await withFeedback(async ({ base }) => {
    assert.equal((await post(base, { ...GOOD, text: "x".repeat(5000) })).status, 201);
    assert.equal((await post(base, { ...GOOD, text: "x".repeat(5001) })).status, 400);
  });
});

test("a lone surrogate and bytes that are not UTF-8 are refused", async () => {
  await withFeedback(async (site) => {
    await refused(site, '{"format":"bar-feedback","version":1,"kind":"bug","text":"\\ud800"}');
    const res = await fetch(`${site.base}/feedback`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: Buffer.from([0x7b, 0xff, 0x7d]),
    });
    assert.equal(res.status, 400);
  });
});

test("a body that is not JSON is refused", async () => {
  await withFeedback(async (site) => {
    await refused(site, "text=hello&kind=bug");
    await refused(site, "{");
    await refused(site, "");
  });
});

test("only JSON is accepted as the content type", async () => {
  await withFeedback(async ({ base, root }) => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "text/html", ""]) {
      assert.equal((await post(base, GOOD, type)).status, 415, type);
    }
    assert.equal(reports(root).length, 0);
    assert.equal((await post(base, GOOD, "application/json; charset=utf-8")).status, 201);
  });
});

test("a body over the cap is refused, declared or not, and nothing is written", async () => {
  await withFeedback(
    async ({ base, root }) => {
      const big = { ...GOOD, attachments: { device: "d".repeat(900) } };
      const declared = await post(base, big);
      assert.equal(declared.status, 413);
      const chunks = async function* () {
        yield Buffer.from(JSON.stringify(big).slice(0, 600));
        yield Buffer.from(JSON.stringify(big).slice(600));
      };
      const streamed = await fetch(`${base}/feedback`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: chunks() as unknown as BodyInit,
        duplex: "half",
      } as RequestInit);
      assert.equal(streamed.status, 413);
      assert.equal(reports(root).length, 0);
    },
    { bodyBytes: 500 },
  );
});

test("the contract's own body cap is 64 kB", async () => {
  await withFeedback(async ({ base }) => {
    const res = await post(base, `{"text":"${"x".repeat(70_000)}"}`);
    assert.equal(res.status, 413);
  });
});

test("only POST is accepted at the endpoint", async () => {
  await withFeedback(async ({ base }) => {
    for (const method of ["GET", "PUT", "DELETE", "PATCH"]) {
      const res = await fetch(`${base}/feedback`, { method });
      assert.equal(res.status, 405, method);
      assert.equal(res.headers.get("allow"), "POST");
    }
  });
});

test("the reports are never served, by any spelling of the path", async () => {
  await withFeedback(async ({ base }) => {
    const { id } = (await (await post(base, GOOD)).json()) as { id: string };
    const paths = [
      `/feedback/${id}.json`,
      `/Feedback/${id}.json`,
      `/feedback%2f${id}.json`,
      `/feedback/`,
      `/feedback/%2e%2e/feedback/${id}.json`,
      `/feedback/%zz`,
    ];
    for (const path of paths) {
      const res = await fetch(`${base}${path}`);
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(await res.text(), /stalls/);
    }
  });
});

test("a traversal attempt neither writes outside the folder nor names the file", async () => {
  await withFeedback(async ({ base, root }) => {
    const hostile = "../../../etc/passwd";
    const res = await post(base, { ...GOOD, text: hostile, contact: hostile, kind: hostile });
    assert.equal(res.status, 400);
    const ok = await post(base, { ...GOOD, text: hostile, contact: hostile });
    assert.equal(ok.status, 201);
    const names = readdirSync(join(root, FEEDBACK_FOLDER));
    assert.equal(names.length, 1);
    assert.match(names[0] as string, /^\d{4}-\d\d-\d\d-[0-9a-f]{16}\.json$/);
    assert.deepEqual(readdirSync(root).sort(), [FEEDBACK_FOLDER, "index.html"]);
  });
});

test("the rate limit refuses a client's posts over the limit, with the time to wait", async () => {
  await withFeedback(
    async ({ base, root, clock }) => {
      for (let i = 0; i < 3; i++) assert.equal((await post(base, GOOD)).status, 201);
      const refusedPost = await post(base, GOOD);
      assert.equal(refusedPost.status, 429);
      assert.equal(refusedPost.headers.get("retry-after"), "60");
      assert.equal(reports(root).length, 3);
      clock.time = 61_000;
      assert.equal((await post(base, GOOD)).status, 201);
    },
    { postsPerWindow: 3 },
  );
});

test("a refused post counts towards the rate limit", async () => {
  await withFeedback(
    async ({ base }) => {
      assert.equal((await post(base, { ...GOOD, text: "" })).status, 400);
      assert.equal((await post(base, { ...GOOD, text: "" })).status, 400);
      assert.equal((await post(base, GOOD)).status, 429);
    },
    { postsPerWindow: 2 },
  );
});

test("the folder's total size is capped", async () => {
  await withFeedback(
    async ({ base, root }) => {
      assert.equal((await post(base, GOOD)).status, 201);
      const second = await post(base, GOOD);
      assert.equal(second.status, 507);
      assert.equal(reports(root).length, 1);
    },
    { totalBytes: 400, postsPerWindow: 100 },
  );
});

test("reports already in the folder count towards the total after a restart", async () => {
  await withFeedback(
    async ({ base, root }) => {
      await post(base, GOOD);
      await withServer(root, async (again) => assert.equal((await post(again, GOOD)).status, 507), {
        feedback: { limits: { totalBytes: 400 } },
      });
    },
    { totalBytes: 400 },
  );
});

test("a post from another origin is refused, one from the same origin is not", async () => {
  await withFeedback(async ({ base, root }) => {
    const other = await post(base, GOOD, "application/json", { origin: "https://evil.example" });
    assert.equal(other.status, 403);
    assert.equal(reports(root).length, 0);
    const same = await post(base, GOOD, "application/json", { origin: base });
    assert.equal(same.status, 201);
  });
});

test("without the option the server has no endpoint", async () => {
  await withFeedback(
    async ({ base }) => {
      assert.equal((await post(base, GOOD)).status, 404);
    },
    {},
    false,
  );
});

test("the answers are JSON and are not cached", async () => {
  await withFeedback(async ({ base }) => {
    const res = await post(base, { ...GOOD, text: "" });
    assert.equal(res.headers.get("content-type"), "application/json");
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual(await res.json(), {
      ok: false,
      error: "invalid",
      message: "text must be 1 to 5000 characters",
    });
  });
});

test("the site's site.json names this endpoint when the site names none, and the site's own wins", async () => {
  await withFeedback(async ({ base, root }) => {
    const site = async () => (await fetch(`${base}/site.json`)).json();
    assert.deepEqual(await site(), { version: 2, feedback: "/feedback" });
    writeFileSync(join(root, "site.json"), '{"home":"/landing/"}');
    assert.deepEqual(await site(), { version: 2, feedback: "/feedback", home: "/landing/" });
    writeFileSync(join(root, "site.json"), '{"feedback":"https://api.example/feedback"}');
    assert.deepEqual(await site(), { version: 2, feedback: "https://api.example/feedback" });
  });
});
