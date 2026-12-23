import assert from "node:assert/strict";
import { test } from "node:test";
import { openRecording } from "./recording-open.mjs";

const REC =
  "https://bar.example/recordings/cbb8086b6cc2a20ac6cf46905768f95d/2026.09.03/i12-f4-full-11111111/";

// A browser stand-in: fetch answers by address (a status, or a thrown error).
function browser(answers) {
  return {
    navigator: { onLine: true },
    fetch: async (url) => {
      const answer = answers(String(url));
      if (answer instanceof Error) throw answer;
      return { ok: answer.status === 200, status: answer.status, json: async () => answer.body };
    },
  };
}
const failing = () => Promise.reject(new Error("could not open"));
const quick = (env) => ({ env, onWait() {} });

test("a recording that opens is the player", async () => {
  assert.equal(
    await openRecording(async () => "player", REC, quick(browser(() => ({})))),
    "player",
  );
});

test("a recording that is not there is missing", async () => {
  const env = browser(() => ({ status: 404 }));
  await assert.rejects(openRecording(failing, REC, quick(env)), { kind: "missing" });
});

test("a recording of a newer format than the player reads means the site was updated", async () => {
  const env = browser(() => ({ status: 200, body: { formatVersion: 7 } }));
  const isNewer = (m) => m.formatVersion > 6;
  await assert.rejects(openRecording(failing, REC, { ...quick(env), isNewer }), {
    kind: "updated",
  });
});

test("a recording of an older format than the player reads has left the site", async () => {
  const env = browser(() => ({ status: 200, body: { formatVersion: 6 } }));
  const isOlder = (m) => m.formatVersion < 7;
  await assert.rejects(openRecording(failing, REC, { ...quick(env), isOlder }), {
    kind: "withdrawn",
  });
});

test("a passing failure is asked again; a second failure means the recording is damaged", async () => {
  let calls = 0;
  const flaky = async () => {
    calls++;
    if (calls === 1) throw new Error("passing");
    return "player";
  };
  assert.equal(await openRecording(flaky, REC, quick(browser(() => ({ status: 200 })))), "player");
  await assert.rejects(openRecording(failing, REC, quick(browser(() => ({ status: 200 })))), {
    kind: "damaged",
  });
});
