import assert from "node:assert/strict";
import { test } from "node:test";
import { Refused } from "./api.mjs";
import { upload } from "./upload.mjs";

const FILE = { blob: new Blob(["package"]), sha256: "ab" };

// The bucket answers with `statuses`, one a PUT; every link is a new one.
function sending(statuses, link = async () => ({ url: "https://bucket.example/", headers: {} })) {
  const answers = [...statuses];
  const fetchFn = async () => {
    const status = answers.shift();
    if (status === undefined) throw new TypeError("Failed to fetch");
    return new Response(null, { status });
  };
  const { signal } = new AbortController();
  const run = upload({ link }, "c1", FILE, { signal, fetchFn, sleep: async () => {} });
  return { run, answers };
}

test("a link that ran out is asked for anew", async () => {
  const { run, answers } = sending([403, 503, 200]);
  await run;
  assert.equal(answers.length, 0);
});

test("a package that is there already is as good as sent", () => sending([412]).run);

test("without an answer it fails as an upload in the end", () =>
  assert.rejects(sending([]).run, { reason: "upload" }));

test("a game that is no longer ours is not asked about again", async () => {
  let asked = 0;
  const gone = async () => {
    asked++;
    throw new Refused(409, { error: "gone" });
  };
  await assert.rejects(sending([], gone).run, { code: "gone" });
  assert.equal(asked, 1);
});
