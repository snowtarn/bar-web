import assert from "node:assert/strict";
import { test } from "node:test";
import { contributeApi } from "./api.mjs";

function answering(status, answer) {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, ...init });
    return Response.json(answer, { status });
  };
  return { calls, api: contributeApi("/api/contribute", { token: () => "secret", fetchFn }) };
}

test("a call carries the token in its header and never in its address", async () => {
  const { calls, api } = answering(200, { ok: true });
  await api.renew("c1");
  assert.equal(calls[0].url, "/api/contribute/renew");
  assert.equal(calls[0].headers.authorization, "Bearer secret");
  assert.equal(calls[0].body, '{"claim":"c1"}');
});

test("joining needs no token, and a name only if there is one", async () => {
  const { calls, api } = answering(200, { ok: true });
  await api.join("");
  await api.join("Ann");
  assert.equal(calls[0].headers.authorization, undefined);
  assert.deepEqual(
    calls.map(({ body }) => body),
    ["{}", '{"name":"Ann"}'],
  );
});

test("a game is given back even while the page goes away", async () => {
  const { calls, api } = answering(200, { ok: true });
  await api.giveBack("c1");
  assert.equal(calls[0].keepalive, true);
});

test("a refusal says what the site said", async () => {
  const { api } = answering(409, { ok: false, error: "gone" });
  await assert.rejects(api.renew("c1"), { status: 409, code: "gone" });
  const nothing = contributeApi("/none", {
    token: () => "",
    fetchFn: async () => new Response("no such page", { status: 404 }),
  });
  await assert.rejects(nothing.status(), { status: 404, code: undefined });
});
